"use server";

import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";
import { rotaInicial } from "@/lib/auth/perfis";

export type EstadoVerificacao = { erro?: string };

export async function verificarCodigo(_: EstadoVerificacao, fd: FormData): Promise<EstadoVerificacao> {
  const codigo = String(fd.get("codigo") ?? "").replace(/\D/g, "");
  if (codigo.length !== 6) return { erro: "Informe os 6 dígitos do aplicativo autenticador." };

  const supabase = await criarClienteServidor();
  const { data: fatores } = await supabase.auth.mfa.listFactors();
  const fator = fatores?.totp[0];
  if (!fator) redirect("/login");

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: fator.id, code: codigo });
  if (error) {
    await supabase.rpc("registrar_auditoria", { p_acao: "login_2fa_falhou", p_entidade: "sessao" });
    return { erro: "Código incorreto ou expirado. Confira o horário do celular e tente de novo." };
  }

  await supabase.rpc("registrar_auditoria", { p_acao: "login_2fa", p_entidade: "sessao" });
  const { data: perfil } = await supabase.rpc("perfil_atual");
  if (!perfil) redirect("/login");
  redirect(rotaInicial(perfil));
}
