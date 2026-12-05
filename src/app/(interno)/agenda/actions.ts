"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { localSaoPauloParaIso } from "@/lib/formatacao/datas";
import { enviarConvite, type ResultadoConvite } from "@/lib/convites";

export type EstadoAcao = { erro?: string; ok?: string };

function revalidar(beneficiarioId?: string) {
  revalidatePath("/agenda");
  revalidatePath("/fila");
  revalidatePath("/notificacoes");
  if (beneficiarioId) revalidatePath(`/beneficiarios/${beneficiarioId}`);
}

function textoConvite(r: ResultadoConvite) {
  const partes = [];
  if (r.enviados.length) partes.push(`Convite enviado por ${r.enviados.join(" e ")}.`);
  if (r.avisos.length) partes.push(r.avisos.join(" "));
  return partes.join(" ");
}

const texto = (fd: FormData, campo: string) => String(fd.get(campo) ?? "").trim();

/** O beneficiário pode vir como id (ficha) ou como "Nome — 000.000.000-00" (busca da agenda). */
async function resolverBeneficiario(supabase: Awaited<ReturnType<typeof criarClienteServidor>>, fd: FormData) {
  const id = texto(fd, "beneficiario_id");
  if (/^[0-9a-f-]{36}$/i.test(id)) return id;
  const busca = texto(fd, "beneficiario_busca");
  const cpf = busca.replace(/\D/g, "").slice(-11);
  if (cpf.length !== 11) return null;
  const { data } = await supabase.from("vw_fila").select("id").eq("cpf", cpf).eq("status_final", false);
  return data?.length === 1 ? (data[0].id as string) : null;
}

export async function agendar(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();
  const beneficiarioId = await resolverBeneficiario(supabase, fd);
  if (!beneficiarioId) return { erro: "Escolha o beneficiário na lista (nome e CPF)." };
  const data = localSaoPauloParaIso(texto(fd, "data_hora"));
  if (!data) return { erro: "Informe data e hora do agendamento." };
  const { data: entrevistaId, error } = await supabase.rpc("agendar_entrevista", {
    p_beneficiario: beneficiarioId,
    p_canal: texto(fd, "canal"),
    p_data: data,
    p_link: texto(fd, "link") || null,
    p_entrevistador: texto(fd, "entrevistador_id") || null,
  });
  if (error) return { erro: error.message };
  const convite = await enviarConvite(supabase, entrevistaId);
  revalidar(beneficiarioId);
  return { ok: `Entrevista agendada. ${textoConvite(convite)}` };
}

export async function remarcar(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();
  const data = localSaoPauloParaIso(texto(fd, "data_hora"));
  if (!data) return { erro: "Informe a nova data e hora." };
  const entrevistaId = texto(fd, "entrevista_id");
  const { error } = await supabase.rpc("remarcar_entrevista", {
    p_entrevista: entrevistaId,
    p_data: data,
    p_link: texto(fd, "link") || null,
  });
  if (error) return { erro: error.message };
  const convite = await enviarConvite(supabase, entrevistaId);
  revalidar(texto(fd, "beneficiario_id") || undefined);
  return { ok: `Entrevista remarcada. ${textoConvite(convite)}` };
}

export async function cancelar(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("cancelar_entrevista", {
    p_entrevista: texto(fd, "entrevista_id"),
    p_motivo: texto(fd, "motivo"),
    p_observacao: texto(fd, "observacao") || null,
  });
  if (error) return { erro: error.message };
  revalidar(texto(fd, "beneficiario_id") || undefined);
  return { ok: 'Agendamento cancelado. O beneficiário está em "Reagendada ou ausente".' };
}

export async function reenviarConvite(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();
  const r = await enviarConvite(supabase, texto(fd, "entrevista_id"));
  return r.enviados.length ? { ok: textoConvite(r) } : { erro: textoConvite(r) || "Convite não enviado." };
}

export async function registrarTentativa(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();
  const beneficiarioId = texto(fd, "beneficiario_id");
  const { data: status, error } = await supabase.rpc("registrar_tentativa", {
    p_beneficiario: beneficiarioId,
    p_canal: texto(fd, "canal"),
    p_resultado: texto(fd, "resultado"),
    p_motivo: texto(fd, "motivo") || null,
  });
  if (error) return { erro: error.message };
  revalidar(beneficiarioId);
  return { ok: status === "sem_contato" ? 'Tentativa registrada. Status: "Sem contato".' : "Tentativa registrada." };
}

export async function dispensar(_: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();
  const beneficiarioId = texto(fd, "beneficiario_id");
  const motivo = texto(fd, "motivo_id");
  if (!motivo) return { erro: "Escolha o motivo da dispensa." };
  const { error } = await supabase.rpc("registrar_dispensa", {
    p_beneficiario: beneficiarioId,
    p_motivo: motivo,
    p_observacao: texto(fd, "observacao") || null,
  });
  if (error) return { erro: error.message };
  revalidar(beneficiarioId);
  return { ok: "Dispensa registrada." };
}
