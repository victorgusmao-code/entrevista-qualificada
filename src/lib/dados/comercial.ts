import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
export { paraCsv } from "@/lib/formatacao/csv";

export type FiltrosComercial = Partial<Record<"busca" | "operadora" | "status" | "vigencia" | "vendedor" | "pagina" | "parados", string>>;

export type LinhaComercial = {
  beneficiario_id: string;
  numero_planium: string;
  operadora: string;
  vigencia: string;
  vendedor: string | null;
  corretora: string | null;
  tipo: string;
  nome: string;
  cpf_mascarado: string;
  status_codigo: string;
  status: string;
  status_final: boolean;
  conclusao_com_cpt: boolean | null;
  status_desde: string;
  dias_no_status: number;
  data_agendamento: string | null;
  motivo_pendencia: string | null;
  entrevistador: string | null;
};

export function lerFiltrosComercial(sp: Record<string, string | string[] | undefined>): FiltrosComercial {
  const f: FiltrosComercial = {};
  for (const k of ["busca", "operadora", "status", "vigencia", "vendedor", "pagina", "parados"] as const) {
    const v = sp[k];
    const valor = Array.isArray(v) ? v[0] : v;
    if (valor) f[k] = valor;
  }
  return f;
}

const limpar = (t: string) => t.replace(/[%,()*\\]/g, " ").trim();

/** Consulta só a view do comercial: nenhum dado de saúde passa por aqui (RN14). */
export function consultaComercial(supabase: SupabaseClient, f: FiltrosComercial, diasParado: number, contar = true) {
  let q = supabase.from("vw_andamento_comercial").select(
    "beneficiario_id, numero_planium, operadora, vigencia, vendedor, corretora, tipo, nome, cpf_mascarado, status_codigo, status, status_final, conclusao_com_cpt, status_desde, dias_no_status, data_agendamento, motivo_pendencia, entrevistador",
    contar ? { count: "exact" } : undefined,
  );
  if (f.operadora) q = q.eq("operadora", f.operadora);
  if (f.vigencia) q = q.eq("vigencia", f.vigencia);
  const st = f.status ?? "todos";
  if (st === "abertos") q = q.eq("status_final", false);
  else if (st === "concluidos") q = q.eq("status_final", true);
  else if (st !== "todos") q = q.eq("status_codigo", st);
  if (f.parados === "1") q = q.eq("status_final", false).gt("dias_no_status", diasParado);
  if (f.vendedor?.trim()) q = q.ilike("vendedor", `%${limpar(f.vendedor)}%`);
  const busca = f.busca ? limpar(f.busca) : "";
  if (busca) q = q.or(`nome.ilike.%${busca}%,numero_planium.ilike.%${busca}%`);
  return q.order("numero_planium").order("tipo", { ascending: false }).order("nome");
}

export function rotuloConclusao(l: Pick<LinhaComercial, "status_final" | "conclusao_com_cpt">) {
  if (!l.status_final || l.conclusao_com_cpt === null) return "";
  return l.conclusao_com_cpt ? "Com CPT" : "Sem CPT";
}
