import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { lerPlanilha } from "@/lib/importacao/ler";
import { validarPlanilha, normalizarCelular } from "@/lib/importacao/validar";
import { mapearCabecalhos } from "@/lib/importacao/mapeamento";

const OPERADORAS = [{ id: "op1", nome: "Operadora Exemplo" }];
const CAB = ["Número da Proposta", "Operadora", "Vigência", "Tipo", "Nome", "CPF", "Data de Nascimento", "E-mail", "Telefone", "Vendedor", "Corretora", "decl_p1"];

function linha(v: Partial<Record<string, string>>) {
  const base: Record<string, string> = {
    "Número da Proposta": "P1",
    Operadora: "operadora exemplo",
    "Vigência": "01/02/2027",
    Tipo: "Titular",
    Nome: "Maria",
    CPF: "526.018.159-06",
    "Data de Nascimento": "14/03/1975",
    "E-mail": "maria@exemplo.com",
    Telefone: "(11) 99999-0001",
    Vendedor: "",
    Corretora: "",
    decl_p1: "",
  };
  return { ...base, ...v } as Record<string, string>;
}

const ctx = { operadoras: OPERADORAS, propostasExistentes: {}, hoje: "2026-12-05" };

describe("Mapeamento de colunas", () => {
  it("reconhece cabeçalhos com acento, espaço e caixa", () => {
    const m = mapearCabecalhos(CAB);
    expect(m.faltando).toEqual([]);
    expect(m.campos.numero_proposta).toBe("Número da Proposta");
    expect(m.respostas).toEqual({ p1: "decl_p1" });
  });
  it("aponta coluna obrigatória faltando", () => {
    const r = validarPlanilha(["Nome", "CPF"], [], ctx);
    expect(r.errosCabecalho).toContain("Coluna obrigatória não encontrada: numero_proposta");
  });
});

describe("Validação por linha", () => {
  it("aceita linha válida e normaliza CPF, telefone e resposta", () => {
    const r = validarPlanilha(CAB, [linha({ decl_p1: "Sim" })], ctx);
    expect(r.linhas[0].erros).toEqual([]);
    expect(r.propostas[0].beneficiarios[0]).toMatchObject({ cpf: "52601815906", telefone: "11999990001", respostas: { p1: "sim" } });
    expect(r.propostas[0]).toMatchObject({ operadora_id: "op1", vigencia: "2027-02-01" });
  });

  it("aponta cada erro da linha", () => {
    const r = validarPlanilha(
      CAB,
      [linha({ Operadora: "Inexistente", "Vigência": "2027-02-01", CPF: "123", "E-mail": "", Telefone: "1133334444", Tipo: "Cônjuge" })],
      ctx,
    );
    const erros = r.linhas[0].erros.join(" | ");
    expect(erros).toMatch(/Operadora "Inexistente" não cadastrada/);
    expect(erros).toMatch(/Vigência inválida/);
    expect(erros).toMatch(/Tipo deve ser/);
    expect(erros).toMatch(/CPF inválido/);
    expect(erros).toMatch(/celular com DDD/);
  });

  it("exige e-mail e telefone só do titular", () => {
    const r = validarPlanilha(
      CAB,
      [linha({}), linha({ Tipo: "Dependente", Nome: "João", CPF: "08301661305", "E-mail": "", Telefone: "" })],
      ctx,
    );
    expect(r.linhas.every((l) => l.erros.length === 0)).toBe(true);
    expect(r.propostas[0].beneficiarios.map((b) => b.tipo)).toEqual(["titular", "dependente"]);
  });

  it("recusa proposta sem titular, mas importa as outras propostas", () => {
    const r = validarPlanilha(
      CAB,
      [linha({ "Número da Proposta": "SEM", Tipo: "Dependente" }), linha({ "Número da Proposta": "OK" })],
      ctx,
    );
    expect(r.linhas[0].erros).toContain("A proposta precisa de um titular válido");
    expect(r.propostas.map((p) => p.numero_planium)).toEqual(["OK"]);
    expect(r.resumo).toMatchObject({ total: 2, validas: 1, comErro: 1 });
  });

  it("recusa CPF repetido e dois titulares na mesma proposta", () => {
    const r = validarPlanilha(CAB, [linha({}), linha({ Nome: "Outra" })], ctx);
    expect(r.linhas[1].erros.join()).toMatch(/CPF repetido/);
    expect(r.linhas[1].erros.join()).toMatch(/já tem um titular/);
  });

  it("acrescenta dependente a proposta existente e ignora quem já está cadastrado", () => {
    const r = validarPlanilha(
      CAB,
      [linha({}), linha({ Tipo: "Dependente", Nome: "Novo", CPF: "08301661305", "E-mail": "", Telefone: "" })],
      { ...ctx, propostasExistentes: { P1: { operadora_id: "op1", tem_titular: true, cpfs: ["52601815906"] } } },
    );
    expect(r.linhas[0].avisos[0]).toMatch(/Já cadastrado/);
    expect(r.propostas[0].beneficiarios.map((b) => b.nome)).toEqual(["Novo"]);
    expect(r.resumo).toMatchObject({ validas: 1, jaCadastradas: 1 });
  });

  it("celular: aceita +55 e recusa fixo", () => {
    expect(normalizarCelular("+55 11 99999-0001")).toBe("11999990001");
    expect(normalizarCelular("1133334444")).toBeNull();
  });
});

describe("Leitura de arquivo", () => {
  it("lê .xlsx com datas e CPF numérico", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Planilha");
    ws.addRow(CAB);
    ws.addRow(["P9", "Operadora Exemplo", new Date(Date.UTC(2027, 1, 1)), "Titular", "Ana", 8301661305, new Date(Date.UTC(1980, 4, 20)), "ana@x.com", "11988887777", "", "", "não"]);
    const buf = await wb.xlsx.writeBuffer();
    const lida = await lerPlanilha("teste.xlsx", buf as ArrayBuffer);
    const r = validarPlanilha(lida.cabecalhos, lida.linhas, ctx);
    expect(r.linhas[0].erros).toEqual([]);
    expect(r.propostas[0].beneficiarios[0]).toMatchObject({ cpf: "08301661305", data_nascimento: "1980-05-20", respostas: { p1: "nao" } });
  });

  it("lê .csv com ponto e vírgula em latin1", async () => {
    const texto = "numero_proposta;operadora;vigencia;tipo;nome;cpf;data_nascimento;email;telefone\nP2;Operadora Exemplo;01/02/2027;Titular;José Araújo;52601815906;14/03/1975;jose@x.com;11977776666\n";
    const bytes = Uint8Array.from([...texto].map((c) => c.charCodeAt(0))); // latin1
    const lida = await lerPlanilha("teste.csv", bytes.buffer);
    expect(lida.linhas[0].nome).toBe("José Araújo");
  });

  it("recusa outros formatos", async () => {
    await expect(lerPlanilha("x.xls", new ArrayBuffer(0))).rejects.toThrow(/xlsx ou .csv/);
  });
});
