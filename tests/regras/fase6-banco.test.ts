import { afterAll, describe, expect, it } from "vitest";
import { clienteComo, clienteServico, SEED, USUARIOS } from "../helpers/supabase";
import { paraCsv } from "@/lib/formatacao/csv";

describe("Indicadores", () => {
  it("só a Gestão calcula", async () => {
    for (const perfil of ["entrevistador", "comercial", "admin"] as const) {
      const db = await clienteComo(perfil);
      expect((await db.rpc("indicadores", {})).error?.message ?? "sem erro").not.toBe("sem erro");
    }
  });

  it("devolve volumes, taxas, tempos e desempenho, respeitando os filtros", async () => {
    const db = await clienteComo("gestao");
    const { data, error } = await db.rpc("indicadores", {});
    expect(error).toBeNull();
    expect(data.volumes.cadastrados).toBeGreaterThanOrEqual(3);
    expect(Object.keys(data)).toEqual(
      expect.arrayContaining(["volumes", "taxas", "tempos_dias", "dispensas_por_motivo", "cids", "parados_por_status", "por_status", "entrevistadores"]),
    );
    const bruno = await db.rpc("indicadores", { p_entrevistador: USUARIOS.entrevistador2.id });
    expect(bruno.data.entrevistadores).toHaveLength(1);
    expect(bruno.data.entrevistadores[0].nome).toBe("Bruno Entrevistador");
    expect(bruno.data.volumes.cadastrados).toBeLessThan(data.volumes.cadastrados);
    const futuro = await db.rpc("indicadores", { p_vigencia_de: "2099-01-01" });
    expect(futuro.data.volumes.cadastrados).toBe(0);
    expect(futuro.data.taxas.retificacao).toBeNull();
  });
});

describe("Configurações versionadas", () => {
  const svc = clienteServico();
  let operadora: string;

  afterAll(async () => {
    if (operadora) await svc.from("operadora").update({ ativa: false }).eq("id", operadora);
  });

  it("publicar nova versão desativa a anterior; só a Gestão publica", async () => {
    const db = await clienteComo("gestao");
    const { data: o } = await db.from("operadora").insert({ nome: `Operadora Teste ${Date.now()}` }).select().single();
    operadora = o!.id;
    const perguntas = [{ id: "p1", texto: "Fuma?", tipo: "sim_nao" }];
    expect((await db.rpc("publicar_versao", { p_tipo: "declaracao", p_operadora: operadora, p_conteudo: perguntas })).data).toBe(1);
    expect((await db.rpc("publicar_versao", { p_tipo: "declaracao", p_operadora: operadora, p_conteudo: [...perguntas, { id: "p2", texto: "Peso", tipo: "numero" }] })).data).toBe(2);
    const { data: versoes } = await db.from("modelo_declaracao").select("versao, ativo").eq("operadora_id", operadora).order("versao");
    expect(versoes).toEqual([{ versao: 1, ativo: false }, { versao: 2, ativo: true }]);

    const dup = await db.rpc("publicar_versao", { p_tipo: "declaracao", p_operadora: operadora, p_conteudo: [perguntas[0], perguntas[0]] });
    expect(dup.error?.message).toMatch(/repetido/);
    const tipoRuim = await db.rpc("publicar_versao", { p_tipo: "declaracao", p_operadora: operadora, p_conteudo: [{ id: "p1", texto: "x", tipo: "escala" }] });
    expect(tipoRuim.error).not.toBeNull();
    const semLista = await db.rpc("publicar_versao", { p_tipo: "termo", p_operadora: operadora, p_conteudo: "Termo de {{nome}}" });
    expect(semLista.error?.message).toMatch(/lista_dlp/);
    expect((await db.rpc("publicar_versao", { p_tipo: "termo", p_operadora: operadora, p_conteudo: "TERMO\n\n{{nome}}\n{{lista_dlp}}" })).data).toBe(1);
    expect((await db.rpc("publicar_versao", { p_tipo: "roteiro", p_operadora: operadora, p_conteudo: ["Apresentar-se"] })).data).toBe(1);

    const ent = await clienteComo("entrevistador");
    expect((await ent.rpc("publicar_versao", { p_tipo: "roteiro", p_operadora: operadora, p_conteudo: ["x"] })).error).not.toBeNull();
  });

  it("status do sistema não mudam de código nem de natureza; nome muda", async () => {
    const db = await clienteComo("gestao");
    const { data: s } = await db.from("status").select("id, nome").eq("codigo", "sem_contato").single();
    expect((await db.from("status").update({ codigo: "outro" }).eq("id", s!.id)).error?.message).toMatch(/não podem ser alterados/);
    expect((await db.from("status").update({ final: true }).eq("id", s!.id)).error).not.toBeNull();
    expect((await db.from("status").update({ nome: "Sem contato (teste)" }).eq("id", s!.id)).error).toBeNull();
    await db.from("status").update({ nome: s!.nome }).eq("id", s!.id);
    const ent = await clienteComo("entrevistador");
    const { data: nada } = await ent.from("status").update({ nome: "x" }).eq("id", s!.id).select();
    expect(nada).toEqual([]);
  });

  it("parâmetro aceita número, texto e 'a definir' (null)", async () => {
    const db = await clienteComo("gestao");
    expect((await db.rpc("salvar_parametro", { p_chave: "retencao_gravacoes_meses", p_valor: "60" })).error).toBeNull();
    expect((await db.from("parametro").select("valor").eq("chave", "retencao_gravacoes_meses").single()).data!.valor).toBe(60);
    await db.rpc("salvar_parametro", { p_chave: "retencao_gravacoes_meses", p_valor: "" });
    expect((await db.from("parametro").select("valor").eq("chave", "retencao_gravacoes_meses").single()).data!.valor).toBeNull();
    expect((await db.rpc("salvar_parametro", { p_chave: "nao_existe", p_valor: "1" })).error).not.toBeNull();
    const ent = await clienteComo("entrevistador");
    expect((await ent.rpc("salvar_parametro", { p_chave: "dias_pendencia_parada", p_valor: "1" })).error).not.toBeNull();
  });
});

describe("Painel comercial", () => {
  it("a view só tem colunas cadastrais e de andamento", async () => {
    const db = await clienteComo("comercial");
    const { data, error } = await db.from("vw_andamento_comercial").select("*").eq("beneficiario_id", SEED.benefPedro).single();
    expect(error).toBeNull();
    const proibidas = ["cpf", "respostas", "dlp", "cid10", "detalhamento", "gravacao_path", "sugere_entrevista", "email", "telefone"];
    for (const c of proibidas) expect(Object.keys(data!)).not.toContain(c);
    expect(data!.cpf_mascarado).toMatch(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/);
  });

  it("CSV: BOM, separador ; e proteção contra fórmula", () => {
    const csv = paraCsv([["Nome", "Obs"], ["=HYPERLINK(\"x\")", "a;b"], ["+5", "linha\nquebrada"]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")";"a;b"`);
    expect(csv).toContain(`'+5;"linha\nquebrada"`);
  });
});
