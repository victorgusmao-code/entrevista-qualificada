"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export async function marcarLidas() {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();
  await supabase.from("notificacao").update({ lida: true }).eq("usuario_id", usuario.id).eq("lida", false);
  revalidatePath("/notificacoes");
}
