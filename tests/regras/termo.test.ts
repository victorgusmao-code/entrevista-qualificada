import { describe, expect, it } from "vitest";
import { formatarCid, listarDlp, montarTextoTermo } from "@/lib/termo/montar";

const dados = {
  nome: "Maria da Silva ",
  cpf: "54323194897",
  proposta: "PLN-000001",
  operadora: "Operadora Exemplo",
  dlps: [
    { descricao: "Hipertensão arterial", cid10: "I10" },
    { descricao: "Diabetes tipo 2", cid10: "E119" },
  ],
};

describe("Termo de CPT", () => {
  it("substitui todas as variáveis do modelo", () => {
    const texto = montarTextoTermo("Eu, {{nome}}, CPF {{ cpf }}, proposta {{proposta}} na {{operadora}}:\n{{lista_dlp}}", dados);
    expect(texto).toBe(
      "Eu, Maria da Silva, CPF 543.231.948-97, proposta PLN-000001 na Operadora Exemplo:\n1. Hipertensão arterial (CID-10 I10)\n2. Diabetes tipo 2 (CID-10 E11.9)",
    );
  });

  it("mantém variável desconhecida para a Gestão corrigir o modelo", () => {
    expect(montarTextoTermo("{{nome}} {{vigencia}}", dados)).toBe("Maria da Silva {{vigencia}}");
  });

  it("recusa termo sem DLP", () => {
    expect(() => montarTextoTermo("{{lista_dlp}}", { ...dados, dlps: [] })).toThrow(/DLP confirmada/);
  });

  it("formata CID-10 e lista", () => {
    expect(formatarCid("m545")).toBe("M54.5");
    expect(formatarCid("I10")).toBe("I10");
    expect(listarDlp([{ descricao: "Asma", cid10: null }])).toBe("1. Asma");
  });
});
