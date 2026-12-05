import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";
import type { Perfil } from "./perfis";

export type UsuarioAtual = { id: string; nome: string; email: string; perfil: Perfil; equipe: string | null };

/** Usuário logado e ativo, ou null. Cacheado por requisição. */
export const obterUsuarioAtual = cache(async (): Promise<UsuarioAtual | null> => {
  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("usuario")
    .select("id, nome, email, perfil, equipe, ativo")
    .eq("id", user.id)
    .maybeSingle();
  if (!data || !data.ativo) return null;
  return { id: data.id, nome: data.nome, email: data.email, perfil: data.perfil, equipe: data.equipe };
});

/** Garante login e perfil permitido; senão redireciona. */
export async function exigirPerfil(...perfis: Perfil[]): Promise<UsuarioAtual> {
  const usuario = await obterUsuarioAtual();
  if (!usuario) redirect("/login");
  if (perfis.length && !perfis.includes(usuario.perfil)) redirect("/sem-acesso");
  return usuario;
}
