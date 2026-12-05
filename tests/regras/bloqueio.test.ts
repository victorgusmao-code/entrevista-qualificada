import { describe, expect, it } from "vitest";
import { loginBloqueado } from "@/lib/auth/bloqueio";
import { problemasDaSenha } from "@/lib/auth/senha";
import { perfisDaRota, rotaInicial, menuDoPerfil } from "@/lib/auth/perfis";

const agora = new Date("2026-12-05T12:00:00Z");
const falha = (min: number) => ({ sucesso: false, data_hora: new Date(agora.getTime() - min * 60_000).toISOString() });

describe("Bloqueio de login", () => {
  it("bloqueia após N falhas seguidas recentes", () => {
    const r = loginBloqueado([falha(1), falha(2), falha(3), falha(4), falha(5)], 5, 15, agora);
    expect(r.bloqueado).toBe(true);
  });
  it("não bloqueia com menos de N falhas ou com sucesso no meio", () => {
    expect(loginBloqueado([falha(1), falha(2)], 5, 15, agora).bloqueado).toBe(false);
    expect(
      loginBloqueado([falha(1), falha(2), { sucesso: true, data_hora: agora.toISOString() }, falha(4), falha(5)], 5, 15, agora)
        .bloqueado,
    ).toBe(false);
  });
  it("libera depois do tempo de bloqueio", () => {
    expect(loginBloqueado([falha(20), falha(21), falha(22), falha(23), falha(24)], 5, 15, agora).bloqueado).toBe(false);
  });
});

describe("Senha forte", () => {
  it("exige 10 caracteres, maiúscula, minúscula e número", () => {
    expect(problemasDaSenha("Senha@Dev2026")).toEqual([]);
    expect(problemasDaSenha("curta1A")).toContain("ter pelo menos 10 caracteres");
    expect(problemasDaSenha("semnumeroaqui")).toEqual(["ter uma letra maiúscula", "ter um número"]);
  });
});

describe("Rotas por perfil", () => {
  it("cada perfil tem sua rota inicial", () => {
    expect(rotaInicial("entrevistador")).toBe("/fila");
    expect(rotaInicial("comercial")).toBe("/comercial");
    expect(rotaInicial("gestao")).toBe("/fila");
    expect(rotaInicial("admin")).toBe("/usuarios");
  });
  it("comercial e admin não veem telas com dados de saúde", () => {
    for (const p of ["comercial", "admin"] as const) {
      const hrefs = menuDoPerfil(p).map((i) => i.href);
      expect(hrefs).not.toContain("/fila");
      expect(hrefs).not.toContain("/agenda");
    }
    expect(perfisDaRota("/beneficiarios/123")).toEqual(["entrevistador", "gestao"]);
    expect(perfisDaRota("/indicadores")).toEqual(["gestao"]);
  });
});
