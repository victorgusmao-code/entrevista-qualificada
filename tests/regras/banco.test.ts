import { beforeAll, describe, expect, it } from "vitest";
import { clienteComo, clienteServico, SEED, USUARIOS } from "../helpers/supabase";

// Cria um beneficiário novo (fora do seed) para não depender da ordem dos testes.
async function novoBeneficiario(entrevistadorId: string | null = USUARIOS.entrevistador.id) {
  const svc = clienteServico();
  const sufixo = Math.random().toString(36).slice(2, 8);
  const { data: proposta, error: e1 } = await svc
    .from("proposta")
    .insert({ numero_planium: `TESTE-${sufixo}`, operadora_id: SEED.operadora, vigencia: "2027-03-01", origem: "manual" })
    .select()
    .single();
  if (e1) throw e1;
  const { data: benef, error: e2 } = await svc
    .from("beneficiario")
    .insert({
      proposta_id: proposta.id,
      tipo: "dependente",
      nome: `Teste ${sufixo}`,
      cpf: "99603082430",
      data_nascimento: "2000-01-01",
      entrevistador_id: entrevistadorId,
    })
    .select("id, status_id")
    .single();
  if (e2) throw e2;
  return benef.id as string;
}

describe("RN01 e RN15: entrada e histórico de status", () => {
  it("todo beneficiário novo entra em Aguardando contato com histórico", async () => {
    const id = await novoBeneficiario();
    const gestao = await clienteComo("gestao");
    const { data } = await gestao.from("historico_status").select("status_novo_id, status_anterior_id").eq("beneficiario_id", id);
    expect(data!.length).toBe(1);
    expect(data![0].status_anterior_id).toBeNull();
    const { data: st } = await gestao.from("status").select("id").eq("codigo", "aguardando_contato").single();
    expect(data![0].status_novo_id).toBe(st!.id);
  });
});

describe("Transições de status", () => {
  let id: string;
  beforeAll(async () => {
    id = await novoBeneficiario();
  });

  it("não deixa alterar status_id direto, sem a função", async () => {
    const db = await clienteComo("entrevistador");
    const { data: st } = await db.from("status").select("id").eq("codigo", "agendada").single();
    const { error } = await db.from("beneficiario").update({ status_id: st!.id }).eq("id", id);
    expect(error?.message).toMatch(/mudar_status/);
  });

  it("recusa transição fora da tabela", async () => {
    const db = await clienteComo("entrevistador");
    const { error } = await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "concluida_com_cpt" });
    expect(error?.message).toMatch(/não permitida/);
  });

  it("aceita transição permitida e grava histórico com autor", async () => {
    const db = await clienteComo("entrevistador");
    const { data: motivo } = await db.from("motivo_dispensa").select("id").limit(1).single();
    await db.from("dispensa").insert({ beneficiario_id: id, motivo_id: motivo!.id, autor_id: USUARIOS.entrevistador.id });
    const { error } = await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "dispensada" });
    expect(error).toBeNull();
    const { data } = await db
      .from("historico_status")
      .select("autor_id")
      .eq("beneficiario_id", id)
      .order("data_hora", { ascending: false })
      .limit(1);
    expect(data![0].autor_id).toBe(USUARIOS.entrevistador.id);
  });

  it("entrevistador não reabre status final", async () => {
    const db = await clienteComo("entrevistador");
    const { error } = await db.rpc("mudar_status", {
      p_beneficiario: id,
      p_destino: "aguardando_contato",
      p_justificativa: "teste",
    });
    expect(error?.message).toMatch(/Somente a Gestão/);
  });

  it("gestão não reabre status final sem justificativa", async () => {
    const db = await clienteComo("gestao");
    const { error } = await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "aguardando_contato" });
    expect(error?.message).toMatch(/Justificativa obrigatória/);
  });

  it("gestão reabre status final com justificativa registrada no histórico", async () => {
    const db = await clienteComo("gestao");
    const { error } = await db.rpc("mudar_status", {
      p_beneficiario: id,
      p_destino: "aguardando_contato",
      p_justificativa: "Dispensa marcada por engano",
    });
    expect(error).toBeNull();
    const { data } = await db
      .from("historico_status")
      .select("justificativa")
      .eq("beneficiario_id", id)
      .order("data_hora", { ascending: false })
      .limit(1);
    expect(data![0].justificativa).toBe("Dispensa marcada por engano");
  });

  it("entrevistador não muda status de beneficiário de outra equipe", async () => {
    const db = await clienteComo("entrevistador");
    const { error } = await db.rpc("mudar_status", { p_beneficiario: SEED.benefPedro, p_destino: "sem_contato" });
    expect(error?.message).toMatch(/fora do seu escopo/);
  });
});

describe("RN03: declaração original imutável", () => {
  it.each(["entrevistador", "gestao"] as const)("%s não edita a versão 1", async (perfil) => {
    const db = await clienteComo(perfil);
    const { error } = await db.from("declaracao").update({ respostas: { p1: "sim" } }).eq("id", SEED.declMaria);
    expect(error?.message).toMatch(/versão 1/);
  });

  it.each(["entrevistador", "gestao"] as const)("%s não exclui a versão 1", async (perfil) => {
    const db = await clienteComo(perfil);
    const { error } = await db.from("declaracao").delete().eq("id", SEED.declMaria);
    // sem política de DELETE: nada é apagado
    const svc = clienteServico();
    const { data } = await svc.from("declaracao").select("id").eq("id", SEED.declMaria);
    expect(data!.length).toBe(1);
    expect(error === null || /não podem ser excluídas/.test(error.message)).toBe(true);
  });

  it("nem a service_role altera a versão 1 (garantido por trigger)", async () => {
    const svc = clienteServico();
    const { error } = await svc.from("declaracao").update({ respostas: {} }).eq("id", SEED.declMaria);
    expect(error?.message).toMatch(/versão 1/);
  });
});

describe("RN04: retificação versionada", () => {
  it("cria versão 2 com alterações e não aceita versão fora de sequência", async () => {
    const id = await novoBeneficiario();
    const db = await clienteComo("entrevistador");
    const base = { beneficiario_id: id, modelo_id: SEED.modeloDeclaracao, criado_por: USUARIOS.entrevistador.id };
    expect((await db.from("declaracao").insert({ ...base, numero_versao: 1, origem: "original", respostas: { p1: "nao" } })).error).toBeNull();
    const pulo = await db.from("declaracao").insert({ ...base, numero_versao: 3, origem: "retificacao" });
    expect(pulo.error?.message).toMatch(/fora de sequência/);
    const { data: v2, error } = await db
      .from("declaracao")
      .insert({ ...base, numero_versao: 2, origem: "retificacao", respostas: { p1: "sim" } })
      .select()
      .single();
    expect(error).toBeNull();
    const alt = await db.from("alteracao_declaracao").insert({
      declaracao_id: v2!.id,
      pergunta: "p1",
      valor_anterior: "nao",
      valor_novo: "sim",
      motivo: "Beneficiário relatou hipertensão na entrevista",
      minuto_gravacao: "12:30",
      autor_id: USUARIOS.entrevistador.id,
    });
    expect(alt.error).toBeNull();
    const { data: alts } = await db.from("alteracao_declaracao").select("id").eq("declaracao_id", v2!.id);
    const upd = await db.from("alteracao_declaracao").update({ motivo: "x" }).eq("id", alts![0].id);
    // sem permissão de UPDATE (revogado) ou bloqueado por trigger
    expect(upd.error).not.toBeNull();
  });
});

describe("RN06 e RN07: DLP e Termo de CPT", () => {
  it("DLP confirmada exige CID-10 existente", async () => {
    const db = await clienteComo("gestao");
    const semCid = await db.from("dlp").insert({ declaracao_id: SEED.declMaria, descricao: "x", confirmada: true });
    expect(semCid.error).not.toBeNull();
    const cidFalso = await db.from("dlp").insert({ declaracao_id: SEED.declMaria, descricao: "x", cid10: "Z99", confirmada: true });
    expect(cidFalso.error).not.toBeNull();
  });

  it("não gera termo sem DLP confirmada", async () => {
    const db = await clienteComo("gestao");
    const { error } = await db.from("termo_cpt").insert({
      beneficiario_id: SEED.benefMaria,
      modelo_id: "aaaaaaaa-0000-0000-0000-000000000021",
      declaracao_id: SEED.declMaria,
    });
    expect(error?.message).toMatch(/DLP confirmada/);
  });

  it("gera termo quando há DLP confirmada", async () => {
    const db = await clienteComo("gestao");
    const { error } = await db.from("termo_cpt").insert({
      beneficiario_id: SEED.benefPedro,
      modelo_id: "aaaaaaaa-0000-0000-0000-000000000021",
      declaracao_id: SEED.declPedro,
    });
    expect(error).toBeNull();
  });
});

describe("Log de auditoria somente INSERT", () => {
  it("registra escrita automaticamente", async () => {
    const db = await clienteComo("gestao");
    const { data } = await db.from("log_auditoria").select("acao, entidade").eq("entidade", "beneficiario").limit(1);
    expect(data!.length).toBe(1);
  });

  it("ninguém altera nem exclui o log, nem a service_role", async () => {
    const svc = clienteServico();
    const { data } = await svc.from("log_auditoria").select("id").limit(1).single();
    const upd = await svc.from("log_auditoria").update({ acao: "adulterado" }).eq("id", data!.id);
    expect(upd.error?.message).toMatch(/não pode ser alterado/);
    const del = await svc.from("log_auditoria").delete().eq("id", data!.id);
    expect(del.error?.message).toMatch(/não pode ser alterado/);
  });

  it("registrar_auditoria grava sempre o usuário da sessão", async () => {
    const db = await clienteComo("entrevistador");
    const { error } = await db.rpc("registrar_auditoria", {
      p_acao: "visualizar",
      p_entidade: "declaracao",
      p_registro_id: SEED.declMaria,
    });
    expect(error).toBeNull();
    const gestao = await clienteComo("gestao");
    const { data } = await gestao
      .from("log_auditoria")
      .select("usuario_id")
      .eq("acao", "visualizar")
      .order("id", { ascending: false })
      .limit(1);
    expect(data![0].usuario_id).toBe(USUARIOS.entrevistador.id);
  });
});
