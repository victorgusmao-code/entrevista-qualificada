import { describe, expect, it } from "vitest";
import { clienteComo, SEED, TABELAS_SAUDE, USUARIOS } from "../helpers/supabase";

describe("RLS: perfil Gestão", () => {
  it("lê declarações de toda a operação", async () => {
    const db = await clienteComo("gestao");
    const { data } = await db
      .from("declaracao")
      .select("id")
      .in("beneficiario_id", [SEED.benefMaria, SEED.benefJoao, SEED.benefPedro]);
    expect(data!.length).toBe(3);
  });

  it.each(TABELAS_SAUDE)("consulta %s sem erro", async (tabela) => {
    const db = await clienteComo("gestao");
    const { error } = await db.from(tabela).select("*").limit(1);
    expect(error).toBeNull();
  });

  it("lê o log de auditoria", async () => {
    const db = await clienteComo("gestao");
    const { data } = await db.from("log_auditoria").select("id").limit(1);
    expect(data!.length).toBe(1);
  });

  it("não pode promover ninguém a Administrador", async () => {
    const db = await clienteComo("gestao");
    const { error } = await db
      .from("usuario")
      .update({ perfil: "admin" })
      .eq("id", USUARIOS.comercial.id);
    expect(error?.message).toMatch(/Administradores/);
  });

  it("não pode alterar o próprio perfil", async () => {
    const db = await clienteComo("gestao");
    const { error } = await db.from("usuario").update({ perfil: "entrevistador" }).eq("id", USUARIOS.gestao.id);
    expect(error?.message).toMatch(/próprio perfil/);
  });
});
