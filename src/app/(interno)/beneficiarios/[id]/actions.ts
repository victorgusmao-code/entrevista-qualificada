"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoAcao = { erro?: string; ok?: string };

const caminhoFicha = (id: string) => `/beneficiarios/${id}`;

export async function mudarStatus(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const destino = String(formData.get("destino") ?? "");
  const justificativa = String(formData.get("justificativa") ?? "").trim() || null;
  if (!destino) return { erro: "Escolha o novo status." };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("mudar_status", { p_beneficiario: id, p_destino: destino, p_justificativa: justificativa });
  if (error) return { erro: error.message };
  revalidatePath(caminhoFicha(id));
  revalidatePath("/fila");
  return { ok: "Status atualizado." };
}

export async function atribuirEntrevistador(formData: FormData) {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const supabase = await criarClienteServidor();
  if (usuario.perfil === "gestao") {
    const novo = String(formData.get("entrevistador_id") ?? "") || null;
    await supabase.from("beneficiario").update({ entrevistador_id: novo }).eq("id", id);
  } else {
    await supabase.from("beneficiario").update({ entrevistador_id: usuario.id }).eq("id", id).is("entrevistador_id", null);
  }
  revalidatePath(caminhoFicha(id));
  revalidatePath("/fila");
}

async function modeloDaOperadora(supabase: Awaited<ReturnType<typeof criarClienteServidor>>, beneficiarioId: string) {
  const { data: b } = await supabase.from("beneficiario").select("proposta:proposta_id(operadora_id)").eq("id", beneficiarioId).single();
  const operadoraId = (b?.proposta as unknown as { operadora_id: string } | null)?.operadora_id;
  const { data: modelo } = await supabase
    .from("modelo_declaracao")
    .select("id, perguntas")
    .eq("operadora_id", operadoraId!)
    .eq("ativo", true)
    .order("versao", { ascending: false })
    .limit(1)
    .maybeSingle();
  return modelo as { id: string; perguntas: { id: string; texto: string; tipo: string }[] } | null;
}

export async function digitarDeclaracaoOriginal(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const supabase = await criarClienteServidor();
  const modelo = await modeloDaOperadora(supabase, id);
  if (!modelo) return { erro: "A operadora não tem modelo de declaração ativo." };
  const respostas: Record<string, string> = {};
  for (const p of modelo.perguntas) {
    const v = String(formData.get(`resp_${p.id}`) ?? "").trim();
    if (p.tipo === "sim_nao" && !v) return { erro: `Responda: ${p.texto}` };
    if (v) respostas[p.id] = v;
  }
  const { error } = await supabase.from("declaracao").insert({
    beneficiario_id: id,
    modelo_id: modelo.id,
    numero_versao: 1,
    origem: "original",
    respostas,
    criado_por: usuario.id,
  });
  if (error) return { erro: error.message.includes("fora de sequência") ? "A declaração original já foi registrada." : error.message };
  revalidatePath(caminhoFicha(id));
  return { ok: "Declaração original registrada. Ela não pode mais ser alterada." };
}

const LIMITE_PDF = 10 * 1024 * 1024;

export async function anexarDeclaracaoOriginal(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { erro: "Selecione o PDF da declaração." };
  if (arquivo.size > LIMITE_PDF) return { erro: "O PDF passa de 10 MB." };
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return { erro: "O arquivo não é um PDF." };

  const supabase = await criarClienteServidor();
  const modelo = await modeloDaOperadora(supabase, id);
  if (!modelo) return { erro: "A operadora não tem modelo de declaração ativo." };

  const caminho = `${id}/declaracao-original-${crypto.randomUUID()}.pdf`;
  const { error: erroUpload } = await supabase.storage
    .from("documentos")
    .upload(caminho, bytes, { contentType: "application/pdf", upsert: false });
  if (erroUpload) return { erro: "Não foi possível enviar o arquivo." };

  const { error } = await supabase.from("declaracao").insert({
    beneficiario_id: id,
    modelo_id: modelo.id,
    numero_versao: 1,
    origem: "original",
    respostas: {},
    anexo_path: caminho,
    criado_por: usuario.id,
  });
  if (error) return { erro: error.message.includes("fora de sequência") ? "A declaração original já foi registrada." : error.message };
  await supabase.rpc("registrar_auditoria", { p_acao: "upload", p_entidade: "declaracao", p_registro_id: id, p_detalhes: { caminho } });
  revalidatePath(caminhoFicha(id));
  return { ok: "PDF da declaração original anexado." };
}
