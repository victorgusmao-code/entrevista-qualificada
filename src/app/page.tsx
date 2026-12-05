import { redirect } from "next/navigation";
import { obterUsuarioAtual } from "@/lib/auth/sessao";
import { rotaInicial } from "@/lib/auth/perfis";

export default async function Inicio() {
  const usuario = await obterUsuarioAtual();
  redirect(usuario ? rotaInicial(usuario.perfil) : "/login");
}
