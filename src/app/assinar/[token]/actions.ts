"use server";

import { headers } from "next/headers";
import { adapters } from "@/lib/adapters";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { abrirEnvio } from "@/lib/assinatura/publico";
import { gerarCodigo, hashCodigo, mascararTelefone } from "@/lib/assinatura/segredos";
import { gerarPdfAssinado } from "@/lib/assinatura/pdf-assinado";
import { formatarCpf } from "@/lib/regras/cpf";

export type EstadoPublico = { erro?: string; ok?: string; etapa?: "codigo_enviado" | "confirmado" | "assinado" | "indisponivel" };

const INDISPONIVEL: EstadoPublico = { erro: "Este link não está disponível. Se precisar, fale com a equipe que enviou os documentos.", etapa: "indisponivel" };

export async function enviarCodigo(_: EstadoPublico, formData: FormData): Promise<EstadoPublico> {
  const envio = await abrirEnvio(String(formData.get("token") ?? ""));
  if (!envio) return INDISPONIVEL;
  const codigo = gerarCodigo();
  const { data: telefone, error } = await criarClienteAdmin().rpc("assinatura_gerar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, codigo) });
  if (error) return { erro: error.message === "Link indisponível" ? INDISPONIVEL.erro : error.message, etapa: "codigo_enviado" };
  await adapters.sms.enviarCodigo(String(telefone), codigo);
  return { ok: `Enviamos um código de 6 dígitos para o celular ${mascararTelefone(String(telefone))}.`, etapa: "codigo_enviado" };
}

export async function confirmarCodigo(_: EstadoPublico, formData: FormData): Promise<EstadoPublico> {
  const envio = await abrirEnvio(String(formData.get("token") ?? ""));
  if (!envio) return INDISPONIVEL;
  const codigo = String(formData.get("codigo") ?? "").replace(/\D/g, "");
  if (codigo.length !== 6) return { erro: "Digite os 6 dígitos do código.", etapa: "codigo_enviado" };
  const { data } = await criarClienteAdmin().rpc("assinatura_confirmar_codigo", { p_id: envio.id, p_codigo_hash: hashCodigo(envio.id, codigo) });
  if (data === "ok") return { etapa: "confirmado" };
  if (data === "incorreto") return { erro: "Código incorreto. Confira e tente de novo.", etapa: "codigo_enviado" };
  if (data === "expirado") return { erro: "O código venceu ou foi digitado errado muitas vezes. Peça um novo código.", etapa: "codigo_enviado" };
  return INDISPONIVEL;
}

export async function assinar(_: EstadoPublico, formData: FormData): Promise<EstadoPublico> {
  const envio = await abrirEnvio(String(formData.get("token") ?? ""));
  if (!envio || !envio.codigo_confirmado) return INDISPONIVEL;
  if (formData.get("aceite") !== "on") return { erro: "Marque que leu e concorda com os documentos.", etapa: "confirmado" };

  let geo: { latitude: number; longitude: number; precisao: number } | null = null;
  try {
    const g = JSON.parse(String(formData.get("geolocalizacao") || "null"));
    if (g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude) && Math.abs(g.latitude) <= 90 && Math.abs(g.longitude) <= 180) {
      geo = { latitude: Number(g.latitude), longitude: Number(g.longitude), precisao: Number(g.precisao) || 0 };
    }
  } catch {
    geo = null;
  }

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  const dispositivo = (h.get("user-agent") ?? "").slice(0, 500);
  const admin = criarClienteAdmin();
  const { data: dados } = await admin
    .from("assinatura")
    .select("email_usado, telefone_codigo, codigo_confirmado_em, beneficiario:beneficiario_id(nome, cpf)")
    .eq("id", envio.id)
    .single<{ email_usado: string; telefone_codigo: string; codigo_confirmado_em: string; beneficiario: { nome: string; cpf: string } }>();
  if (!dados) return INDISPONIVEL;

  const documentos = [];
  for (const d of envio.documentos) {
    const { data: arquivo, error } = await admin.storage.from("documentos").download(d.caminho);
    if (error || !arquivo) return { erro: "Não foi possível preparar os documentos. Tente de novo em instantes.", etapa: "confirmado" };
    documentos.push({ nome: d.nome, bytes: new Uint8Array(await arquivo.arrayBuffer()) });
  }

  const dataHora = new Date();
  const assinado = await gerarPdfAssinado(documentos, {
    assinaturaId: envio.id,
    nome: dados.beneficiario.nome,
    cpf: formatarCpf(dados.beneficiario.cpf),
    email: dados.email_usado,
    dataHora,
    ip,
    dispositivo,
    geolocalizacao: geo,
    telefoneCodigo: mascararTelefone(dados.telefone_codigo ?? ""),
    codigoConfirmadoEm: new Date(dados.codigo_confirmado_em),
  });
  const caminho = `${envio.beneficiario_id}/assinado-${envio.id}.pdf`;
  const { error: erroUpload } = await admin.storage.from("documentos").upload(caminho, assinado.bytes, { contentType: "application/pdf", upsert: false });
  if (erroUpload) return { erro: "Não foi possível registrar a assinatura. Tente de novo em instantes.", etapa: "confirmado" };

  const { error } = await admin.rpc("assinatura_concluir", {
    p_id: envio.id,
    p_data_hora: dataHora.toISOString(),
    p_ip: ip,
    p_dispositivo: dispositivo,
    p_geolocalizacao: geo,
    p_documentos_hash: assinado.hashes,
    p_pdf_assinado: caminho,
    p_hash: assinado.hash,
  });
  if (error) return INDISPONIVEL;
  return { ok: "Assinatura registrada. Obrigado! Você já pode fechar esta página.", etapa: "assinado" };
}
