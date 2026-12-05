import { expect, test, type Page } from "@playwright/test";

const SENHA = "Senha@Dev2026";
const sufixo = () => Math.random().toString(36).slice(2, 7).toUpperCase();

async function entrar(page: Page, email: string, senha = SENHA, esperarEntrar = true) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
  if (esperarEntrar) await expect(page).not.toHaveURL(/login/);
}

test("comercial: painel e exportação sem dados de saúde", async ({ page }) => {
  await entrar(page, "comercial@exemplo.local");
  await expect(page).toHaveURL(/comercial/);
  await expect(page.getByRole("heading", { name: "Painel comercial" })).toBeVisible();
  await page.getByLabel("Beneficiário ou proposta").fill("Pedro");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(page.getByRole("cell", { name: /Pedro/ }).first()).toBeVisible();
  await expect(page.getByText(/\*\*\*\.\d{3}\.\d{3}-\*\*/).first()).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Exportar CSV" }).click()]);
  const conteudo = (await (await download.createReadStream()).toArray()).join("");
  expect(conteudo).toContain("Proposta;Operadora;Vigência");
  expect(conteudo).toContain("Pedro");
  expect(conteudo).not.toMatch(/Hipertens|Diabetes|I10|E11|losartana/);

  for (const rota of ["/indicadores", "/configuracoes", "/usuarios", "/fila"]) {
    await page.goto(rota);
    await expect(page).toHaveURL(/sem-acesso/);
  }
});

test("gestão: indicadores e configurações", async ({ page }) => {
  await entrar(page, "gestao@exemplo.local");
  await page.goto("/indicadores");
  await expect(page.getByText("Cadastrados", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Desempenho por entrevistador" })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Bruno Entrevistador/ })).toBeVisible();

  const motivo = `Motivo E2E ${sufixo()}`;
  await page.goto("/configuracoes/motivos");
  await page.getByLabel("Novo motivo").fill(motivo);
  await page.getByRole("button", { name: "Incluir" }).click();
  await expect(page.getByText(motivo)).toBeVisible();

  const nome = `Operadora E2E ${sufixo()}`;
  await page.goto("/configuracoes/operadoras");
  await page.getByLabel("Nova operadora").fill(nome);
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await page.getByRole("link", { name: nome }).click();
  await expect(page.getByRole("heading", { name: nome })).toBeVisible();
  await page.waitForLoadState("networkidle");

  await page.getByLabel("Texto da pergunta 1").fill("Possui alguma doença crônica?");
  await page.getByRole("button", { name: "Adicionar pergunta" }).click();
  await page.getByLabel("Texto da pergunta 2").fill("Peso (kg)");
  await page.getByLabel("Tipo da pergunta 2").selectOption("numero");
  await page.getByRole("button", { name: "Publicar nova versão" }).first().click();
  await expect(page.getByText("Modelo de declaração publicado (versão 1).")).toBeVisible();

  await page.getByLabel("Texto do termo").fill("TERMO\n\nEu, {{nome}}, da {{operadora}}:\n{{vigencia}}");
  await expect(page.getByLabel("Prévia do termo")).toContainText(`Eu, Maria da Silva, da ${nome}`);
  await page.getByRole("button", { name: "Publicar nova versão" }).nth(1).click();
  await expect(page.getByText("Variável desconhecida: {{vigencia}}", { exact: false })).toBeVisible();
  await page.getByLabel("Texto do termo").fill("TERMO\n\nEu, {{nome}}:\n{{lista_dlp}}");
  await page.getByRole("button", { name: "Publicar nova versão" }).nth(1).click();
  await expect(page.getByText("Modelo de termo publicado (versão 1).")).toBeVisible();

  await page.getByLabel("Um item por linha, na ordem da entrevista").fill("Apresentar-se\nConfirmar dados");
  await page.getByRole("button", { name: "Publicar nova versão" }).nth(2).click();
  await expect(page.getByText("Roteiro publicado (versão 1).")).toBeVisible();

  await page.goto("/configuracoes/status");
  await expect(page.getByRole("checkbox", { name: "Aguardando contato para Sem contato" })).toBeChecked();
  await page.getByRole("button", { name: "Salvar transições" }).click();
  await expect(page.getByText("Transições salvas: 0 incluída(s), 0 removida(s).")).toBeVisible();

  await page.goto("/configuracoes/parametros");
  await expect(page.getByLabel("Dias no mesmo status para destacar a pendência como parada")).toHaveValue("5");
});

test("usuários: gestão cria, o novo usuário entra e, desativado, não entra mais", async ({ page, browser }) => {
  await entrar(page, "gestao@exemplo.local");
  await page.goto("/usuarios");
  await expect(page.getByLabel("Perfil").first().locator("option", { hasText: "Administrador" })).toHaveCount(0);
  const email = `novo.${sufixo().toLowerCase()}@exemplo.local`;
  await page.getByLabel("Nome").first().fill("Nova Entrevistadora");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Equipe").first().fill("Equipe C");
  await page.getByRole("button", { name: "Criar usuário" }).click();
  const senha = (await page.locator("[data-senha-temporaria]").textContent())!;
  expect(senha).toHaveLength(14);

  const outro = await browser.newContext();
  const p2 = await outro.newPage();
  await entrar(p2, email, senha);
  await expect(p2).toHaveURL(/fila/);
  await outro.close();

  await page.reload();
  const linha = page.locator(`[data-usuario="${email}"]`);
  await linha.getByRole("button", { name: "Desativar" }).click();
  await expect(linha.getByText("Usuário desativado.", { exact: false })).toBeVisible();

  const terceiro = await browser.newContext();
  const p3 = await terceiro.newPage();
  await entrar(p3, email, senha, false);
  await expect(p3.getByRole("alert").filter({ hasText: /.+/ })).toBeVisible();
  await expect(p3).toHaveURL(/login/);
  await terceiro.close();
});
