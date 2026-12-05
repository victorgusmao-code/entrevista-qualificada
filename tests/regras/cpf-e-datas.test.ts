import { describe, expect, it } from "vitest";
import { cpfValido, formatarCpf, mascararCpf } from "@/lib/regras/cpf";
import { formatarData, formatarDataHora, parseDataBr } from "@/lib/formatacao/datas";

describe("CPF", () => {
  it("aceita CPF válido com ou sem máscara", () => {
    expect(cpfValido("52601815906")).toBe(true);
    expect(cpfValido("526.018.159-06")).toBe(true);
  });
  it("recusa dígito verificador errado, repetidos e tamanho errado", () => {
    expect(cpfValido("52601815907")).toBe(false);
    expect(cpfValido("11111111111")).toBe(false);
    expect(cpfValido("1234567890")).toBe(false);
  });
  it("formata e mascara", () => {
    expect(formatarCpf("52601815906")).toBe("526.018.159-06");
    expect(mascararCpf("52601815906")).toBe("***.018.159-**");
  });
});

describe("Datas", () => {
  it("formata data pura sem deslocar o dia", () => {
    expect(formatarData("2027-01-01")).toBe("01/01/2027");
  });
  it("formata instante no fuso de São Paulo", () => {
    expect(formatarDataHora("2026-12-05T02:30:00Z")).toBe("04/12/2026 23:30");
  });
  it("lê dd/mm/aaaa e recusa datas impossíveis", () => {
    expect(parseDataBr("14/03/1975")).toBe("1975-03-14");
    expect(parseDataBr("31/02/2020")).toBeNull();
    expect(parseDataBr("2020-02-01")).toBeNull();
  });
});
