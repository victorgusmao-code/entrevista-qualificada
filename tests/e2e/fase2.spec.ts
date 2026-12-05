import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const SENHA = "Senha@Dev2026";
const sufixo = () => Math.random().toString(36).slice(2, 7).toUpperCase();

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).not.toHaveURL(/login/);
}

async function planilha(linhas: (string | number | Date)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Propostas");
  ws.addRow(["numero_proposta", "operadora", "vigencia", "tipo", "nome", "cpf", "data_nascimento", "email", "telefone", "vendedor", "corretora", "decl_p1"]);
  linhas.forEach((l) => ws.addRow(l));
  const arquivo = path.join(mkdtempSync(path.join(tmpdir(), "imp-")), "propostas.xlsx");
  writeFileSync(arquivo, Buffer.from(await wb.xlsx.writeBuffer()));
  return arquivo;
}

test("importa planilha: prévia com erro por linha e importa só as válidas", async ({ page }) => {
  const n = sufixo();
  const arquivo = await planilha([
    [`E2E-${n}`, "Operadora Exemplo", "01/03/2027", "Titular", `Titular E2E ${n}`, "526.018.159-06", "10/10/1980", "t@exemplo.com", "11999990000", "Vend", "Corr", "Sim"],
    [`E2E-${n}`, "Operadora Exemplo", "01/03/2027", "Dependente", `Dependente E2E ${n}`, "08301661305", "10/10/2012", "", "", "Vend", "Corr", "Não"],
    [`ERR-${n}`, "Operadora Inexistente", "2027-03-01", "Titular", "Com Erro", "11111111111", "10/10/1980", "", "", "", "", ""],
  ]);
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto("/importacao");
  await page.waitForLoadState("networkidle"); // espera a hidratação antes de escolher o arquivo
  await page.getByLabel(/Planilha/).setInputFiles(arquivo);
  await expect(page.getByText("2 válidas")).toBeVisible();
  await expect(page.getByText("1 com erro")).toBeVisible();
  await expect(page.getByText('Operadora "Operadora Inexistente" não cadastrada')).toBeVisible();
  await expect(page.getByText("CPF inválido")).toBeVisible();
  await page.getByRole("button", { name: "Importar 2 linha(s) válida(s)" }).click();
  await expect(page.getByText(/2 beneficiário\(s\) cadastrado\(s\) em 1 proposta/)).toBeVisible();
  await expect(page.getByRole("cell", { name: "propostas.xlsx" }).first()).toBeVisible();

  // Na fila, com triagem sugerindo entrevista para quem respondeu "Sim"
  await page.goto(`/fila?busca=E2E-${n}`);
  const linhaTitular = page.getByRole("row", { name: new RegExp(`Titular E2E ${n}`) });
  await expect(linhaTitular.getByText("Sugere entrevista")).toBeVisible();
  await expect(linhaTitular.getByText("Aguardando contato")).toBeVisible();
});

test("cadastro manual, assumir pela fila e ficha com declaração e status", async ({ page }) => {
  const n = sufixo();
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto("/propostas/nova");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Número da proposta (Planium)").fill(`MAN-${n}`);
  await page.getByLabel("Operadora").selectOption({ label: "Operadora Exemplo" });
  await page.getByLabel("Vigência").fill("2027-03-01");
  await page.getByLabel("Nome completo").fill(`Manual ${n}`);
  await page.getByLabel("CPF").fill("186.091.390-34");
  await page.getByLabel("Data de nascimento").fill("1985-05-05");
  await page.getByLabel("E-mail").fill("manual@exemplo.com");
  await page.getByLabel("Celular com DDD").fill("(21) 98888-7777");
  await page.getByRole("button", { name: "Cadastrar proposta" }).click();
  await expect(page.getByRole("heading", { name: `Manual ${n}` })).toBeVisible();
  await expect(page.getByText("Proposta cadastrada.")).toBeVisible();

  // Assumir
  await page.getByRole("button", { name: "Assumir" }).click();
  await expect(page.getByText("Ana Entrevistadora (Equipe A)")).toBeVisible();

  // Declaração original digitada
  for (const pergunta of await page.locator("form").filter({ hasText: "Salvar declaração original" }).locator('input[type=radio][value="nao"]').all()) {
    await pergunta.check();
  }
  await page.getByRole("button", { name: "Salvar declaração original" }).click();
  await expect(page.getByText("Respostas da declaração original")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Imutável" })).toBeVisible();
  await expect(page.getByText("Triagem não sugere entrevista")).toBeVisible();

  // Pré-requisito: Dispensada sem registro de dispensa é recusada
  await page.getByLabel("Novo status").selectOption({ label: "Dispensada" });
  await page.getByRole("button", { name: "Mudar status" }).click();
  await expect(page.getByText(/Registre a dispensa com o motivo/)).toBeVisible();

  // Ausência de elegibilidade com justificativa
  await page.getByLabel("Novo status").selectOption({ label: "Concluída: ausência de elegibilidade" });
  await page.getByLabel("Justificativa").fill("Fora das regras de elegibilidade do contrato");
  await page.getByRole("button", { name: "Mudar status" }).click();
  // status final: o entrevistador não tem mais para onde mover (só a Gestão reabre)
  await expect(page.getByLabel("Novo status")).toHaveCount(0);
  await expect(page.getByText("“Fora das regras de elegibilidade do contrato”")).toBeVisible();
});

test("entrevistador de outra equipe vê só dados cadastrais na ficha", async ({ page }) => {
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto("/beneficiarios/cccccccc-0000-0000-0000-000000000003");
  await expect(page.getByText("Este beneficiário é de outra equipe")).toBeVisible();
  await expect(page.getByText("Declaração de saúde")).toHaveCount(0);
});

test("filtro de prazo e de entrevistador na fila", async ({ page }) => {
  await entrar(page, "gestao@exemplo.local");
  await page.goto("/fila?entrevistador=sem&status=todos");
  await expect(page.getByRole("row").filter({ hasText: "Bruno Entrevistador" })).toHaveCount(0);
  await page.goto("/fila?prazo=parados");
  await expect(page.getByText(/Nenhum beneficiário encontrado|beneficiário\(s\)/)).toBeVisible();
});

test("anexa o PDF da declaração original e abre por link assinado", async ({ page }) => {
  const { createClient } = await import("@supabase/supabase-js");
  const { config } = await import("dotenv");
  config({ path: ".env.local" });
  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { data: p } = await svc
    .from("proposta")
    .insert({ numero_planium: `PDF-${sufixo()}`, operadora_id: "aaaaaaaa-0000-0000-0000-000000000001", vigencia: "2027-03-01", origem: "manual" })
    .select()
    .single();
  const { data: b } = await svc
    .from("beneficiario")
    .insert({ proposta_id: p!.id, tipo: "titular", nome: "Com PDF", cpf: "52601815906", data_nascimento: "1980-01-01", email: "pdf@exemplo.com", telefone: "11999990000" })
    .select()
    .single();

  const pdf = path.join(mkdtempSync(path.join(tmpdir(), "pdf-")), "declaracao.pdf");
  writeFileSync(pdf, "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

  await entrar(page, "gestao@exemplo.local");
  await page.goto(`/beneficiarios/${b!.id}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("PDF da declaração").setInputFiles(pdf);
  await page.getByRole("button", { name: "Anexar PDF" }).click();
  await expect(page.getByRole("link", { name: "Abrir PDF anexado" })).toBeVisible();
  const resposta = await page.request.get(`/beneficiarios/${b!.id}/declaracao-original`, { maxRedirects: 0 });
  expect(resposta.status()).toBe(307);
  expect(resposta.headers()["location"]).toContain("/storage/v1/object/sign/documentos/");
});
