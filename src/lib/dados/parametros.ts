import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function parametroNumero(supabase: SupabaseClient, chave: string, padrao: number): Promise<number> {
  const { data } = await supabase.from("parametro").select("valor").eq("chave", chave).maybeSingle();
  const n = Number(data?.valor);
  return Number.isFinite(n) && n > 0 ? n : padrao;
}
