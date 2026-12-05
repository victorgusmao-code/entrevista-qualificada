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

import { localSaoPauloParaIso, isoParaLocalSaoPaulo, inicioDaSemana, intervaloSaoPaulo, hojeSaoPaulo, dataSaoPaulo } from "@/lib/formatacao/datas";

describe("Datas da agenda (São Paulo)", () => {
  it("converte o horário digitado em São Paulo para UTC e de volta", () => {
    expect(localSaoPauloParaIso("2026-12-10T14:00")).toBe("2026-12-10T17:00:00.000Z");
    expect(isoParaLocalSaoPaulo("2026-12-10T17:00:00.000Z")).toBe("2026-12-10T14:00");
    expect(localSaoPauloParaIso("10/12/2026 14:00")).toBeNull();
  });
  it("semana começa na segunda", () => {
    expect(inicioDaSemana("2026-12-05")).toBe("2026-11-30"); // sábado
    expect(inicioDaSemana("2026-12-06")).toBe("2026-11-30"); // domingo
    expect(inicioDaSemana("2026-12-07")).toBe("2026-12-07"); // segunda
  });
  it("dia de São Paulo vira à meia-noite local, não à meia-noite UTC", () => {
    expect(intervaloSaoPaulo("2026-12-05", 1)).toEqual({ de: "2026-12-05T03:00:00.000Z", ate: "2026-12-06T03:00:00.000Z" });
    expect(hojeSaoPaulo(new Date("2026-12-06T02:30:00Z"))).toBe("2026-12-05");
    expect(dataSaoPaulo("2026-12-06T02:30:00Z")).toBe("2026-12-05");
  });
});
