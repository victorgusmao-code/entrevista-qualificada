"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { VARIAVEIS_TERMO } from "@/lib/termo/montar";

export type EstadoAcao = { erro?: string; ok?: string };

const texto = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const unico = (msg: string) => (msg.includes("duplicate key") || msg.includes("unique") ? "Já existe um registro com esse nome." : msg);

async function gestao() {
  await exigirPerfil("gestao");
  return criarClienteServidor();
}

// Operadoras ------------------------------------------------------------
export async function criarOperadora(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const nome = texto(fd, "nome");
  if (!nome) return { erro: "Informe o nome da operadora." };
  const { error } = await supabase.from("operadora").insert({ nome });
  if (error) return { erro: unico(error.message) };
  revalidatePath("/configuracoes/operadoras");
  return { ok: `Operadora "${nome}" cadastrada. Publique os modelos e o roteiro dela.` };
}

export async function alternarOperadora(fd: FormData) {
  const supabase = await gestao();
  await supabase.from("operadora").update({ ativa: fd.get("ativa") === "true" }).eq("id", texto(fd, "id"));
  revalidatePath("/configuracoes/operadoras");
}

export async function publicarDeclaracao(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  let perguntas: unknown;
  try {
    perguntas = JSON.parse(texto(fd, "perguntas"));
  } catch {
    return { erro: "Perguntas inválidas." };
  }
  const { data, error } = await supabase.rpc("publicar_versao", { p_tipo: "declaracao", p_operadora: texto(fd, "operadora_id"), p_conteudo: perguntas });
  if (error) return { erro: error.message };
  revalidatePath(`/configuracoes/operadoras/${texto(fd, "operadora_id")}`);
  return { ok: `Modelo de declaração publicado (versão ${data}). Declarações já registradas continuam na versão delas.` };
}

export async function publicarTermo(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const conteudo = String(fd.get("texto") ?? "").replace(/\r\n/g, "\n").trim();
  const desconhecidas = [...conteudo.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]).filter((v) => !(VARIAVEIS_TERMO as readonly string[]).includes(v));
  if (desconhecidas.length) return { erro: `Variável desconhecida: {{${desconhecidas[0]}}}. Use ${VARIAVEIS_TERMO.map((v) => `{{${v}}}`).join(", ")}.` };
  const { data, error } = await supabase.rpc("publicar_versao", { p_tipo: "termo", p_operadora: texto(fd, "operadora_id"), p_conteudo: conteudo });
  if (error) return { erro: error.message };
  revalidatePath(`/configuracoes/operadoras/${texto(fd, "operadora_id")}`);
  return { ok: `Modelo de termo publicado (versão ${data}). Termos já gerados não mudam.` };
}

export async function publicarRoteiro(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const itens = String(fd.get("itens") ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const { data, error } = await supabase.rpc("publicar_versao", { p_tipo: "roteiro", p_operadora: texto(fd, "operadora_id"), p_conteudo: itens });
  if (error) return { erro: error.message };
  revalidatePath(`/configuracoes/operadoras/${texto(fd, "operadora_id")}`);
  return { ok: `Roteiro publicado (versão ${data}).` };
}

// Status e transições -------------------------------------------------------
export async function salvarStatus(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const nome = texto(fd, "nome");
  const ordem = Number(fd.get("ordem"));
  if (!nome || !Number.isInteger(ordem)) return { erro: "Nome e ordem são obrigatórios." };
  const { error } = await supabase
    .from("status")
    .update({ nome, ordem, visivel_comercial: fd.get("visivel_comercial") === "on" })
    .eq("id", texto(fd, "id"));
  if (error) return { erro: unico(error.message) };
  revalidatePath("/configuracoes/status");
  return { ok: "Status salvo." };
}

export async function criarStatus(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const nome = texto(fd, "nome");
  const codigo = texto(fd, "codigo").toLowerCase();
  const ordem = Number(fd.get("ordem"));
  if (!nome || !/^[a-z_]+$/.test(codigo) || !Number.isInteger(ordem)) return { erro: "Informe nome, código (letras minúsculas e _) e ordem." };
  const { error } = await supabase.from("status").insert({ nome, codigo, ordem, visivel_comercial: fd.get("visivel_comercial") === "on" });
  if (error) return { erro: unico(error.message) };
  revalidatePath("/configuracoes/status");
  return { ok: `Status "${nome}" criado. Defina as transições dele abaixo.` };
}

export async function salvarTransicoes(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const marcadas = new Set(fd.getAll("t").map(String));
  const { data: atuais } = await supabase.from("transicao_status").select("status_origem_id, status_destino_id");
  const chave = (o: string, d: string) => `${o}>${d}`;
  const existentes = new Set((atuais ?? []).map((t) => chave(t.status_origem_id, t.status_destino_id)));
  const novas = [...marcadas].filter((k) => !existentes.has(k)).map((k) => {
    const [o, d] = k.split(">");
    return { status_origem_id: o, status_destino_id: d };
  });
  const remover = [...existentes].filter((k) => !marcadas.has(k));
  if (novas.length) {
    const { error } = await supabase.from("transicao_status").insert(novas);
    if (error) return { erro: error.message };
  }
  for (const k of remover) {
    const [o, d] = k.split(">");
    const { error } = await supabase.from("transicao_status").delete().eq("status_origem_id", o).eq("status_destino_id", d);
    if (error) return { erro: error.message };
  }
  await supabase.rpc("registrar_auditoria", { p_acao: "alterar", p_entidade: "transicao_status", p_detalhes: { incluidas: novas.length, removidas: remover.length } });
  revalidatePath("/configuracoes/status");
  return { ok: `Transições salvas: ${novas.length} incluída(s), ${remover.length} removida(s).` };
}

// Motivos de dispensa ----------------------------------------------------------
export async function criarMotivo(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const nome = texto(fd, "nome");
  if (!nome) return { erro: "Informe o motivo." };
  const { error } = await supabase.from("motivo_dispensa").insert({ nome });
  if (error) return { erro: unico(error.message) };
  revalidatePath("/configuracoes/motivos");
  return { ok: "Motivo incluído." };
}

export async function alternarMotivo(fd: FormData) {
  const supabase = await gestao();
  await supabase.from("motivo_dispensa").update({ ativo: fd.get("ativo") === "true" }).eq("id", texto(fd, "id"));
  revalidatePath("/configuracoes/motivos");
}

// Triagem ---------------------------------------------------------------------
export async function criarRegra(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const tipo = texto(fd, "tipo");
  const descricao = texto(fd, "descricao");
  const valor = texto(fd, "valor");
  if (!descricao) return { erro: "Descreva a regra." };
  let condicao: Record<string, unknown>;
  if (tipo === "idade_minima" || tipo === "imc_minimo") {
    const n = Number(valor.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) return { erro: "Informe um número positivo." };
    condicao = { tipo, valor: n };
    if (tipo === "imc_minimo") {
      const peso = texto(fd, "peso");
      const altura = texto(fd, "altura");
      if (!peso || !altura) return { erro: "Informe os códigos das perguntas de peso e altura." };
      condicao = { ...condicao, peso, altura };
    }
  } else if (tipo === "alguma_resposta") {
    if (!valor) return { erro: "Informe a resposta (ex.: sim)." };
    condicao = { tipo, valor: valor.toLowerCase() };
  } else {
    return { erro: "Escolha o tipo da regra." };
  }
  const { error } = await supabase.from("regra_triagem").insert({ descricao, condicao, operadora_id: texto(fd, "operadora_id") || null });
  if (error) return { erro: error.message };
  const { data: total } = await supabase.rpc("reavaliar_triagem_todos");
  revalidatePath("/configuracoes/triagem");
  return { ok: `Regra incluída. Triagem recalculada para ${total ?? 0} beneficiário(s) em aberto.` };
}

export async function alternarRegra(fd: FormData) {
  const supabase = await gestao();
  await supabase.from("regra_triagem").update({ ativa: fd.get("ativa") === "true" }).eq("id", texto(fd, "id"));
  await supabase.rpc("reavaliar_triagem_todos");
  revalidatePath("/configuracoes/triagem");
}

// Parâmetros -----------------------------------------------------------------
export async function salvarParametro(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const supabase = await gestao();
  const { error } = await supabase.rpc("salvar_parametro", { p_chave: texto(fd, "chave"), p_valor: texto(fd, "valor") });
  if (error) return { erro: error.message };
  revalidatePath("/configuracoes/parametros");
  return { ok: "Parâmetro salvo." };
}
