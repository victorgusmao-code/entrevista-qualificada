import { describe, expect, it } from "vitest";
import { clienteComo, TABELAS_CADASTRO, TABELAS_SAUDE, USUARIOS } from "../helpers/supabase";

describe("RLS: perfil Administrador", () => {
  it.each([...TABELAS_SAUDE, ...TABELAS_CADASTRO])("recebe zero linhas em %s", async (tabela) => {
    const db = await clienteComo("admin");
    const { data, error } = await db.from(tabela).select("*");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("recebe zero linhas na view comercial (não vê dados de propostas)", async () => {
    const db = await clienteComo("admin");
    const { data } = await db.from("vw_andamento_comercial").select("*");
    expect(data).toEqual([]);
  });

  it("lê e gerencia usuários", async () => {
    const db = await clienteComo("admin");
    const { data } = await db.from("usuario").select("id, perfil");
    // os 5 do seed (outros testes podem ter criado mais)
    const ids = data!.map((u) => u.id);
    for (const u of Object.values(USUARIOS)) expect(ids).toContain(u.id);
  });

  it("não lê arquivos dos buckets de saúde", async () => {
    const db = await clienteComo("admin");
    const { data } = await db.storage.from("gravacoes").list("cccccccc-0000-0000-0000-000000000003");
    expect(data ?? []).toEqual([]);
  });
});
