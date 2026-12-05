import { describe, expect, it } from "vitest";
import { clienteComo, SEED } from "../helpers/supabase";

describe("RLS: perfil Entrevistador", () => {
  it("lê declarações da própria equipe e das sem entrevistador, mas não de outra equipe", async () => {
    const db = await clienteComo("entrevistador"); // Ana, Equipe A
    const { data } = await db
      .from("declaracao")
      .select("beneficiario_id")
      .in("beneficiario_id", [SEED.benefMaria, SEED.benefJoao, SEED.benefPedro]);
    const ids = data!.map((d) => d.beneficiario_id).sort();
    expect(ids).toEqual([SEED.benefMaria, SEED.benefJoao].sort());
  });

  it("não lê DLP, entrevista nem tentativas de beneficiário de outra equipe", async () => {
    const db = await clienteComo("entrevistador");
    for (const tabela of ["entrevista", "tentativa_contato"]) {
      const { data } = await db.from(tabela).select("*").eq("beneficiario_id", SEED.benefPedro);
      expect(data).toEqual([]);
    }
    const { data: dlps } = await db.from("dlp").select("*").eq("declaracao_id", SEED.declPedro);
    expect(dlps).toEqual([]);
  });

  it("vê os dados cadastrais de todos (para a fila)", async () => {
    const db = await clienteComo("entrevistador");
    const { data } = await db
      .from("beneficiario")
      .select("id")
      .in("id", [SEED.benefMaria, SEED.benefJoao, SEED.benefPedro]);
    expect(data!.length).toBe(3);
  });

  it("não usa a view comercial nem vê indicadores/auditoria", async () => {
    const db = await clienteComo("entrevistador");
    expect((await db.from("vw_andamento_comercial").select("*")).data).toEqual([]);
    expect((await db.from("log_auditoria").select("*")).data).toEqual([]);
  });

  it("não altera configurações", async () => {
    const db = await clienteComo("entrevistador");
    const { error } = await db.from("motivo_dispensa").insert({ nome: "Motivo indevido" });
    expect(error).not.toBeNull();
  });

  it("não gerencia usuários", async () => {
    const db = await clienteComo("entrevistador");
    const { data } = await db
      .from("usuario")
      .update({ equipe: "Equipe Z" })
      .eq("id", "22222222-2222-2222-2222-222222222222")
      .select();
    expect(data ?? []).toEqual([]);
  });
});
