"use server";

import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { loginBloqueado } from "@/lib/auth/bloqueio";
import { rotaInicial, type Perfil } from "@/lib/auth/perfis";
import { COOKIE_INATIVIDADE_MIN, COOKIE_ULTIMA_ATIVIDADE, INATIVIDADE_PADRAO_MIN } from "@/lib/auth/constantes";
import { formatarDataHora } from "@/lib/formatacao/datas";

export type EstadoLogin = { erro?: string };

async function parametroNumero(admin: ReturnType<typeof criarClienteAdmin>, chave: string, padrao: number) {
  const { data } = await admin.from("parametro").select("valor").eq("chave", chave).maybeSingle();
  const n = Number(data?.valor);
  return Number.isFinite(n) && n > 0 ? n : padrao;
}

export async function entrar(_: EstadoLogin, formData: FormData): Promise<EstadoLogin> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const senha = String(formData.get("senha") ?? "");
  if (!email || !senha) return { erro: "Informe e-mail e senha." };

  const admin = criarClienteAdmin();
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || null;

  const limite = await parametroNumero(admin, "tentativas_login_bloqueio", 5);
  const minutosBloqueio = await parametroNumero(admin, "minutos_bloqueio_login", 15);
  const { data: recentes } = await admin
    .from("tentativa_login")
    .select("sucesso, data_hora")
    .eq("email", email)
    .order("data_hora", { ascending: false })
    .limit(limite);

  const bloqueio = loginBloqueado(recentes ?? [], limite, minutosBloqueio);
  if (bloqueio.bloqueado) {
    return {
      erro: `Acesso bloqueado por excesso de tentativas. Tente novamente após ${formatarDataHora(bloqueio.liberaEm!)}.`,
    };
  }

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha });

  // Usuário desativado no sistema não entra, mesmo com senha correta
  let perfil: Perfil | null = null;
  if (!error && data.user) {
    const { data: usuario } = await admin.from("usuario").select("perfil, ativo").eq("id", data.user.id).maybeSingle();
    if (usuario?.ativo) perfil = usuario.perfil;
    else await supabase.auth.signOut();
  }

  const sucesso = perfil !== null;
  await admin.from("tentativa_login").insert({ email, sucesso, ip });
  await admin.from("log_auditoria").insert({
    usuario_id: sucesso ? data.user!.id : null,
    acao: sucesso ? "login" : "login_falhou",
    entidade: "sessao",
    registro_id: null,
    ip,
    detalhes: { email },
  });

  if (!sucesso) return { erro: "E-mail ou senha inválidos." };

  const inatividade = await parametroNumero(admin, "minutos_inatividade_sessao", INATIVIDADE_PADRAO_MIN);
  const jar = await cookies();
  const opcoes = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/" };
  jar.set(COOKIE_INATIVIDADE_MIN, String(inatividade), opcoes);
  jar.set(COOKIE_ULTIMA_ATIVIDADE, String(Date.now()), opcoes);

  // Quem ativou a verificação em duas etapas ainda precisa informar o código
  const { data: nivel } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (nivel?.nextLevel === "aal2" && nivel.currentLevel !== "aal2") redirect("/login/verificacao");

  redirect(rotaInicial(perfil!));
}

export async function sair() {
  const supabase = await criarClienteServidor();
  await supabase.rpc("registrar_auditoria", { p_acao: "logout", p_entidade: "sessao" });
  await supabase.auth.signOut({ scope: "local" });
  const jar = await cookies();
  jar.delete(COOKIE_ULTIMA_ATIVIDADE);
  redirect("/login");
}
