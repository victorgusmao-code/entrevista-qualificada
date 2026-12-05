import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Operadora, PropostaExistente } from "@/lib/importacao/validar";

/** Operadoras ativas e propostas já existentes (para não duplicar). Respeita o RLS do usuário. */
export async function carregarContextoImportacao(supabase: SupabaseClient, numeros: string[]) {
  const { data: operadoras, error: e1 } = await supabase.from("operadora").select("id, nome").eq("ativa", true);
  if (e1) throw new Error("Não foi possível carregar as operadoras.");

  const propostasExistentes: Record<string, PropostaExistente> = {};
  const unicos = [...new Set(numeros.filter(Boolean))];
  for (let i = 0; i < unicos.length; i += 200) {
    const { data, error } = await supabase
      .from("proposta")
      .select("numero_planium, operadora_id, beneficiario(cpf, tipo)")
      .in("numero_planium", unicos.slice(i, i + 200));
    if (error) throw new Error("Não foi possível consultar as propostas existentes.");
    for (const p of data ?? []) {
      const benefs = (p.beneficiario ?? []) as { cpf: string; tipo: string }[];
      propostasExistentes[p.numero_planium] = {
        operadora_id: p.operadora_id,
        tem_titular: benefs.some((b) => b.tipo === "titular"),
        cpfs: benefs.map((b) => b.cpf),
      };
    }
  }
  return { operadoras: (operadoras ?? []) as Operadora[], propostasExistentes };
}
