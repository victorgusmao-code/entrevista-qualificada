"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export async function assumir(formData: FormData) {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id") ?? "");
  const supabase = await criarClienteServidor();
  // só assume quem está sem entrevistador (o banco também garante)
  await supabase.from("beneficiario").update({ entrevistador_id: usuario.id }).eq("id", id).is("entrevistador_id", null);
  revalidatePath("/fila");
  revalidatePath(`/beneficiarios/${id}`);
}
