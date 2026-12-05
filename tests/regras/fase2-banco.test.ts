import { describe, expect, it } from "vitest";
import { clienteComo, clienteServico, SEED, USUARIOS } from "../helpers/supabase";

const sufixo = () => Math.random().toString(36).slice(2, 8).toUpperCase();

function proposta(numero: string, beneficiarios: object[]) {
  return { numero_planium: numero, operadora_id: SEED.operadora, vigencia: "2027-04-01", vendedor: "V", corretora: "C", beneficiarios };
}
const titular = (extra: object = {}) => ({
  tipo: "titular",
  nome: "Titular Teste",
  cpf: "62819482112",
  data_nascimento: "1990-01-01",
  email: "titular@exemplo.local",
  telefone: "11999998888",
  respostas: null,
  ...extra,
});
const dependente = (extra: object = {}) => ({
  tipo: "dependente",
  nome: "Dependente Teste",
  cpf: "99351819019",
  data_nascimento: "2015-01-01",
  email: null,
  telefone: null,
  respostas: null,
  ...extra,
});

describe("registrar_propostas (importação e cadastro manual)", () => {
  it("cria lote, proposta, beneficiários e declaração original, tudo com autor", async () => {
    const db = await clienteComo("entrevistador");
    const numero = `IMP-${sufixo()}`;
    const { data, error } = await db.rpc("registrar_propostas", {
      p_origem: "importacao",
      p_propostas: [proposta(numero, [titular({ respostas: { p1: "sim" } }), dependente()])],
      p_arquivo: "teste.xlsx",
      p_linhas_total: 3,
      p_linhas_erro: 1,
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ propostas_novas: 1, beneficiarios_novos: 2 });
    const { data: lote } = await db.from("lote_importacao").select("*").eq("id", data.lote_id).single();
    expect(lote).toMatchObject({ autor_id: USUARIOS.entrevistador.id, linhas_total: 3, linhas_ok: 2, linhas_erro: 1 });
    const { data: benefs } = await db.from("beneficiario").select("id, tipo, sugere_entrevista, proposta:proposta_id(numero_planium)").eq("proposta.numero_planium", numero).not("proposta", "is", null);
    expect(benefs!.length).toBe(2);
    const tit = benefs!.find((b) => b.tipo === "titular")!;
    expect(tit.sugere_entrevista).toBe(true); // respondeu "sim" (regra de triagem)
    const { data: decl } = await db.from("declaracao").select("numero_versao, origem, criado_por").eq("beneficiario_id", tit.id);
    expect(decl).toEqual([{ numero_versao: 1, origem: "original", criado_por: USUARIOS.entrevistador.id }]);
  });

  it("não duplica proposta existente: acrescenta só o beneficiário novo", async () => {
    const db = await clienteComo("gestao");
    const numero = `EXI-${sufixo()}`;
    await db.rpc("registrar_propostas", { p_origem: "manual", p_propostas: [proposta(numero, [titular()])] });
    const { data, error } = await db.rpc("registrar_propostas", {
      p_origem: "importacao",
      p_propostas: [proposta(numero, [titular(), dependente()])],
      p_arquivo: "x.csv",
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ propostas_novas: 0, propostas_existentes: 1, beneficiarios_novos: 1 });
    expect(data.ignorados).toHaveLength(1);
  });

  it("recusa proposta sem titular e desfaz tudo", async () => {
    const db = await clienteComo("gestao");
    const numero = `SEM-${sufixo()}`;
    const { error } = await db.rpc("registrar_propostas", { p_origem: "manual", p_propostas: [proposta(numero, [dependente()])] });
    expect(error?.message).toMatch(/precisa de um titular/);
    const { data } = await db.from("proposta").select("id").eq("numero_planium", numero);
    expect(data).toEqual([]);
  });

  it("recusa dois titulares na mesma proposta", async () => {
    const db = await clienteComo("gestao");
    const { error } = await db.rpc("registrar_propostas", {
      p_origem: "manual",
      p_propostas: [proposta(`DUO-${sufixo()}`, [titular(), titular({ cpf: "93786579741" })])],
    });
    expect(error).not.toBeNull();
  });

  it.each(["comercial", "admin"] as const)("%s não cadastra propostas", async (perfil) => {
    const db = await clienteComo(perfil);
    const { error } = await db.rpc("registrar_propostas", { p_origem: "manual", p_propostas: [proposta(`X-${sufixo()}`, [titular()])] });
    expect(error?.message).toMatch(/Sem permissão/);
  });
});

describe("Triagem", () => {
  it("sugere entrevista por idade e não sugere quando a declaração está toda negativa", async () => {
    const db = await clienteComo("gestao");
    const numero = `TRI-${sufixo()}`;
    await db.rpc("registrar_propostas", {
      p_origem: "manual",
      p_propostas: [
        proposta(numero, [
          titular({ data_nascimento: "1950-01-01", respostas: { p1: "nao" } }),
          dependente({ respostas: { p1: "nao", p8: "50", p9: "150" } }),
        ]),
      ],
    });
    const { data } = await db.from("vw_fila").select("tipo, sugere_entrevista").eq("numero_planium", numero);
    expect(data!.find((b) => b.tipo === "titular")!.sugere_entrevista).toBe(true);
    expect(data!.find((b) => b.tipo === "dependente")!.sugere_entrevista).toBe(false);
  });

  it("sugere por IMC e explica a regra atendida", async () => {
    const db = await clienteComo("gestao");
    const numero = `IMC-${sufixo()}`;
    await db.rpc("registrar_propostas", {
      p_origem: "manual",
      p_propostas: [proposta(numero, [titular({ respostas: { p1: "nao", p8: "110", p9: "170" } })])],
    });
    const { data: b } = await db.from("vw_fila").select("id, sugere_entrevista").eq("numero_planium", numero).single();
    expect(b!.sugere_entrevista).toBe(true);
    const { data: regras } = await db.rpc("regras_triagem_atendidas", { p_beneficiario: b!.id });
    expect(regras).toEqual(["IMC maior ou igual a 35"]);
  });

  it("sem declaração e sem regra atendida, a sugestão fica em aberto", async () => {
    const db = await clienteComo("gestao");
    const numero = `NUL-${sufixo()}`;
    await db.rpc("registrar_propostas", { p_origem: "manual", p_propostas: [proposta(numero, [titular()])] });
    const { data } = await db.from("vw_fila").select("sugere_entrevista").eq("numero_planium", numero).single();
    expect(data!.sugere_entrevista).toBeNull();
  });
});

describe("Atribuição de entrevistador", () => {
  async function semEntrevistador() {
    const db = await clienteComo("gestao");
    const numero = `ATR-${sufixo()}`;
    await db.rpc("registrar_propostas", { p_origem: "manual", p_propostas: [proposta(numero, [titular()])] });
    const { data } = await db.from("vw_fila").select("id").eq("numero_planium", numero).single();
    return data!.id as string;
  }

  it("entrevistador assume quem está sem entrevistador", async () => {
    const id = await semEntrevistador();
    const db = await clienteComo("entrevistador");
    const { error } = await db.from("beneficiario").update({ entrevistador_id: USUARIOS.entrevistador.id }).eq("id", id);
    expect(error).toBeNull();
  });

  it("entrevistador não atribui a outra pessoa nem tira de colega", async () => {
    const id = await semEntrevistador();
    const db = await clienteComo("entrevistador");
    const r1 = await db.from("beneficiario").update({ entrevistador_id: USUARIOS.entrevistador2.id }).eq("id", id);
    expect(r1.error?.message).toMatch(/Somente a Gestão/);
    const r2 = await db.from("beneficiario").update({ entrevistador_id: USUARIOS.entrevistador.id }).eq("id", SEED.benefPedro).select();
    expect(r2.data ?? []).toEqual([]); // fora do escopo: nada é alterado
  });

  it("gestão reatribui, mas não para quem não é entrevistador", async () => {
    const id = await semEntrevistador();
    const db = await clienteComo("gestao");
    expect((await db.from("beneficiario").update({ entrevistador_id: USUARIOS.entrevistador2.id }).eq("id", id)).error).toBeNull();
    const r = await db.from("beneficiario").update({ entrevistador_id: USUARIOS.comercial.id }).eq("id", id);
    expect(r.error?.message).toMatch(/entrevistador ativo/);
  });

  it("CPF, proposta e tipo não mudam depois do cadastro", async () => {
    const db = await clienteComo("gestao");
    const { error } = await db.from("beneficiario").update({ cpf: "93786579741" }).eq("id", SEED.benefMaria);
    expect(error?.message).toMatch(/não podem ser alterados/);
  });
});

describe("Pré-requisitos de status", () => {
  async function novo() {
    const svc = clienteServico();
    const numero = `ST-${sufixo()}`;
    const { data: p } = await svc.from("proposta").insert({ numero_planium: numero, operadora_id: SEED.operadora, vigencia: "2027-04-01", origem: "manual" }).select().single();
    const { data: b } = await svc
      .from("beneficiario")
      .insert({ proposta_id: p!.id, tipo: "titular", nome: "Status", cpf: "54323194897", data_nascimento: "1990-01-01", email: "s@exemplo.local", telefone: "11999990000", entrevistador_id: USUARIOS.entrevistador.id })
      .select()
      .single();
    return b!.id as string;
  }

  it("Sem contato exige tentativa sem sucesso registrada", async () => {
    const id = await novo();
    const db = await clienteComo("entrevistador");
    expect((await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "sem_contato" })).error?.message).toMatch(/tentativa de contato/);
    await db.from("tentativa_contato").insert({ beneficiario_id: id, canal: "whatsapp", resultado: "sem_resposta", autor_id: USUARIOS.entrevistador.id });
    expect((await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "sem_contato" })).error).toBeNull();
  });

  it("Dispensada exige registro de dispensa; Agendada exige agendamento", async () => {
    const id = await novo();
    const db = await clienteComo("entrevistador");
    expect((await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "dispensada" })).error?.message).toMatch(/dispensa com o motivo/);
    expect((await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "agendada" })).error?.message).toMatch(/agendamento/);
  });

  it("Ausência de elegibilidade exige justificativa", async () => {
    const id = await novo();
    const db = await clienteComo("entrevistador");
    expect((await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "concluida_inelegivel" })).error?.message).toMatch(/justificativa/);
    expect((await db.rpc("mudar_status", { p_beneficiario: id, p_destino: "concluida_inelegivel", p_justificativa: "Fora da faixa etária do contrato" })).error).toBeNull();
  });

  it("lista destinos permitidos e, para Gestão, a reabertura de status final", async () => {
    const id = await novo();
    const ent = await clienteComo("entrevistador");
    const { data: destinos } = await ent.rpc("destinos_status", { p_beneficiario: id });
    expect(destinos.map((d: { codigo: string }) => d.codigo).sort()).toEqual(["agendada", "concluida_inelegivel", "dispensada", "sem_contato"]);
    await ent.rpc("mudar_status", { p_beneficiario: id, p_destino: "concluida_inelegivel", p_justificativa: "x" });
    expect((await ent.rpc("destinos_status", { p_beneficiario: id })).data).toEqual([]);
    const gestao = await clienteComo("gestao");
    const { data: reabrir } = await gestao.rpc("destinos_status", { p_beneficiario: id });
    expect(reabrir.length).toBe(9);
    expect(reabrir.every((d: { reabertura: boolean }) => d.reabertura)).toBe(true);
  });
});

describe("vw_fila: escopo", () => {
  it("entrevistador vê próprios, da equipe e sem entrevistador; não vê outra equipe", async () => {
    const db = await clienteComo("entrevistador");
    const { data } = await db.from("vw_fila").select("id").in("id", [SEED.benefMaria, SEED.benefJoao, SEED.benefPedro]);
    expect(data!.map((d) => d.id).sort()).toEqual([SEED.benefMaria, SEED.benefJoao].sort());
  });
  it.each(["comercial", "admin"] as const)("%s não vê a fila", async (perfil) => {
    const db = await clienteComo(perfil);
    expect((await db.from("vw_fila").select("id")).data).toEqual([]);
  });
});
