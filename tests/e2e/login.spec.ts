import { expect, test } from "@playwright/test";

const SENHA = "Senha@Dev2026";

async function entrar(page: import("@playwright/test").Page, email: string, senha = SENHA) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
}

test("sem login, qualquer tela leva ao login", async ({ page }) => {
  await page.goto("/fila");
  await expect(page).toHaveURL(/\/login$/);
});

test("senha errada mostra mensagem genérica", async ({ page }) => {
  await entrar(page, "entrevistador@exemplo.local", "errada");
  await expect(page.getByText("E-mail ou senha inválidos.")).toBeVisible();
});

const casos = [
  { email: "entrevistador@exemplo.local", inicio: /\/fila$/, menu: ["Fila", "Agenda", "Importação"], semMenu: ["Painel comercial", "Indicadores", "Usuários"] },
  { email: "comercial@exemplo.local", inicio: /\/comercial$/, menu: ["Painel comercial"], semMenu: ["Fila", "Agenda", "Indicadores", "Usuários"] },
  { email: "gestao@exemplo.local", inicio: /\/fila$/, menu: ["Fila", "Indicadores", "Configurações", "Usuários"], semMenu: [] },
  { email: "admin@exemplo.local", inicio: /\/usuarios$/, menu: ["Usuários"], semMenu: ["Fila", "Painel comercial", "Indicadores"] },
];

for (const c of casos) {
  test(`layout por perfil: ${c.email}`, async ({ page }) => {
    await entrar(page, c.email);
    await expect(page).toHaveURL(c.inicio);
    const nav = page.locator("nav");
    for (const item of c.menu) await expect(nav.getByRole("link", { name: item, exact: true })).toBeVisible();
    for (const item of c.semMenu) await expect(nav.getByRole("link", { name: item, exact: true })).toHaveCount(0);
  });
}

test("comercial que digita a URL da fila é barrado", async ({ page }) => {
  await entrar(page, "comercial@exemplo.local");
  await expect(page).toHaveURL(/\/comercial$/);
  await page.goto("/fila");
  await expect(page).toHaveURL(/\/sem-acesso$/);
});

test("sair encerra a sessão", async ({ page }) => {
  await entrar(page, "gestao@exemplo.local");
  await expect(page).toHaveURL(/\/fila$/);
  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/fila");
  await expect(page).toHaveURL(/\/login$/);
});
