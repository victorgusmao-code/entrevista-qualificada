"use server";

import { revalidatePath } from "next/cache";
import { criarClienteServidor } from "@/lib/supabase/server";
import { exigirPerfil } from "@/lib/auth/sessao";

export type EstadoAtivacao = { erro?: string; fatorId?: string; qr?: string; segredo?: string; concluido?: boolean };

export async function iniciarAtivacao(): Promise<EstadoAtivacao> {
  await exigirPerfil();
  const supabase = await criarClienteServidor();
  const { data: fatores } = await supabase.auth.mfa.listFactors();
  if (fatores?.totp.length) return { erro: "A verificação em duas etapas já está ativa." };
  // Tentativas anteriores não concluídas
  for (const f of fatores?.all ?? []) {
    if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Aplicativo autenticador",
    issuer: "Entrevista Qualificada",
  });
  if (error || !data) return { erro: "Não foi possível iniciar a ativação. Tente de novo." };
  return { fatorId: data.id, qr: data.totp.qr_code, segredo: data.totp.secret };
}

export async function confirmarAtivacao(_: EstadoAtivacao, fd: FormData): Promise<EstadoAtivacao> {
  await exigirPerfil();
  const codigo = String(fd.get("codigo") ?? "").replace(/\D/g, "");
  const fatorId = String(fd.get("fatorId") ?? "");
  if (!fatorId) return { erro: "Comece a ativação de novo." };
  if (codigo.length !== 6) return { erro: "Informe os 6 dígitos do aplicativo." };
  const supabase = await criarClienteServidor();
  // Só aceita fator do próprio usuário (a API do Auth já garante; conferimos para dar mensagem clara)
  const { data: fatores } = await supabase.auth.mfa.listFactors();
  if (!fatores?.all.some((f) => f.id === fatorId)) return { erro: "Comece a ativação de novo." };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: fatorId, code: codigo });
  if (error) return { erro: "Código incorreto. Confira o horário do celular e tente de novo." };
  await supabase.rpc("registrar_auditoria", { p_acao: "2fa_ativado", p_entidade: "usuario" });
  revalidatePath("/conta/seguranca");
  return { concluido: true };
}

export async function desativar(_: { erro?: string }, fd: FormData): Promise<{ erro?: string }> {
  await exigirPerfil();
  const codigo = String(fd.get("codigo") ?? "").replace(/\D/g, "");
  if (codigo.length !== 6) return { erro: "Para desativar, informe o código atual do aplicativo." };
  const supabase = await criarClienteServidor();
  const { data: fatores } = await supabase.auth.mfa.listFactors();
  const fator = fatores?.totp[0];
  if (!fator) return { erro: "A verificação em duas etapas não está ativa." };
  const v = await supabase.auth.mfa.challengeAndVerify({ factorId: fator.id, code: codigo });
  if (v.error) return { erro: "Código incorreto." };
  const { error } = await supabase.auth.mfa.unenroll({ factorId: fator.id });
  if (error) return { erro: "Não foi possível desativar. Tente de novo." };
  await supabase.rpc("registrar_auditoria", { p_acao: "2fa_desativado", p_entidade: "usuario" });
  revalidatePath("/conta/seguranca");
  return {};
}
