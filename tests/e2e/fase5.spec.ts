import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { gerarToken, hashCodigo, hashToken } from "../../src/lib/assinatura/segredos";

config({ path: ".env.local" });
const SENHA = "Senha@Dev2026";
const sufixo = () => Math.random().toString(36).slice(2, 7).toUpperCase();
const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const svc = () => createClient(url(), process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).not.toHaveURL(/login/);
}

/** Beneficiário da Ana já entrevistado, com a versão 2 trazendo uma DLP confirmada. */
async function retificado(nome: string) {
  const db = svc();
  const { data: p } = await db.from("proposta").insert({ numero_planium: `F5E-${sufixo()}`, operadora_id: "aaaaaaaa-0000-0000-0000-000000000001", vigencia: "2027-03-01", origem: "manual" }).select().single();
  const { data: b } = await db
    .from("beneficiario")
    .insert({ proposta_id: p!.id, tipo: "titular", nome, cpf: "52601815906", data_nascimento: "1970-05-10", email: "f5@exemplo.com", telefone: "11977776666", entrevistador_id: "11111111-1111-1111-1111-111111111111" })
    .select()
    .single();
  const id = b!.id as string;
  const respostas = { p1: "nao", p2: "nao", p3: "nao", p4: "nao", p5: "nao", p6: "nao", p8: "88", p9: "170" };
  await db.from("declaracao").insert({ beneficiario_id: id, modelo_id: "aaaaaaaa-0000-0000-0000-000000000011", numero_versao: 1, origem: "original", respostas });
  const ana = createClient(url(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  await ana.auth.signInWithPassword({ email: "entrevistador@exemplo.local", password: SENHA });
  const quando = new Date(Date.now() + (40 + Math.floor(Math.random() * 3000)) * 86400000);
  quando.setUTCHours(12 + Math.floor(Math.random() * 8), Math.floor(Math.random() * 4) * 15, 0, 0);
  const { data: e, error } = await ana.rpc("agendar_entrevista", { p_beneficiario: id, p_canal: "ligacao", p_data: quando.toISOString() });
  if (error) throw error;
  await ana.rpc("iniciar_entrevista", { p_entrevista: e });
  const grav = `${id}/g.mp4`;
  await ana.storage.from("gravacoes").upload(grav, new Blob(["x"], { type: "video/mp4" }), { contentType: "video/mp4" });
  await ana.rpc("concluir_entrevista", { p_entrevista: e, p_gravacao: grav, p_detalhamento: "Relatou hipertensão" });
  const r = await ana.rpc("salvar_retificacao", {
    p_beneficiario: id,
    p_respostas: { ...respostas, p1: "sim" },
    p_alteracoes: { p1: { motivo: "Hipertensão", minuto: "02:10" } },
    p_dlps: [{ descricao: "Hipertensão arterial", cid10: "I10", confirmada: true }],
  });
  if (r.error) throw r.error;
  return id;
}

test("envio, assinatura pelo celular com código e dossiê final", async ({ page, browser }) => {
  const nome = `Assinante ${sufixo()}`;
  const id = await retificado(nome);
  await entrar(page, "entrevistador@exemplo.local");
  await page.goto(`/beneficiarios/${id}/entrevista`);
  await page.waitForLoadState("networkidle");

  await expect(page.getByText("Gere o Termo de CPT antes de enviar.")).toBeVisible();
  await page.getByRole("button", { name: "Gerar Termo de CPT" }).click();
  await expect(page.getByLabel("E-mail que recebe o link")).toHaveValue("f5@exemplo.com");
  const previa = await page.request.get(`/beneficiarios/${id}/previa-declaracao`);
  expect((await previa.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // trocar o e-mail pede a observação
  await page.getByLabel("E-mail que recebe o link").fill("novo@exemplo.com");
  await expect(page.getByLabel("Observação da troca de e-mail")).toBeVisible();
  await page.getByLabel("E-mail que recebe o link").fill("f5@exemplo.com");
  await page.getByRole("button", { name: "Enviar para assinatura" }).click();
  await expect(page.getByText(/Link de assinatura enviado para f5@exemplo.com/)).toBeVisible();

  // O token em claro só existe no e-mail (adapter fake): o teste troca por um token conhecido
  const db = svc();
  const { data: envio } = await db.from("assinatura").select("id").eq("beneficiario_id", id).eq("status", "enviada").single();
  const token = gerarToken();
  await db.from("assinatura").update({ token_hash: hashToken(token) }).eq("id", envio!.id);

  const celular = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    permissions: ["geolocation"],
    geolocation: { latitude: -23.5505, longitude: -46.6333, accuracy: 15 },
    locale: "pt-BR",
  });
  const b = await celular.newPage();
  await b.goto(`/assinar/${token}`);
  await expect(b.getByRole("heading", { name: "Assinatura de documentos" })).toBeVisible();
  await expect(b.getByText(/Em retificação|Aguardando assinatura/)).toHaveCount(0);
  // documentos só depois do código
  expect((await b.request.get(`/assinar/${token}/documento/0`)).status()).toBe(404);

  await b.getByRole("button", { name: "Enviar código para o meu celular" }).click();
  await expect(b.getByText("Enviamos um código de 6 dígitos para o celular (11) *****-6666.")).toBeVisible();
  await db.from("assinatura").update({ codigo_hash: hashCodigo(envio!.id, "246810") }).eq("id", envio!.id);
  await b.getByLabel("Código recebido").fill("135790");
  await b.getByRole("button", { name: "Confirmar código" }).click();
  await expect(b.getByText("Código incorreto. Confira e tente de novo.")).toBeVisible();
  await b.getByLabel("Código recebido").fill("246810");
  await b.getByRole("button", { name: "Confirmar código" }).click();

  await expect(b.getByRole("heading", { name: "2. Leia a declaração de saúde" })).toBeVisible();
  await expect(b.getByText("Hipertensão arterial (CID-10 I10)").first()).toBeVisible();
  await expect(b.getByRole("heading", { name: "3. Leia o Termo de Cobertura Parcial Temporária" })).toBeVisible();
  await expect(b.getByText(/Original|Comparativo/)).toHaveCount(0);
  const doc = await b.request.get(`/assinar/${token}/documento/1`);
  expect((await doc.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await b.getByLabel(/Li a declaração de saúde e o Termo de CPT/).check();
  await b.getByRole("button", { name: "Assinar documentos" }).click();
  await expect(b.getByRole("heading", { name: "Assinatura registrada" })).toBeVisible({ timeout: 15000 });

  const { data: a } = await db.from("assinatura").select("status, ip, geolocalizacao, dispositivo, hash, pdf_assinado_path").eq("id", envio!.id).single();
  expect(a!.status).toBe("assinada");
  expect(a!.geolocalizacao).toMatchObject({ latitude: -23.5505, longitude: -46.6333 });
  expect(a!.hash).toMatch(/^[0-9a-f]{64}$/);
  expect(a!.dispositivo).toBeTruthy();

  // Link usado não abre de novo
  await b.goto(`/assinar/${token}`);
  await expect(b.getByRole("heading", { name: "Link indisponível" })).toBeVisible();
  await celular.close();

  // Entrevistador: alerta, PDF assinado e dossiê
  await page.goto("/notificacoes");
  await expect(page.getByRole("link", { name: nome })).toBeVisible();
  await page.goto(`/beneficiarios/${id}/entrevista`);
  await expect(page.getByText(/Assinado em/)).toBeVisible();
  await expect(page.getByText("Concluída com CPT").filter({ visible: true })).toBeVisible();
  const assinado = await page.request.get(`/beneficiarios/${id}/assinado`);
  expect((await assinado.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const dossie = await page.request.get(`/beneficiarios/${id}/dossie`);
  expect(dossie.headers()["content-type"]).toBe("application/pdf");
  expect((await dossie.body()).length).toBeGreaterThan((await assinado.body()).length);
});

test("link inválido mostra só mensagem genérica", async ({ page }) => {
  await page.goto(`/assinar/${gerarToken()}`);
  await expect(page.getByRole("heading", { name: "Link indisponível" })).toBeVisible();
  await page.goto("/assinar/abc");
  await expect(page.getByRole("heading", { name: "Link indisponível" })).toBeVisible();
});
