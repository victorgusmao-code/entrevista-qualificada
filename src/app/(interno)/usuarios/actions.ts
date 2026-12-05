"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth/sessao";
import type { Perfil } from "@/lib/auth/perfis";
import { gerarSenhaTemporaria } from "@/lib/auth/senha-temporaria";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoUsuario = { erro?: string; ok?: string; senha?: string };

const PERFIS: Perfil[] = ["entrevistador", "comercial", "gestao", "admin"];
const texto = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function permitido(quem: Perfil, alvo: Perfil) {
  return quem === "admin" || alvo !== "admin";
}

export async function criarUsuario(_: EstadoUsuario, fd: FormData): Promise<EstadoUsuario> {
  const usuario = await exigirPerfil("gestao", "admin");
  const nome = texto(fd, "nome");
  const email = texto(fd, "email").toLowerCase();
  const perfil = texto(fd, "perfil") as Perfil;
  const equipe = texto(fd, "equipe") || null;
  if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { erro: "Informe nome e e-mail válidos." };
  if (!PERFIS.includes(perfil)) return { erro: "Escolha o perfil." };
  if (!permitido(usuario.perfil, perfil)) return { erro: "A Gestão não pode criar usuários Administradores." };
  if (perfil === "entrevistador" && !equipe) return { erro: "Informe a equipe do entrevistador." };

  const supabase = await criarClienteServidor();
  const { data: existente } = await supabase.from("usuario").select("id").eq("email", email).maybeSingle();
  if (existente) return { erro: "Já existe um usuário com esse e-mail." };

  // O Auth só é alterado pelo servidor; o cadastro em "usuario" passa pelo RLS e pelas regras do banco
  const admin = criarClienteAdmin();
  const senha = gerarSenhaTemporaria();
  const { data: criado, error: erroAuth } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome } });
  if (erroAuth || !criado.user) return { erro: erroAuth?.message.includes("already") ? "Já existe um usuário com esse e-mail." : "Não foi possível criar o acesso." };
  const { error } = await supabase.from("usuario").insert({ id: criado.user.id, nome, email, perfil, equipe });
  if (error) {
    await admin.auth.admin.deleteUser(criado.user.id);
    return { erro: error.message };
  }
  revalidatePath("/usuarios");
  return { ok: `Usuário ${nome} criado. Passe a senha temporária por um canal seguro; a pessoa deve trocá-la em "Esqueci minha senha".`, senha };
}

export async function editarUsuario(_: EstadoUsuario, fd: FormData): Promise<EstadoUsuario> {
  const usuario = await exigirPerfil("gestao", "admin");
  const id = texto(fd, "id");
  const nome = texto(fd, "nome");
  const perfil = texto(fd, "perfil") as Perfil;
  const equipe = texto(fd, "equipe") || null;
  if (!nome || !PERFIS.includes(perfil)) return { erro: "Nome e perfil são obrigatórios." };
  if (!permitido(usuario.perfil, perfil)) return { erro: "A Gestão não pode criar nem alterar usuários Administradores." };
  if (perfil === "entrevistador" && !equipe) return { erro: "Informe a equipe do entrevistador." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.from("usuario").update({ nome, perfil, equipe }).eq("id", id).select("id");
  if (error) return { erro: error.message };
  if (!data?.length) return { erro: "Usuário não encontrado." };
  revalidatePath("/usuarios");
  return { ok: "Usuário atualizado." };
}

export async function alternarAtivo(_: EstadoUsuario, fd: FormData): Promise<EstadoUsuario> {
  await exigirPerfil("gestao", "admin");
  const id = texto(fd, "id");
  const ativo = fd.get("ativo") === "true";
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.from("usuario").update({ ativo }).eq("id", id).select("id");
  if (error) return { erro: error.message };
  if (!data?.length) return { erro: "Usuário não encontrado." };
  // Bloqueia também o login no Auth (e derruba as sessões ao expirar o token)
  await criarClienteAdmin().auth.admin.updateUserById(id, { ban_duration: ativo ? "none" : "876000h" });
  revalidatePath("/usuarios");
  return { ok: ativo ? "Usuário reativado." : "Usuário desativado. Ele não consegue mais entrar." };
}
