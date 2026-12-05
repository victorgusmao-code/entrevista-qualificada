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

async function novoBeneficiario(nome: string) {
  const db = svc();
  const { data: p } = await db
    .from("proposta")
    .insert({ numero_planium: `F3E-${sufixo()}`, operadora_id: "aaaaaaaa-0000-0000-0000-000000000001", vigencia: "2027-03-01", origem: "manual" })
    .select()
    .single();
  const { data: b } = await db
    .from("beneficiario")
    .insert({ proposta_id: p!.id, tipo: "titular", nome, cpf: "52601815906", data_nascimento: "1980-01-01", email: "f3@exemplo.com", telefone: "11999990000", entrevistador_id: "11111111-1111-1111-1111-111111111111" })
    .select()
    .single();
  return b!.id as string;
}

// horário aleatório em blocos de 30 min para não colidir com execuções anteriores (conflito de agenda)
const horaLivre = () => `${String(7 + Math.floor(Math.random() * 12)).padStart(2, "0")}:${Math.random() < 0.5 ? "00" : "30"}`;

function diaFuturo(dias: number, hora: string) {
  const d = new Date(Date.now() + dias * 86400000 - 3 * 3600000);
  return `${d.toISOString().slice(0, 10)}T${hora}`;
}

test("ficha: tentativa sem sucesso, agendamento com convite, ausência e dispensa recusada", async ({ page }) => {
  const nome = `Contato ${sufixo()}`;
  const id = await novoBeneficiario(nome);
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto(`/beneficiarios/${id}`);
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Registrar tentativa" }).click();
  await expect(page.getByText('Tentativa registrada. Status: "Sem contato".')).toBeVisible();
  await page.reload();
  await expect(page.getByText("Sem contato", { exact: true }).first()).toBeVisible();

  await page.getByLabel("Data e hora", { exact: true }).fill(diaFuturo(30 + Math.floor(Math.random() * 300), horaLivre()));
  await page.getByLabel("Link da reunião").fill("https://meet.google.com/abc-defg-hij");
  await page.getByRole("button", { name: "Agendar e enviar convite" }).click();
  // a ficha é atualizada e passa a mostrar o agendamento ativo
  await expect(page.getByRole("heading", { name: "Entrevista agendada" })).toBeVisible();
  await expect(page.getByText("Agendada", { exact: true }).first()).toBeVisible();

  await page.getByLabel("O que aconteceu").selectOption("faltou");
  await page.getByRole("button", { name: "Cancelar agendamento" }).click();
  await expect(page.getByText(/Reagendada ou ausente/).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Beneficiário faltou à entrevista")).toBeVisible();
  // Reagendada ou ausente não permite dispensa: o formulário some
  await expect(page.getByRole("button", { name: "Dispensar entrevista" })).toHaveCount(0);
});

test("ficha: dispensa com motivo", async ({ page }) => {
  const id = await novoBeneficiario(`Dispensa ${sufixo()}`);
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto(`/beneficiarios/${id}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Motivo da dispensa").selectOption({ label: "Portabilidade de carências" });
  await page.getByRole("button", { name: "Dispensar entrevista" }).click();
  await expect(page.getByText("Dispensada", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Dispensar entrevista" })).toHaveCount(0);
});

test("agenda: criar pela busca, ver na semana, remarcar e ver o dia", async ({ page }) => {
  const nome = `Agenda ${sufixo()}`;
  await novoBeneficiario(nome);
  await entrar(page, "entrevistador@exemplo.local");
  const data = diaFuturo(30 + Math.floor(Math.random() * 300), "06:30");
  await page.goto(`/agenda?data=${data.slice(0, 10)}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Beneficiário (nome ou CPF)").fill(`${nome} — 526.018.159-06`);
  await page.getByLabel("Canal").selectOption("ligacao");
  await page.getByLabel("Data e hora", { exact: true }).fill(data);
  await page.getByRole("button", { name: "Agendar e enviar convite" }).click();
  await expect(page.getByText(/Convite enviado por WhatsApp/)).toBeVisible();
  await page.reload();
  const item = page.locator("details").filter({ hasText: nome });
  await expect(item).toContainText("06:30");

  await item.locator("summary").click();
  await item.getByLabel("Nova data e hora").fill(`${data.slice(0, 10)}T19:30`);
  await item.getByRole("button", { name: "Remarcar e reenviar convite" }).click();
  await expect(item.getByText(/Entrevista remarcada/)).toBeVisible();
  await page.goto(`/agenda?visao=dia&data=${data.slice(0, 10)}`);
  await expect(page.locator("details").filter({ hasText: nome })).toContainText("19:30");
});

test("notificações mostram as entrevistas de hoje", async ({ page }) => {
  const nome = `Hoje ${sufixo()}`;
  const id = await novoBeneficiario(nome);
  const daqui = new Date(Date.now() + 2 * 3600000);
  // só faz sentido se ainda for hoje em São Paulo daqui a 2h
  test.skip(new Date(daqui.getTime() - 3 * 3600000).getUTCDate() !== new Date(Date.now() - 3 * 3600000).getUTCDate(), "fim do dia");
  await svc().from("entrevista").insert({ beneficiario_id: id, entrevistador_id: "11111111-1111-1111-1111-111111111111", canal: "ligacao", data_agendada: daqui.toISOString() });
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto("/notificacoes");
  await expect(page.getByRole("link", { name: nome })).toBeVisible();
});
