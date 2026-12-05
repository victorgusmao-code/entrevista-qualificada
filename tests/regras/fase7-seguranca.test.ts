import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";
import { clienteAnonimo, clienteComo, clienteServico, SEED, USUARIOS } from "../helpers/supabase";
import { codigoTotp } from "../helpers/totp";

const DB_URL = process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sufixo = () => Math.random().toString(36).slice(2, 8).toUpperCase();

let pg: Client;
beforeAll(async () => {
  pg = new Client({ connectionString: DB_URL });
  await pg.connect();
});
afterAll(async () => {
  await pg.end();
});

describe("Revisão de segurança: catálogo do banco", () => {
  it("toda tabela do schema public tem RLS ligado, forçado e pelo menos uma política", async () => {
    const { rows } = await pg.query(`
      select c.relname, c.relrowsecurity, c.relforcerowsecurity,
             (select count(*)::int from pg_policy p where p.polrelid = c.oid) as politicas
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'`);
    expect(rows.length).toBeGreaterThan(20);
    const problemas = rows.filter((r) => !r.relrowsecurity || !r.relforcerowsecurity || r.politicas === 0);
    expect(problemas).toEqual([]);
  });

  it("o papel anon não executa nenhuma função nem lê nenhuma tabela ou view", async () => {
    const funcoes = await pg.query(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`);
    expect(funcoes.rows).toEqual([]);
    const tabelas = await pg.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
         and has_table_privilege('anon', c.oid, 'select')`);
    expect(tabelas.rows).toEqual([]);
  });

  it("toda função security definer fixa o search_path", async () => {
    const { rows } = await pg.query(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%')`);
    expect(rows).toEqual([]);
  });

  it("funções da página pública e da retenção só rodam com a service_role", async () => {
    const { rows } = await pg.query(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and (p.proname like 'assinatura\\_%' or p.proname like 'retencao\\_%')
         and has_function_privilege('authenticated', p.oid, 'execute')`);
    expect(rows).toEqual([]);
  });

  it("a única view que ignora o RLS é a do comercial, e ela filtra por perfil", async () => {
    const { rows } = await pg.query(`
      select c.relname, pg_get_viewdef(c.oid) as def from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'v'
         and not coalesce('security_invoker=true' = any (c.reloptions), false)`);
    expect(rows.map((r) => r.relname)).toEqual(["vw_andamento_comercial"]);
    expect(rows[0].def).toMatch(/tem_perfil/);
  });

  it("buckets de gravação e documentos são privados e com limite de tamanho", async () => {
    const { rows } = await pg.query(`select id, public, file_size_limit from storage.buckets order by id`);
    for (const b of rows) {
      expect(b.public).toBe(false);
      expect(Number(b.file_size_limit)).toBeGreaterThan(0);
    }
  });

  it("anon não consegue nem gravar no log de auditoria pela API", async () => {
    const { error } = await clienteAnonimo().rpc("registrar_auditoria", { p_acao: "spam", p_entidade: "x" });
    expect(error).not.toBeNull();
  });
});

describe("Retenção e descarte", () => {
  const svc = clienteServico();
  const futuro = new Date(Date.now() + 120 * 86400000).toISOString();

  async function definir(gravacoes: number | null, documentos: number | null) {
    const sql = "update public.parametro set valor = $1::jsonb where chave = $2";
    await pg.query(sql, [JSON.stringify(gravacoes), "retencao_gravacoes_meses"]);
    await pg.query(sql, [JSON.stringify(documentos), "retencao_documentos_meses"]);
  }

  async function beneficiarioComArquivos(dispensar: boolean) {
    const { data: p } = await svc
      .from("proposta")
      .insert({ numero_planium: `F7-${sufixo()}`, operadora_id: SEED.operadora, vigencia: "2027-05-01", origem: "manual" })
      .select()
      .single();
    const { data: b } = await svc
      .from("beneficiario")
      .insert({ proposta_id: p!.id, tipo: "titular", nome: "Titular F7", cpf: "54323194897", data_nascimento: "1980-01-01", email: "f7@exemplo.local", telefone: "11988887777", entrevistador_id: USUARIOS.entrevistador.id })
      .select()
      .single();
    const id = b!.id as string;
    const grav = `${id}/g-${sufixo()}.mp4`;
    const doc = `${id}/d-${sufixo()}.pdf`;
    expect((await svc.storage.from("gravacoes").upload(grav, new Blob(["x"], { type: "video/mp4" }), { contentType: "video/mp4" })).error).toBeNull();
    expect((await svc.storage.from("documentos").upload(doc, new Blob(["%PDF"], { type: "application/pdf" }), { contentType: "application/pdf" })).error).toBeNull();
    if (dispensar) {
      const db = await clienteComo("entrevistador");
      const motivo = (await db.from("motivo_dispensa").select("id").eq("ativo", true).limit(1).single()).data!.id;
      const r = await db.rpc("registrar_dispensa", { p_beneficiario: id, p_motivo: motivo, p_observacao: "Teste de retenção" });
      expect(r.error).toBeNull();
    }
    return { id, grav, doc };
  }

  afterAll(async () => {
    await definir(null, null);
  });

  it("com prazos em aberto (null) não descarta nada", async () => {
    await definir(null, null);
    await beneficiarioComArquivos(true);
    const { data, error } = await svc.rpc("retencao_pendentes", { p_agora: futuro });
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("lista só arquivos de beneficiários em status final com prazo vencido, e registra o descarte", async () => {
    await definir(1, 2);
    const final = await beneficiarioComArquivos(true);
    const andamento = await beneficiarioComArquivos(false);

    const hoje = await svc.rpc("retencao_pendentes", {});
    expect(hoje.error).toBeNull();
    expect((hoje.data as { caminho: string }[]).some((i) => i.caminho.startsWith(final.id))).toBe(false);

    const { data } = await svc.rpc("retencao_pendentes", { p_agora: futuro, p_limite: 5000 });
    const itens = (data as { bucket: string; caminho: string; beneficiario_id: string; motivo: string }[]).filter(
      (i) => i.beneficiario_id === final.id || i.beneficiario_id === andamento.id,
    );
    expect(itens.map((i) => `${i.bucket}/${i.caminho}`).sort()).toEqual([`documentos/${final.doc}`, `gravacoes/${final.grav}`].sort());
    expect(itens[0].motivo).toMatch(/Retenção de \d+ meses/);

    // A rotina apaga do Storage e registra
    for (const i of itens) expect((await svc.storage.from(i.bucket).remove([i.caminho])).error).toBeNull();
    const reg = await svc.rpc("retencao_registrar", { p_itens: itens });
    expect(reg.data).toBe(2);
    const { data: registros } = await svc.from("descarte_registro").select("caminho, motivo").eq("registro_id", final.id);
    expect(registros!.length).toBe(2);

    const depois = await svc.rpc("retencao_pendentes", { p_agora: futuro, p_limite: 5000 });
    expect((depois.data as { beneficiario_id: string }[]).some((i) => i.beneficiario_id === final.id)).toBe(false);

    // A Gestão vê o que foi descartado; o entrevistador não.
    const gestao = await clienteComo("gestao");
    expect((await gestao.from("descarte_registro").select("id").eq("registro_id", final.id)).data!.length).toBe(2);
    const entrevistador = await clienteComo("entrevistador");
    expect((await entrevistador.from("descarte_registro").select("id")).data).toEqual([]);
  });

  it("usuários do sistema não executam a rotina", async () => {
    const gestao = await clienteComo("gestao");
    expect((await gestao.rpc("retencao_pendentes", {})).error).not.toBeNull();
    expect((await gestao.rpc("retencao_registrar", { p_itens: [] })).error).not.toBeNull();
  });
});

describe("Verificação em duas etapas", () => {
  it("com 2FA ativo, a sessão sem o código não acessa dado nenhum, nem pela API", async () => {
    const svc = clienteServico();
    const email = `mfa.${sufixo().toLowerCase()}@exemplo.local`;
    const senha = `Teste@${sufixo()}2026`;
    const { data: criado, error } = await svc.auth.admin.createUser({ email, password: senha, email_confirm: true });
    expect(error).toBeNull();
    expect((await svc.from("usuario").insert({ id: criado.user!.id, nome: "Gestão 2FA", email, perfil: "gestao" })).error).toBeNull();

    const novo = () =>
      createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

    // Ativa o 2FA
    const a = novo();
    await a.auth.signInWithPassword({ email, password: senha });
    expect((await a.from("beneficiario").select("id").eq("id", SEED.benefMaria)).data!.length).toBe(1);
    const { data: fator } = await a.auth.mfa.enroll({ factorType: "totp", friendlyName: "Celular" });
    const segredo = fator!.totp.secret;
    expect((await a.auth.mfa.challengeAndVerify({ factorId: fator!.id, code: codigoTotp(segredo) })).error).toBeNull();

    // Novo login só com senha: aal1, sem perfil, nenhum dado
    const b = novo();
    await b.auth.signInWithPassword({ email, password: senha });
    const nivel = (await b.auth.mfa.getAuthenticatorAssuranceLevel()).data!;
    expect(nivel.currentLevel).toBe("aal1");
    expect(nivel.nextLevel).toBe("aal2");
    expect((await b.from("beneficiario").select("id")).data).toEqual([]);
    expect((await b.rpc("perfil_atual")).data).toBeNull();
    expect((await b.rpc("indicadores", {})).error).not.toBeNull();

    // Com o código, volta a ter acesso
    const v = await b.auth.mfa.challengeAndVerify({ factorId: fator!.id, code: codigoTotp(segredo, Date.now() + 30_000) });
    expect(v.error).toBeNull();
    expect((await b.rpc("perfil_atual")).data).toBe("gestao");
    expect((await b.from("beneficiario").select("id").eq("id", SEED.benefMaria)).data!.length).toBe(1);
  });
});
