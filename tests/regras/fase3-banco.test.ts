import { beforeEach, describe, expect, it } from "vitest";
import { clienteComo, clienteServico, SEED, USUARIOS } from "../helpers/supabase";

const sufixo = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const emDias = (d: number, hora = 10) => {
  const x = new Date(Date.now() + d * 86400000);
  x.setUTCHours(hora + 3, Math.floor(Math.random() * 4) * 15, 0, 0); // hora de São Paulo, minutos variados
  return x.toISOString();
};

async function novo(entrevistador: string | null = USUARIOS.entrevistador.id, comContato = true) {
  const svc = clienteServico();
  const { data: p } = await svc
    .from("proposta")
    .insert({ numero_planium: `F3-${sufixo()}`, operadora_id: SEED.operadora, vigencia: "2027-04-01", origem: "manual" })
    .select()
    .single();
  const { data: t } = await svc
    .from("beneficiario")
    .insert({ proposta_id: p!.id, tipo: "titular", nome: "Titular F3", cpf: "54323194897", data_nascimento: "1980-01-01", email: "t3@exemplo.local", telefone: "11999990003", entrevistador_id: entrevistador })
    .select()
    .single();
  if (comContato) return t!.id as string;
  const { data: d } = await svc
    .from("beneficiario")
    .insert({ proposta_id: p!.id, tipo: "dependente", nome: "Dependente F3", cpf: "93786579741", data_nascimento: "2015-01-01", entrevistador_id: entrevistador })
    .select()
    .single();
  return d!.id as string;
}

async function statusDe(id: string) {
  const { data } = await clienteServico().from("beneficiario").select("status:status_id(codigo)").eq("id", id).single();
  return (data!.status as unknown as { codigo: string }).codigo;
}

describe("Tentativas de contato", () => {
  it("sem sucesso muda para Sem contato; com sucesso não muda", async () => {
    const id = await novo();
    const db = await clienteComo("entrevistador");
    const ok = await db.rpc("registrar_tentativa", { p_beneficiario: id, p_canal: "telefone", p_resultado: "sucesso" });
    expect(ok.data).toBe("aguardando_contato");
    const sem = await db.rpc("registrar_tentativa", { p_beneficiario: id, p_canal: "whatsapp", p_resultado: "sem_resposta", p_motivo: "Não respondeu" });
    expect(sem.error).toBeNull();
    expect(await statusDe(id)).toBe("sem_contato");
    // nova tentativa sem sucesso não gera transição repetida
    expect((await db.rpc("registrar_tentativa", { p_beneficiario: id, p_canal: "telefone", p_resultado: "sem_resposta" })).error).toBeNull();
  });

  it("entrevistador de outra equipe não registra tentativa", async () => {
    const id = await novo(USUARIOS.entrevistador2.id);
    const db = await clienteComo("entrevistador");
    const r = await db.rpc("registrar_tentativa", { p_beneficiario: id, p_canal: "telefone", p_resultado: "sem_resposta" });
    expect(r.error).not.toBeNull();
  });
});

describe("Agendamento", () => {
  it("agenda, atribui o entrevistador e muda para Agendada", async () => {
    const id = await novo(null);
    const db = await clienteComo("entrevistador");
    const { data: entrevistaId, error } = await db.rpc("agendar_entrevista", {
      p_beneficiario: id, p_canal: "video", p_data: emDias(3, 9), p_link: "https://meet.google.com/abc-defg-hij",
    });
    expect(error).toBeNull();
    expect(entrevistaId).toBeTruthy();
    expect(await statusDe(id)).toBe("agendada");
    const { data: b } = await db.from("beneficiario").select("entrevistador_id").eq("id", id).single();
    expect(b!.entrevistador_id).toBe(USUARIOS.entrevistador.id);
  });

  it("exige data futura, link https para vídeo e um só agendamento ativo", async () => {
    const id = await novo();
    const db = await clienteComo("entrevistador");
    const passado = await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(-1) });
    expect(passado.error?.message).toMatch(/futura/);
    const semLink = await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "video", p_data: emDias(4) });
    expect(semLink.error?.message).toMatch(/link da reunião/);
    const http = await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "video", p_data: emDias(4), p_link: "http://x" });
    expect(http.error?.message).toMatch(/https/);
    expect((await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(5, 11) })).error).toBeNull();
    const segundo = await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(6, 11) });
    expect(segundo.error?.message).toMatch(/agendamento ativo/);
  });

  it("aponta conflito de agenda do entrevistador", async () => {
    const a = await novo();
    const b = await novo();
    const db = await clienteComo("entrevistador");
    const quando = new Date(Date.now() + 20 * 86400000);
    quando.setUTCHours(17, 0, 0, 0);
    expect((await db.rpc("agendar_entrevista", { p_beneficiario: a, p_canal: "ligacao", p_data: quando.toISOString() })).error).toBeNull();
    const perto = new Date(quando.getTime() + 10 * 60000).toISOString();
    const r = await db.rpc("agendar_entrevista", { p_beneficiario: b, p_canal: "ligacao", p_data: perto });
    expect(r.error?.message).toMatch(/Conflito de agenda/);
  });

  it("só a Gestão agenda para outro entrevistador", async () => {
    const id = await novo(null);
    const ent = await clienteComo("entrevistador");
    const r = await ent.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(7), p_entrevistador: USUARIOS.entrevistador2.id });
    expect(r.error?.message).toMatch(/Somente a Gestão/);
    const gestao = await clienteComo("gestao");
    const g = await gestao.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(7, 15), p_entrevistador: USUARIOS.entrevistador2.id });
    expect(g.error).toBeNull();
  });

  it("remarca mantendo Agendada; cancela e vai para Reagendada ou ausente; reagenda de novo", async () => {
    const id = await novo();
    const db = await clienteComo("entrevistador");
    const { data: e1 } = await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(8, 9) });
    expect((await db.rpc("remarcar_entrevista", { p_entrevista: e1, p_data: emDias(9, 14) })).error).toBeNull();
    expect(await statusDe(id)).toBe("agendada");
    expect((await db.rpc("cancelar_entrevista", { p_entrevista: e1, p_motivo: "faltou", p_observacao: "Não entrou na chamada" })).error).toBeNull();
    expect(await statusDe(id)).toBe("reagendada_ausente");
    const { data: hist } = await db.from("historico_status").select("justificativa").eq("beneficiario_id", id).order("data_hora", { ascending: false }).limit(1);
    expect(hist![0].justificativa).toBe("Beneficiário faltou à entrevista: Não entrou na chamada");
    // cancelado não volta a ser editado
    expect((await db.rpc("remarcar_entrevista", { p_entrevista: e1, p_data: emDias(10) })).error).not.toBeNull();
    expect((await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(11, 16) })).error).toBeNull();
    expect(await statusDe(id)).toBe("agendada");
  });

  it("entrevista não pode ser excluída", async () => {
    const id = await novo();
    const db = await clienteComo("gestao");
    const { data: e } = await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(12, 13) });
    await clienteServico().from("entrevista").delete().eq("id", e);
    const { data } = await db.from("entrevista").select("id").eq("id", e);
    expect(data!.length).toBe(1);
  });
});

describe("Dispensa", () => {
  let motivo: string;
  beforeEach(async () => {
    const db = await clienteComo("entrevistador");
    motivo = (await db.from("motivo_dispensa").select("id").eq("ativo", true).limit(1).single()).data!.id;
  });

  it("exige motivo da lista e muda para Dispensada", async () => {
    const id = await novo();
    const db = await clienteComo("entrevistador");
    const r = await db.rpc("registrar_dispensa", { p_beneficiario: id, p_motivo: "00000000-0000-0000-0000-000000000000" });
    expect(r.error?.message).toMatch(/motivo de dispensa/);
    expect((await db.rpc("registrar_dispensa", { p_beneficiario: id, p_motivo: motivo, p_observacao: "Portabilidade comprovada" })).error).toBeNull();
    expect(await statusDe(id)).toBe("dispensada");
  });

  it("não dispensa quem já está agendado (transição não permitida) e não grava a dispensa", async () => {
    const id = await novo();
    const db = await clienteComo("entrevistador");
    await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(13, 10) });
    const r = await db.rpc("registrar_dispensa", { p_beneficiario: id, p_motivo: motivo });
    expect(r.error?.message).toMatch(/não permitida/);
    const { data } = await db.from("dispensa").select("id").eq("beneficiario_id", id);
    expect(data).toEqual([]);
  });

  it.each(["comercial", "admin"] as const)("%s não dispensa nem agenda", async (perfil) => {
    const id = await novo();
    const db = await clienteComo(perfil);
    expect((await db.rpc("registrar_dispensa", { p_beneficiario: id, p_motivo: motivo })).error).not.toBeNull();
    expect((await db.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: emDias(14) })).error).not.toBeNull();
  });
});

describe("Contato para convite", () => {
  it("dependente sem contato usa o e-mail e o celular do titular", async () => {
    const id = await novo(USUARIOS.entrevistador.id, false);
    const db = await clienteComo("entrevistador");
    const { data } = await db.rpc("contato_convite", { p_beneficiario: id }).single<{ email: string; telefone: string; do_titular: boolean }>();
    expect(data).toMatchObject({ email: "t3@exemplo.local", telefone: "11999990003", do_titular: true });
  });
});
