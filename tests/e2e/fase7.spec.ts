import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { gerarToken, hashCodigo, hashToken } from "../../src/lib/assinatura/segredos";
import { codigoTotp } from "../helpers/totp";

config({ path: ".env.local" });
const SENHA = "Senha@Dev2026";
const sufixo = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const svc = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function entrar(page: Page, email: string, senha = SENHA) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

const horaLivre = () => `${String(7 + Math.floor(Math.random() * 12)).padStart(2, "0")}:${Math.random() < 0.5 ? "00" : "30"}`;
function diaFuturo(dias: number, hora: string) {
  const d = new Date(Date.now() + dias * 86400000 - 3 * 3600000);
  return `${d.toISOString().slice(0, 10)}T${hora}`;
}

test("jornada completa: cadastro, entrevista, retificação, termo, assinatura e visão do comercial", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const n = sufixo();
  const nome = `Jornada ${n}`;

  // 1. Cadastro manual pelo entrevistador e declaração original
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto("/propostas/nova");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Número da proposta (Planium)").fill(`JOR-${n}`);
  await page.getByLabel("Operadora").selectOption({ label: "Operadora Exemplo" });
  await page.getByLabel("Vigência").fill("2027-06-01");
  await page.getByLabel("Nome completo").fill(nome);
  await page.getByLabel("CPF").fill("186.091.390-34");
  await page.getByLabel("Data de nascimento").fill("1979-08-20");
  await page.getByLabel("E-mail").fill("jornada@exemplo.com");
  await page.getByLabel("Celular com DDD").fill("(11) 97777-1234");
  await page.getByRole("button", { name: "Cadastrar proposta" }).click();
  await expect(page.getByRole("heading", { name: nome })).toBeVisible();
  const id = page.url().split("/beneficiarios/")[1].split(/[?#/]/)[0];
  await page.getByRole("button", { name: "Assumir" }).click();
  await expect(page.getByText("Ana Entrevistadora (Equipe A)")).toBeVisible();
  for (const r of await page.locator("form").filter({ hasText: "Salvar declaração original" }).locator('input[type=radio][value="nao"]').all()) {
    await r.check();
  }
  await page.getByRole("button", { name: "Salvar declaração original" }).click();
  await expect(page.getByRole("cell", { name: "Imutável" })).toBeVisible();

  // 2. Agendamento com convite
  await page.getByLabel("Data e hora", { exact: true }).fill(diaFuturo(30 + Math.floor(Math.random() * 2000), horaLivre()));
  await page.getByLabel("Link da reunião").fill("https://meet.google.com/jor-nada-xyz");
  await page.getByRole("button", { name: "Agendar e enviar convite" }).click();
  await expect(page.getByRole("heading", { name: "Entrevista agendada" })).toBeVisible();

  // 3. Entrevista com gravação e retificação com DLP
  await page.getByRole("link", { name: "Ir para a tela da entrevista" }).click();
  await expect(page.getByRole("heading", { name: `Entrevista · ${nome}` })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Iniciar entrevista" }).click();
  await page.getByLabel("Detalhamento da entrevista").fill("Relatou diabetes tipo 2 em tratamento.");
  await page.getByLabel(/Gravação da entrevista/).setInputFiles({ name: "chamada.mp4", mimeType: "video/mp4", buffer: Buffer.from([0, 0, 0, 24, 102, 116, 121, 112]) });
  await page.getByRole("button", { name: "Concluir entrevista" }).click();
  await expect(page.getByRole("link", { name: "Ouvir ou assistir a gravação" })).toBeVisible();

  await page.locator('[data-pergunta="p1"]').getByLabel("Sim").check();
  await page.getByLabel(/^Motivo da alteração: Possui ou já teve doença do coração/).fill("Informou na entrevista");
  await page.getByLabel("Buscar CID-10").fill("E11");
  await page.getByRole("option", { name: /E11/ }).first().click();
  await page.getByLabel("Descrição da DLP").fill("Diabetes tipo 2");
  await page.getByRole("button", { name: "Adicionar DLP" }).click();
  await page.getByRole("button", { name: "Salvar retificação" }).click();
  await expect(page.getByText("Retificação salva como versão 2.")).toBeVisible();

  // 4. Termo de CPT e envio para assinatura
  await page.getByRole("button", { name: "Gerar Termo de CPT" }).first().click();
  await expect(page.getByRole("link", { name: "Termo da versão 2" })).toBeVisible();
  await expect(page.getByLabel("E-mail que recebe o link")).toHaveValue("jornada@exemplo.com");
  await page.getByRole("button", { name: "Enviar para assinatura" }).click();
  await expect(page.getByText(/Link de assinatura enviado para jornada@exemplo.com/)).toBeVisible();

  // 5. Beneficiário assina pelo celular (token e código só existem no e-mail/SMS: o teste troca por conhecidos)
  const db = svc();
  const { data: envio } = await db.from("assinatura").select("id").eq("beneficiario_id", id).eq("status", "enviada").single();
  const token = gerarToken();
  await db.from("assinatura").update({ token_hash: hashToken(token) }).eq("id", envio!.id);
  const celular = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, locale: "pt-BR" });
  const b = await celular.newPage();
  const resposta = await b.goto(`/assinar/${token}`);
  expect(resposta!.headers()["referrer-policy"]).toBe("no-referrer");
  expect(resposta!.headers()["cache-control"]).toContain("no-store");
  await b.getByRole("button", { name: "Enviar código para o meu celular" }).click();
  await expect(b.getByText(/Enviamos um código de 6 dígitos/)).toBeVisible();
  await db.from("assinatura").update({ codigo_hash: hashCodigo(envio!.id, "112233") }).eq("id", envio!.id);
  await b.getByLabel("Código recebido").fill("112233");
  await b.getByRole("button", { name: "Confirmar código" }).click();
  await expect(b.getByText("Diabetes tipo 2").first()).toBeVisible();
  await b.getByLabel(/Li a declaração de saúde e o Termo de CPT/).check();
  await b.getByRole("button", { name: "Assinar documentos" }).click();
  await expect(b.getByRole("heading", { name: "Assinatura registrada" })).toBeVisible({ timeout: 15000 });
  await celular.close();

  await page.goto(`/beneficiarios/${id}`);
  await expect(page.getByText("Concluída com CPT").filter({ visible: true }).first()).toBeVisible();

  // 6. Comercial vê a conclusão com CPT, sem dado de saúde, e não abre a ficha
  const ctxComercial = await browser.newContext();
  const comercial = await ctxComercial.newPage();
  await entrar(comercial, "comercial@exemplo.local");
  await comercial.getByLabel("Beneficiário ou proposta").fill(nome);
  await comercial.getByRole("button", { name: "Filtrar" }).click();
  const linha = comercial.getByRole("row").filter({ hasText: nome });
  await expect(linha).toContainText("Concluída com CPT");
  await expect(linha).toContainText(/\*\*\*\.091\.390-\*\*/);
  await expect(comercial.getByText(/Diabetes|E11/)).toHaveCount(0);
  await comercial.goto(`/beneficiarios/${id}`);
  await expect(comercial).toHaveURL(/sem-acesso/);
  await ctxComercial.close();

  // 7. Auditoria registrou o caminho todo
  const { data: log } = await db.from("log_auditoria").select("acao").eq("registro_id", envio!.id);
  expect(log!.length).toBeGreaterThan(0);
});

test("cabeçalhos de segurança em todas as respostas", async ({ request }) => {
  const r = await request.get("/login");
  const h = r.headers();
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["strict-transport-security"]).toContain("max-age=");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("rotina de retenção só roda com o segredo do agendador", async ({ request }) => {
  expect((await request.get("/api/rotinas/retencao")).status()).toBe(401);
  expect((await request.get("/api/rotinas/retencao", { headers: { authorization: "Bearer errado" } })).status()).toBe(401);
  const ok = await request.get("/api/rotinas/retencao", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ descartados: expect.any(Number) });
});

test("verificação em duas etapas: ativar, exigir o código no login e bloquear as telas até informar", async ({ page }) => {
  const email = `doisfatores.${sufixo().toLowerCase()}@exemplo.local`;
  const senha = `Teste@${sufixo()}2026`;
  const db = svc();
  const { data: criado } = await db.auth.admin.createUser({ email, password: senha, email_confirm: true });
  await db.from("usuario").insert({ id: criado.user!.id, nome: "Gestão Dois Fatores", email, perfil: "gestao" });

  await entrar(page, email, senha);
  await expect(page.getByText("Recomendado para a Gestão: ative a verificação em duas etapas")).toBeVisible();
  await page.getByRole("link", { name: "Segurança da conta" }).first().click();
  await page.getByRole("button", { name: "Ativar verificação em duas etapas" }).click();
  await expect(page.getByRole("img", { name: "QR code para o aplicativo autenticador" })).toBeVisible();
  const segredo = (await page.locator("[data-segredo-2fa]").textContent())!;
  await page.getByLabel("Código de 6 dígitos").fill("000000");
  await page.getByRole("button", { name: "Confirmar e ativar" }).click();
  await expect(page.getByText("Código incorreto.", { exact: false })).toBeVisible();
  await page.getByLabel("Código de 6 dígitos").fill(codigoTotp(segredo));
  await page.getByRole("button", { name: "Confirmar e ativar" }).click();
  await expect(page.getByText(/Ativa desde/)).toBeVisible();

  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/login\/verificacao/);
  // Sem o código, nenhuma tela interna abre
  await page.goto("/fila");
  await expect(page).toHaveURL(/\/login\/verificacao/);
  await page.getByLabel("Código do aplicativo autenticador").fill(codigoTotp(segredo, Date.now() + 30_000));
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(page).toHaveURL(/\/fila/);
  await expect(page.getByText("Recomendado para a Gestão")).toHaveCount(0);
});
