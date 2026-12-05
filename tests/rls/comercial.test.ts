import { describe, expect, it } from "vitest";
import { clienteComo, TABELAS_CADASTRO, TABELAS_SAUDE } from "../helpers/supabase";

describe("RLS: perfil Comercial", () => {
  it.each(TABELAS_SAUDE)("recebe zero linhas de dados de saúde em %s", async (tabela) => {
    const db = await clienteComo("comercial");
    const { data, error } = await db.from(tabela).select("*");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it.each(TABELAS_CADASTRO)("não lê %s diretamente (só pela view)", async (tabela) => {
    const db = await clienteComo("comercial");
    const { data } = await db.from(tabela).select("*");
    expect(data).toEqual([]);
  });

  it.each(["cid10", "modelo_declaracao", "modelo_termo_cpt", "roteiro", "regra_triagem", "log_auditoria"])(
    "não lê %s",
    async (tabela) => {
      const db = await clienteComo("comercial");
      const { data } = await db.from(tabela).select("*");
      expect(data ?? []).toEqual([]);
    },
  );

  it("vê o andamento de todos os beneficiários pela view, sem campos de saúde", async () => {
    const db = await clienteComo("comercial");
    const { data, error } = await db
      .from("vw_andamento_comercial")
      .select("*")
      .in("numero_planium", ["PLN-000001", "PLN-000002"]);
    expect(error).toBeNull();
    expect(data!.length).toBe(3);
    const colunas = Object.keys(data![0]);
    for (const proibida of ["respostas", "detalhamento", "cid10", "dlp", "gravacao_path", "observacao", "justificativa", "cpf", "email", "telefone"]) {
      expect(colunas).not.toContain(proibida);
    }
    expect(colunas).toContain("conclusao_com_cpt");
    expect(data![0].cpf_mascarado).toMatch(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/);
  });

  it("não lê arquivos dos buckets de saúde", async () => {
    const db = await clienteComo("comercial");
    for (const bucket of ["gravacoes", "documentos"]) {
      const { data } = await db.storage.from(bucket).list("cccccccc-0000-0000-0000-000000000003");
      expect(data ?? []).toEqual([]);
    }
  });

  it("não cadastra proposta", async () => {
    const db = await clienteComo("comercial");
    const { error } = await db.from("proposta").insert({
      numero_planium: "PLN-COMERCIAL",
      operadora_id: "aaaaaaaa-0000-0000-0000-000000000001",
      vigencia: "2027-02-01",
      origem: "manual",
    });
    expect(error).not.toBeNull();
  });

  it("não muda status", async () => {
    const db = await clienteComo("comercial");
    const { error } = await db.rpc("mudar_status", {
      p_beneficiario: "cccccccc-0000-0000-0000-000000000001",
      p_destino: "sem_contato",
    });
    expect(error?.message).toMatch(/Sem permissão/);
  });
});
