import { describe, expect, it } from "vitest";
import { clienteAnonimo, TABELAS_CADASTRO, TABELAS_SAUDE } from "../helpers/supabase";

describe("RLS: visitante sem login", () => {
  it.each([...TABELAS_SAUDE, ...TABELAS_CADASTRO, "usuario", "vw_andamento_comercial", "log_auditoria"])(
    "não acessa %s",
    async (tabela) => {
      const db = clienteAnonimo();
      const { data, error } = await db.from(tabela).select("*");
      expect(data ?? []).toEqual([]);
      expect(error).not.toBeNull();
    },
  );
});
