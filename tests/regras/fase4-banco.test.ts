import { describe, expect, it } from "vitest";
import { clienteComo, clienteServico, SEED, USUARIOS } from "../helpers/supabase";

const sufixo = () => Math.random().toString(36).slice(2, 8).toUpperCase();

const RESPOSTAS_V1 = { p1: "não", p2: "não", p3: "não", p7: "", p8: "80", p9: "175" };

/** Beneficiário da Ana com declaração original e entrevista agendada. */
async function preparar() {
  const svc = clienteServico();
  const { data: p } = await svc
    .from("proposta")
    .insert({ numero_planium: `F4-${sufixo()}`, operadora_id: SEED.operadora, vigencia: "2027-04-01", origem: "manual" })
    .select()
    .single();
  const { data: b } = await svc
    .from("beneficiario")
    .insert({ proposta_id: p!.id, tipo: "titular", nome: "Titular F4", cpf: "54323194897", data_nascimento: "1975-01-01", email: "t4@exemplo.local", telefone: "11999990004", entrevistador_id: USUARIOS.entrevistador.id })
    .select()
    .single();
  const id = b!.id as string;
  await svc.from("declaracao").insert({ beneficiario_id: id, modelo_id: SEED.modeloDeclaracao, numero_versao: 1, origem: "original", respostas: RESPOSTAS_V1 });
  const db = await clienteComo("entrevistador");
  const quando = new Date(Date.now() + (30 + Math.floor(Math.random() * 3000)) * 86400000);
  quando.setUTCHours(13 + Math.floor(Math.random() * 6), Math.floor(Math.random() * 4) * 15, 0, 0);
  const { data: entrevista, error } = await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: quando.toISOString() });
  if (error) throw error;
  return { id, entrevista: entrevista as string };
}

async function enviarGravacao(id: string, nome = "gravacao.mp4") {
  const db = await clienteComo("entrevistador");
  const caminho = `${id}/${Date.now()}-${nome}`;
  const { error } = await db.storage.from("gravacoes").upload(caminho, new Blob([new Uint8Array([0, 0, 0, 24])], { type: "video/mp4" }), { contentType: "video/mp4" });
  if (error) throw error;
  return caminho;
}

/** Leva até "Em retificação". */
async function entrevistado() {
  const { id, entrevista } = await preparar();
  const db = await clienteComo("entrevistador");
  await db.rpc("iniciar_entrevista", { p_entrevista: entrevista });
  const caminho = await enviarGravacao(id);
  const r = await db.rpc("concluir_entrevista", { p_entrevista: entrevista, p_gravacao: caminho, p_detalhamento: "Relatou pressão alta" });
  if (r.error) throw r.error;
  return { id, entrevista };
}

async function statusDe(id: string) {
  const { data } = await clienteServico().from("beneficiario").select("status:status_id(codigo)").eq("id", id).single();
  return (data!.status as unknown as { codigo: string }).codigo;
}

describe("Entrevista", () => {
  it("não conclui sem gravação enviada (RN17)", async () => {
    const { id, entrevista } = await preparar();
    const db = await clienteComo("entrevistador");
    expect((await db.rpc("iniciar_entrevista", { p_entrevista: entrevista })).error).toBeNull();
    const sem = await db.rpc("concluir_entrevista", { p_entrevista: entrevista, p_gravacao: `${id}/nao-existe.mp4` });
    expect(sem.error?.message).toMatch(/gravação/);
    const outro = await enviarGravacao(SEED.benefMaria);
    const deOutro = await db.rpc("concluir_entrevista", { p_entrevista: entrevista, p_gravacao: outro });
    expect(deOutro.error?.message).toMatch(/gravação/);
    expect(await statusDe(id)).toBe("agendada");
  });

  it("conclui com gravação e vai para Em retificação; não conclui duas vezes", async () => {
    const { id, entrevista } = await entrevistado();
    expect(await statusDe(id)).toBe("em_retificacao");
    const db = await clienteComo("entrevistador");
    const { data: e } = await db.from("entrevista").select("inicio, fim, gravacao_path, detalhamento").eq("id", entrevista).single();
    expect(e!.fim).toBeTruthy();
    expect(e!.detalhamento).toBe("Relatou pressão alta");
    const caminho = await enviarGravacao(id, "outra.mp4");
    expect((await db.rpc("concluir_entrevista", { p_entrevista: entrevista, p_gravacao: caminho })).error?.message).toMatch(/encerrada/);
  });

  it("gravação aceita só vídeo ou áudio e não pode ser sobrescrita", async () => {
    const { id } = await preparar();
    const db = await clienteComo("entrevistador");
    const pdf = await db.storage.from("gravacoes").upload(`${id}/x.pdf`, new Blob(["x"], { type: "application/pdf" }), { contentType: "application/pdf" });
    expect(pdf.error).not.toBeNull();
    const caminho = await enviarGravacao(id);
    const de_novo = await db.storage.from("gravacoes").upload(caminho, new Blob(["y"], { type: "video/mp4" }), { contentType: "video/mp4", upsert: true });
    expect(de_novo.error).not.toBeNull();
  });

  it("entrevistador de outra equipe não envia gravação nem conclui", async () => {
    const { id, entrevista } = await preparar();
    const bruno = await clienteComo("entrevistador2");
    const up = await bruno.storage.from("gravacoes").upload(`${id}/b.mp4`, new Blob(["z"], { type: "video/mp4" }), { contentType: "video/mp4" });
    expect(up.error).not.toBeNull();
    expect((await bruno.rpc("iniciar_entrevista", { p_entrevista: entrevista })).error).not.toBeNull();
  });
});

describe("Retificação", () => {
  it("só começa com a entrevista iniciada", async () => {
    const { id } = await preparar();
    const db = await clienteComo("entrevistador");
    const r = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: { ...RESPOSTAS_V1, p1: "sim" }, p_alteracoes: { p1: { motivo: "x" } } });
    expect(r.error?.message).toMatch(/Inicie a entrevista/);
  });

  it("cria nova versão completa e registra cada alteração com motivo, minuto e autor", async () => {
    const { id } = await entrevistado();
    const db = await clienteComo("entrevistador");
    const semMotivo = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: { ...RESPOSTAS_V1, p1: "sim" } });
    expect(semMotivo.error?.message).toMatch(/motivo/);
    const r = await db.rpc("salvar_retificacao", {
      p_beneficiario: id,
      p_respostas: { ...RESPOSTAS_V1, p1: "sim", p8: "92" },
      p_alteracoes: { p1: { motivo: "Informou hipertensão", minuto: "03:15" }, p8: { motivo: "Peso atualizado" } },
    });
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ numero_versao: 2, tem_dlp_confirmada: false, link_cancelado: false });
    const { data: v } = await db.from("declaracao").select("numero_versao, origem, respostas").eq("beneficiario_id", id).order("numero_versao");
    expect(v!.map((x) => x.numero_versao)).toEqual([1, 2]);
    expect(v![0].respostas.p1).toBe("não");
    expect(v![1]).toMatchObject({ origem: "retificacao" });
    expect(v![1].respostas).toMatchObject({ p1: "sim", p2: "não", p8: "92", p9: "175" });
    const { data: alt } = await db.from("alteracao_declaracao").select("pergunta, valor_anterior, valor_novo, motivo, minuto_gravacao, autor_id").eq("declaracao_id", r.data.declaracao_id).order("pergunta");
    expect(alt).toHaveLength(2);
    expect(alt![0]).toMatchObject({ valor_anterior: "não", valor_novo: "sim", motivo: "Informou hipertensão", minuto_gravacao: "03:15", autor_id: USUARIOS.entrevistador.id });
    expect(alt![0].pergunta).toMatch(/^p1 · /);
    const igual = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: v![1].respostas });
    expect(igual.error?.message).toMatch(/Nenhuma alteração/);
  });

  it("minuto da gravação inválido é recusado", async () => {
    const { id } = await entrevistado();
    const db = await clienteComo("entrevistador");
    const r = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: { ...RESPOSTAS_V1, p2: "sim" }, p_alteracoes: { p2: { motivo: "x", minuto: "3 min" } } });
    expect(r.error).not.toBeNull();
  });

  it("DLP confirmada exige CID-10 válido e a lista vai para a nova versão", async () => {
    const { id } = await entrevistado();
    const db = await clienteComo("entrevistador");
    const semCid = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: RESPOSTAS_V1, p_dlps: [{ descricao: "Hipertensão", confirmada: true }] });
    expect(semCid.error).not.toBeNull();
    const cidRuim = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: RESPOSTAS_V1, p_dlps: [{ descricao: "Hipertensão", cid10: "ZZ99", confirmada: true }] });
    expect(cidRuim.error).not.toBeNull();
    const ok = await db.rpc("salvar_retificacao", {
      p_beneficiario: id,
      p_respostas: RESPOSTAS_V1,
      p_dlps: [{ descricao: "Hipertensão", cid10: "i10", confirmada: true }, { descricao: "Dor lombar", confirmada: false }],
      p_minuto_dlp: "05:40",
    });
    expect(ok.error).toBeNull();
    expect(ok.data.tem_dlp_confirmada).toBe(true);
    const { data: dlps } = await db.from("dlp").select("descricao, cid10, confirmada").eq("declaracao_id", ok.data.declaracao_id).order("descricao");
    expect(dlps).toEqual([
      { descricao: "Dor lombar", cid10: null, confirmada: false },
      { descricao: "Hipertensão", cid10: "I10", confirmada: true },
    ]);
    const { data: alt } = await db.from("alteracao_declaracao").select("pergunta, minuto_gravacao").eq("declaracao_id", ok.data.declaracao_id);
    expect(alt).toEqual([{ pergunta: "DLP · Doenças e lesões preexistentes", minuto_gravacao: "05:40" }]);
  });

  it("versões e DLP antigas são imutáveis", async () => {
    const { id } = await entrevistado();
    const db = await clienteComo("entrevistador");
    const r = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: RESPOSTAS_V1, p_dlps: [{ descricao: "Asma", cid10: "J45", confirmada: true }] });
    const svc = clienteServico();
    const upd = await svc.from("declaracao").update({ respostas: {} }).eq("id", r.data.declaracao_id);
    expect(upd.error?.message).toMatch(/não pode ser alterada/);
    const dlpUpd = await svc.from("dlp").update({ confirmada: false }).eq("declaracao_id", r.data.declaracao_id);
    expect(dlpUpd.error).not.toBeNull();
    await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: { ...RESPOSTAS_V1, p4: "sim" }, p_alteracoes: { p4: { motivo: "Asma" } }, p_dlps: [{ descricao: "Asma", cid10: "J45", confirmada: true }] });
    const dlpAntiga = await svc.from("dlp").insert({ declaracao_id: r.data.declaracao_id, descricao: "Nova", cid10: "I10", confirmada: true });
    expect(dlpAntiga.error?.message).toMatch(/versão mais recente/);
  });

  it("alteração depois do envio cancela o link e volta para Em retificação (RN05)", async () => {
    const { id } = await entrevistado();
    const db = await clienteComo("entrevistador");
    const v2 = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: { ...RESPOSTAS_V1, p5: "sim" }, p_alteracoes: { p5: { motivo: "Hérnia" } } });
    const svc = clienteServico();
    await svc.from("assinatura").insert({ beneficiario_id: id, declaracao_id: v2.data.declaracao_id, email_usado: "t4@exemplo.local", token_hash: `h-${sufixo()}-${Date.now()}`, expira_em: new Date(Date.now() + 86400000).toISOString(), enviado_por: USUARIOS.entrevistador.id });
    expect((await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "aguardando_assinatura" })).error).toBeNull();
    const r = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: { ...RESPOSTAS_V1, p5: "sim", p6: "sim" }, p_alteracoes: { p6: { motivo: "Cirurgia indicada" } } });
    expect(r.error).toBeNull();
    expect(r.data.link_cancelado).toBe(true);
    expect(await statusDe(id)).toBe("em_retificacao");
    const { data: a } = await db.from("assinatura").select("status").eq("beneficiario_id", id);
    expect(a!.map((x) => x.status)).toEqual(["cancelada"]);
  });

  it.each(["comercial", "admin", "entrevistador2"] as const)("%s não retifica", async (perfil) => {
    const { id } = await entrevistado();
    const db = await clienteComo(perfil);
    const r = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: { ...RESPOSTAS_V1, p1: "sim" }, p_alteracoes: { p1: { motivo: "x" } } });
    expect(r.error).not.toBeNull();
  });
});

describe("Termo de CPT", () => {
  async function comDlp() {
    const { id } = await entrevistado();
    const db = await clienteComo("entrevistador");
    const r = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: RESPOSTAS_V1, p_dlps: [{ descricao: "Hipertensão", cid10: "I10", confirmada: true }] });
    return { id, declaracao: r.data.declaracao_id as string };
  }

  async function enviarPdf(id: string) {
    const db = await clienteComo("entrevistador");
    const caminho = `${id}/termo-cpt-${Date.now()}.pdf`;
    const { error } = await db.storage.from("documentos").upload(caminho, new Blob(["%PDF-1.4"], { type: "application/pdf" }), { contentType: "application/pdf" });
    if (error) throw error;
    return caminho;
  }

  it("registra o termo na versão mais recente com DLP confirmada, um por versão", async () => {
    const { id, declaracao } = await comDlp();
    const db = await clienteComo("entrevistador");
    const { data: modelo } = await db.rpc("modelo_termo_ativo", { p_beneficiario: id });
    expect(modelo).toBe("aaaaaaaa-0000-0000-0000-000000000021");
    const semPdf = await db.rpc("registrar_termo_cpt", { p_declaracao: declaracao, p_modelo: modelo, p_pdf: `${id}/nao-existe.pdf` });
    expect(semPdf.error?.message).toMatch(/PDF/);
    const pdf = await enviarPdf(id);
    const ok = await db.rpc("registrar_termo_cpt", { p_declaracao: declaracao, p_modelo: modelo, p_pdf: pdf });
    expect(ok.error).toBeNull();
    const dup = await db.rpc("registrar_termo_cpt", { p_declaracao: declaracao, p_modelo: modelo, p_pdf: pdf });
    expect(dup.error?.message).toMatch(/Já existe/);
  });

  it("não gera termo sem DLP confirmada nem em versão antiga", async () => {
    const { id } = await entrevistado();
    const db = await clienteComo("entrevistador");
    const v2 = await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: RESPOSTAS_V1, p_dlps: [{ descricao: "Dor lombar", confirmada: false }] });
    const { data: modelo } = await db.rpc("modelo_termo_ativo", { p_beneficiario: id });
    const pdf = await enviarPdf(id);
    const sem = await db.rpc("registrar_termo_cpt", { p_declaracao: v2.data.declaracao_id, p_modelo: modelo, p_pdf: pdf });
    expect(sem.error?.message).toMatch(/DLP confirmada/);
    await db.rpc("salvar_retificacao", { p_beneficiario: id, p_respostas: RESPOSTAS_V1, p_dlps: [{ descricao: "Dor lombar", cid10: "M545", confirmada: true }] });
    const antiga = await db.rpc("registrar_termo_cpt", { p_declaracao: v2.data.declaracao_id, p_modelo: modelo, p_pdf: pdf });
    expect(antiga.error?.message).toMatch(/mais recente/);
  });

  it("comercial não gera termo", async () => {
    const { id, declaracao } = await comDlp();
    const db = await clienteComo("comercial");
    const r = await db.rpc("registrar_termo_cpt", { p_declaracao: declaracao, p_modelo: "aaaaaaaa-0000-0000-0000-000000000021", p_pdf: `${id}/x.pdf` });
    expect(r.error).not.toBeNull();
  });
});
