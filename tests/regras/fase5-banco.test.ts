import { describe, expect, it } from "vitest";
import { clienteAnonimo, clienteComo, clienteServico, SEED, USUARIOS } from "../helpers/supabase";
import { gerarToken, hashCodigo, hashToken } from "@/lib/assinatura/segredos";

const sufixo = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const RESPOSTAS = { p1: "nao", p2: "nao", p3: "nao", p4: "nao", p5: "nao", p6: "nao", p8: "80", p9: "175" };
const EMAIL = "t5@exemplo.local";

async function statusDe(id: string) {
  const { data } = await clienteServico().from("beneficiario").select("status:status_id(codigo)").eq("id", id).single();
  return (data!.status as unknown as { codigo: string }).codigo;
}

/** Beneficiário da Ana em "Em retificação", com versão 2 (com ou sem DLP confirmada). */
async function emRetificacao(comDlp: boolean) {
  const svc = clienteServico();
  const { data: p } = await svc.from("proposta").insert({ numero_planium: `F5-${sufixo()}`, operadora_id: SEED.operadora, vigencia: "2027-04-01", origem: "manual" }).select().single();
  const { data: b } = await svc
    .from("beneficiario")
    .insert({ proposta_id: p!.id, tipo: "titular", nome: "Titular F5", cpf: "54323194897", data_nascimento: "1975-01-01", email: EMAIL, telefone: "11988887777", entrevistador_id: USUARIOS.entrevistador.id })
    .select()
    .single();
  const id = b!.id as string;
  await svc.from("declaracao").insert({ beneficiario_id: id, modelo_id: SEED.modeloDeclaracao, numero_versao: 1, origem: "original", respostas: RESPOSTAS });
  const db = await clienteComo("entrevistador");
  const quando = new Date(Date.now() + (30 + Math.floor(Math.random() * 3000)) * 86400000);
  quando.setUTCHours(13 + Math.floor(Math.random() * 6), Math.floor(Math.random() * 4) * 15, 0, 0);
  const { data: e, error } = await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: quando.toISOString() });
  if (error) throw error;
  await db.rpc("iniciar_entrevista", { p_entrevista: e });
  const grav = `${id}/g-${Date.now()}.mp4`;
  await db.storage.from("gravacoes").upload(grav, new Blob(["x"], { type: "video/mp4" }), { contentType: "video/mp4" });
  const c = await db.rpc("concluir_entrevista", { p_entrevista: e, p_gravacao: grav, p_detalhamento: "ok" });
  if (c.error) throw c.error;
  const r = await db.rpc("salvar_retificacao", {
    p_beneficiario: id,
    p_respostas: { ...RESPOSTAS, p1: comDlp ? "sim" : "nao", p8: "81" },
    p_alteracoes: { p1: { motivo: "Hipertensão" }, p8: { motivo: "Peso" } },
    p_dlps: comDlp ? [{ descricao: "Hipertensão", cid10: "I10", confirmada: true }] : [],
  });
  if (r.error) throw r.error;
  return { id, declaracao: r.data.declaracao_id as string };
}

async function pdf(id: string, nome: string) {
  const db = await clienteComo("entrevistador");
  const caminho = `${id}/${nome}-${Date.now()}-${sufixo()}.pdf`;
  const { error } = await db.storage.from("documentos").upload(caminho, new Blob(["%PDF-1.4"], { type: "application/pdf" }), { contentType: "application/pdf" });
  if (error) throw error;
  return caminho;
}

async function gerarTermo(id: string, declaracao: string) {
  const db = await clienteComo("entrevistador");
  const { data: modelo } = await db.rpc("modelo_termo_ativo", { p_beneficiario: id });
  const r = await db.rpc("registrar_termo_cpt", { p_declaracao: declaracao, p_modelo: modelo, p_pdf: await pdf(id, "termo") });
  if (r.error) throw r.error;
}

async function enviar(id: string, declaracao: string, extra: Partial<{ p_email: string; p_observacao_troca: string | null }> = {}) {
  const db = await clienteComo("entrevistador");
  const token = gerarToken();
  const r = await db.rpc("enviar_para_assinatura", {
    p_beneficiario: id,
    p_declaracao: declaracao,
    p_email: EMAIL,
    p_observacao_troca: null,
    p_token_hash: hashToken(token),
    p_documentos: [{ nome: "Declaração", caminho: await pdf(id, "declaracao") }],
    ...extra,
  });
  return { ...r, token };
}

describe("Envio para assinatura", () => {
  it("exige o Termo de CPT quando há DLP confirmada e muda para Aguardando assinatura", async () => {
    const { id, declaracao } = await emRetificacao(true);
    expect((await enviar(id, declaracao)).error?.message).toMatch(/Termo de CPT/);
    await gerarTermo(id, declaracao);
    const r = await enviar(id, declaracao);
    expect(r.error).toBeNull();
    expect(r.data.troca_email).toBe(false);
    expect(await statusDe(id)).toBe("aguardando_assinatura");
    const { data: a } = await clienteServico().from("assinatura").select("termo_cpt_id, expira_em, enviado_por").eq("id", r.data.id).single();
    expect(a!.termo_cpt_id).toBeTruthy();
    expect(a!.enviado_por).toBe(USUARIOS.entrevistador.id);
    const horas = (new Date(a!.expira_em).getTime() - Date.now()) / 3600000;
    expect(horas).toBeGreaterThan(71);
  });

  it("troca de e-mail exige observação e registra quem trocou (RN12)", async () => {
    const { id, declaracao } = await emRetificacao(false);
    const sem = await enviar(id, declaracao, { p_email: "outro@exemplo.local" });
    expect(sem.error?.message).toMatch(/observação/);
    const com = await enviar(id, declaracao, { p_email: "Outro@Exemplo.local", p_observacao_troca: "Titular autorizou por e-mail em 05/12" });
    expect(com.error).toBeNull();
    const { data: a } = await clienteServico().from("assinatura").select("email_usado, troca_email, trocado_por, observacao_troca").eq("id", com.data.id).single();
    expect(a).toMatchObject({ email_usado: "outro@exemplo.local", troca_email: true, trocado_por: USUARIOS.entrevistador.id });
  });

  it("novo envio cancela o anterior; não envia versão antiga nem documento inexistente", async () => {
    const { id, declaracao } = await emRetificacao(false);
    const primeiro = await enviar(id, declaracao);
    const segundo = await enviar(id, declaracao);
    expect(segundo.error).toBeNull();
    const { data } = await clienteServico().from("assinatura").select("id, status, cancelada_em").eq("beneficiario_id", id).order("enviado_em");
    expect(data!.map((x) => x.status)).toEqual(["cancelada", "enviada"]);
    expect(data![0].id).toBe(primeiro.data.id);
    expect(data![0].cancelada_em).toBeTruthy();
    const { data: v1 } = await clienteServico().from("declaracao").select("id").eq("beneficiario_id", id).eq("numero_versao", 1).single();
    expect((await enviar(id, v1!.id)).error?.message).toMatch(/mais recente/);
    const db = await clienteComo("entrevistador");
    const r = await db.rpc("enviar_para_assinatura", { p_beneficiario: id, p_declaracao: declaracao, p_email: EMAIL, p_observacao_troca: null, p_token_hash: hashToken(gerarToken()), p_documentos: [{ nome: "x", caminho: `${id}/nao-existe.pdf` }] });
    expect(r.error?.message).toMatch(/não encontrado/);
  });

  it("equipe interna só cancela o envio; não marca como assinado nem bloqueia a declaração", async () => {
    const { id, declaracao } = await emRetificacao(false);
    const r = await enviar(id, declaracao);
    const db = await clienteComo("entrevistador");
    const falso = await db.from("assinatura").update({ status: "codigo_confirmado", codigo_confirmado: true }).eq("id", r.data.id);
    expect(falso.error?.message).toMatch(/cancelamento/);
    const bloqueio = await db.from("declaracao").update({ bloqueada: true }).eq("id", declaracao);
    expect(bloqueio.error?.message).toMatch(/assinatura do beneficiário/);
  });

  it("comercial não envia", async () => {
    const { id, declaracao } = await emRetificacao(false);
    const db = await clienteComo("comercial");
    const r = await db.rpc("enviar_para_assinatura", { p_beneficiario: id, p_declaracao: declaracao, p_email: EMAIL, p_observacao_troca: null, p_token_hash: "x", p_documentos: [] });
    expect(r.error).not.toBeNull();
  });
});

describe("Assinatura pelo link (funções do servidor)", () => {
  it.each(["anonimo", "entrevistador"] as const)("%s não chama as funções públicas", async (quem) => {
    const db = quem === "anonimo" ? clienteAnonimo() : await clienteComo(quem);
    expect((await db.rpc("assinatura_abrir", { p_token_hash: "x" })).error).not.toBeNull();
    expect((await db.rpc("assinatura_confirmar_codigo", { p_id: SEED.benefMaria, p_codigo_hash: "x" })).error).not.toBeNull();
  });

  it("fluxo completo: código, assinatura, bloqueio, alerta e Concluída com CPT", async () => {
    const { id, declaracao } = await emRetificacao(true);
    await gerarTermo(id, declaracao);
    const { data: envio, token } = await enviar(id, declaracao);
    const svc = clienteServico();

    const aberto = (await svc.rpc("assinatura_abrir", { p_token_hash: hashToken(token) })).data;
    expect(aberto).toMatchObject({ valida: true, id: envio.id, codigo_confirmado: false, nome: "Titular F5" });
    expect((await svc.rpc("assinatura_abrir", { p_token_hash: hashToken(gerarToken()) })).data).toEqual({ valida: false });

    // Sem código confirmado não conclui
    const cedo = await svc.rpc("assinatura_concluir", { p_id: envio.id, p_data_hora: new Date().toISOString(), p_ip: "10.0.0.1", p_dispositivo: "x", p_geolocalizacao: null, p_documentos_hash: [], p_pdf_assinado: "x", p_hash: "a".repeat(64) });
    expect(cedo.error).not.toBeNull();

    const tel = await svc.rpc("assinatura_gerar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, "123456") });
    expect(tel.data).toBe("11988887777");
    expect((await svc.rpc("assinatura_gerar_codigo", { p_id: envio.id, p_codigo_hash: "y" })).error?.message).toMatch(/Aguarde/);
    expect((await svc.rpc("assinatura_confirmar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, "000000") })).data).toBe("incorreto");
    expect((await svc.rpc("assinatura_confirmar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, "123456") })).data).toBe("ok");

    const concluir = await svc.rpc("assinatura_concluir", {
      p_id: envio.id,
      p_data_hora: new Date().toISOString(),
      p_ip: "200.100.50.25",
      p_dispositivo: "Mozilla/5.0 (iPhone)",
      p_geolocalizacao: { latitude: -23.55, longitude: -46.63, precisao: 20 },
      p_documentos_hash: [{ nome: "Declaração", sha256: "b".repeat(64) }],
      p_pdf_assinado: `${id}/assinado-${envio.id}.pdf`,
      p_hash: "c".repeat(64),
    });
    expect(concluir.error).toBeNull();
    expect(concluir.data).toBe("concluida_com_cpt");
    expect(await statusDe(id)).toBe("concluida_com_cpt");

    const { data: d } = await svc.from("declaracao").select("bloqueada").eq("id", declaracao).single();
    expect(d!.bloqueada).toBe(true);
    const { data: t } = await svc.from("termo_cpt").select("bloqueado").eq("declaracao_id", declaracao).single();
    expect(t!.bloqueado).toBe(true);
    const { data: n } = await svc.from("notificacao").select("usuario_id, tipo").eq("beneficiario_id", id);
    expect(n).toEqual([{ usuario_id: USUARIOS.entrevistador.id, tipo: "assinatura_concluida" }]);
    const { data: h } = await svc.from("historico_status").select("autor_id, justificativa").eq("beneficiario_id", id).order("data_hora", { ascending: false }).limit(1);
    expect(h![0]).toEqual({ autor_id: null, justificativa: "Assinatura eletrônica do beneficiário" });

    // RN16: tudo bloqueado depois de assinar
    expect((await svc.from("assinatura").update({ ip: "1.1.1.1" }).eq("id", envio.id)).error).not.toBeNull();
    expect((await svc.from("termo_cpt").update({ pdf_path: "x" }).eq("declaracao_id", declaracao)).error).not.toBeNull();
    const db = await clienteComo("entrevistador");
    const retif = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: { ...RESPOSTAS, p2: "sim" }, p_alteracoes: { p2: { motivo: "x" } } });
    expect(retif.error).not.toBeNull();
    // e o link não abre mais
    expect((await svc.rpc("assinatura_abrir", { p_token_hash: hashToken(token) })).data.valida).toBe(false);
  });

  it("sem DLP conclui sem CPT", async () => {
    const { id, declaracao } = await emRetificacao(false);
    const { data: envio } = await enviar(id, declaracao);
    const svc = clienteServico();
    await svc.rpc("assinatura_gerar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, "654321") });
    await svc.rpc("assinatura_confirmar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, "654321") });
    const r = await svc.rpc("assinatura_concluir", { p_id: envio.id, p_data_hora: new Date().toISOString(), p_ip: null, p_dispositivo: "", p_geolocalizacao: null, p_documentos_hash: [], p_pdf_assinado: `${id}/a.pdf`, p_hash: "d".repeat(64) });
    expect(r.data).toBe("concluida_sem_cpt");
  });

  it("código errado demais vence o código; link vencido fica Vencido e não abre", async () => {
    const { id, declaracao } = await emRetificacao(false);
    const { data: envio, token } = await enviar(id, declaracao);
    const svc = clienteServico();
    await svc.rpc("assinatura_gerar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, "111111") });
    let ultimo = "";
    for (let i = 0; i < 5; i++) ultimo = (await svc.rpc("assinatura_confirmar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, "999999") })).data;
    expect(ultimo).toBe("expirado");
    expect((await svc.rpc("assinatura_confirmar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, "111111") })).data).toBe("expirado");

    await svc.from("assinatura").update({ expira_em: new Date(Date.now() - 1000).toISOString() }).eq("id", envio.id);
    expect((await svc.rpc("assinatura_abrir", { p_token_hash: hashToken(token) })).data).toEqual({ valida: false });
    const { data } = await svc.from("assinatura").select("status").eq("id", envio.id).single();
    expect(data!.status).toBe("expirada");
  });
});
