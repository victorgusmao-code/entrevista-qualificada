import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local" });
const SENHA = "Senha@Dev2026";
const sufixo = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const svc = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).not.toHaveURL(/login/);
}

/** Beneficiário da Ana com declaração original e entrevista por vídeo agendada. */
async function agendado(nome: string) {
  const db = svc();
  const { data: p } = await db
    .from("proposta")
    .insert({ numero_planium: `F4E-${sufixo()}`, operadora_id: "aaaaaaaa-0000-0000-0000-000000000001", vigencia: "2027-03-01", origem: "manual" })
    .select()
    .single();
  const { data: b } = await db
    .from("beneficiario")
    .insert({ proposta_id: p!.id, tipo: "titular", nome, cpf: "52601815906", data_nascimento: "1970-05-10", email: "f4@exemplo.com", telefone: "11999990000", entrevistador_id: "11111111-1111-1111-1111-111111111111" })
    .select()
    .single();
  await db.from("declaracao").insert({
    beneficiario_id: b!.id,
    modelo_id: "aaaaaaaa-0000-0000-0000-000000000011",
    numero_versao: 1,
    origem: "original",
    respostas: { p1: "nao", p2: "nao", p3: "nao", p4: "nao", p5: "nao", p6: "nao", p8: "88", p9: "170" },
  });
  const ana = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  await ana.auth.signInWithPassword({ email: "entrevistador@exemplo.local", password: SENHA });
  const quando = new Date(Date.now() + (40 + Math.floor(Math.random() * 3000)) * 86400000);
  quando.setUTCHours(12 + Math.floor(Math.random() * 8), Math.floor(Math.random() * 4) * 15, 0, 0);
  const { error } = await ana.rpc("agendar_entrevista", { p_beneficiario: b!.id, p_canal: "video", p_data: quando.toISOString(), p_link: "https://meet.google.com/abc-defg-hij" });
  if (error) throw error;
  return b!.id as string;
}

test("entrevista: inicia, conclui com gravação, retifica com DLP e gera o Termo de CPT", async ({ page }) => {
  const nome = `Entrevistado ${sufixo()}`;
  const id = await agendado(nome);
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto(`/beneficiarios/${id}`);
  await page.getByRole("link", { name: "Ir para a tela da entrevista" }).click();
  await expect(page.getByRole("heading", { name: `Entrevista · ${nome}` })).toBeVisible();
  await page.waitForLoadState("networkidle");

  await expect(page.getByRole("link", { name: "Abrir no Google Meet" })).toHaveAttribute("href", "https://meet.google.com/abc-defg-hij");
  await expect(page.getByText("Informar que a entrevista está sendo gravada")).toBeVisible();
  await expect(page.getByText("Inicie a entrevista para retificar durante a chamada.")).toBeVisible();

  await page.getByRole("button", { name: "Iniciar entrevista" }).click();
  await expect(page.getByLabel("Detalhamento da entrevista")).toBeVisible();

  // Sem gravação não conclui
  await page.getByLabel("Detalhamento da entrevista").fill("Beneficiária relatou hipertensão diagnosticada em 2020.");
  await page.getByRole("button", { name: "Concluir entrevista" }).click();
  await expect(page.getByText("Selecione o arquivo da gravação.")).toBeVisible();

  await page.getByLabel(/Gravação da entrevista/).setInputFiles({ name: "chamada.mp4", mimeType: "video/mp4", buffer: Buffer.from([0, 0, 0, 24, 102, 116, 121, 112]) });
  await page.getByRole("button", { name: "Concluir entrevista" }).click();
  await expect(page.getByRole("link", { name: "Ouvir ou assistir a gravação" })).toBeVisible();
  await expect(page.getByText("Em retificação", { exact: true }).filter({ visible: true })).toBeVisible();

  // Retificação: muda a pergunta 1 e registra a DLP com CID-10
  const p1 = page.locator('[data-pergunta="p1"]');
  await p1.getByLabel("Sim").check();
  await page.getByLabel(/^Motivo da alteração: Possui ou já teve doença do coração/).fill("Informou hipertensão na entrevista");
  await page.getByLabel(/^Minuto da gravação: Possui ou já teve doença do coração/).fill("03:15");
  await page.getByLabel("Buscar CID-10").fill("hipertens");
  await page.getByRole("option", { name: /I10 Hipertensão essencial/ }).click();
  await page.getByLabel("Descrição da DLP").fill("Hipertensão arterial");
  await page.getByRole("button", { name: "Adicionar DLP" }).click();
  await expect(page.locator('[data-dlp="Hipertensão arterial"]').getByLabel("Confirmada")).toBeChecked();
  await page.getByRole("button", { name: "Salvar retificação" }).click();
  await expect(page.getByText("Retificação salva como versão 2.")).toBeVisible();

  await expect(page.getByRole("heading", { name: "Comparativo: original × versão 2" })).toBeVisible();
  await expect(page.getByText("Motivo: Informou hipertensão na entrevista")).toBeVisible();
  await expect(page.getByText(/minuto 03:15/)).toBeVisible();

  // Sem mudança nenhuma, não grava nova versão
  await page.getByRole("button", { name: "Salvar retificação" }).click();
  await expect(page.getByText("Nenhuma alteração em relação à versão atual")).toBeVisible();

  await page.getByRole("button", { name: "Gerar Termo de CPT" }).click();
  const link = page.getByRole("link", { name: "Termo da versão 2" });
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  const pdf = await page.request.get(href!);
  expect(pdf.ok()).toBe(true);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  const grav = await page.request.get(`/beneficiarios/${id}/gravacao/${await page.getByRole("link", { name: "Ouvir ou assistir a gravação" }).getAttribute("href").then((h) => h!.split("/").pop())}`);
  expect(grav.ok()).toBe(true);
});

test("comercial não acessa a tela da entrevista nem a busca de CID-10", async ({ page }) => {
  await entrar(page, "comercial@exemplo.local");
  await page.goto("/beneficiarios/cccccccc-0000-0000-0000-000000000001/entrevista");
  await expect(page).toHaveURL(/sem-acesso/);
  const r = await page.request.get("/api/cid10?q=I10");
  expect(r.status()).toBe(403);
});
