"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { validarPlanilha } from "@/lib/importacao/validar";
import { carregarContextoImportacao } from "@/lib/dados/contexto-importacao";

export type EstadoCadastro = { erros?: string[] };

const isoParaBr = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split("-").reverse().join("/") : v);

export async function cadastrarProposta(_: EstadoCadastro, formData: FormData): Promise<EstadoCadastro> {
  await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();

  const numero = String(formData.get("numero_proposta") ?? "").trim();
  const operadoraId = String(formData.get("operadora_id") ?? "");
  const { data: operadora } = await supabase.from("operadora").select("nome").eq("id", operadoraId).maybeSingle();

  const comum = {
    numero_proposta: numero,
    operadora: operadora?.nome ?? "",
    vigencia: isoParaBr(String(formData.get("vigencia") ?? "")),
    vendedor: String(formData.get("vendedor") ?? ""),
    corretora: String(formData.get("corretora") ?? ""),
  };
  const tipos = formData.getAll("tipo").map(String);
  const linhas = tipos.map((tipo, i) => ({
    ...comum,
    tipo,
    nome: String(formData.getAll("nome")[i] ?? ""),
    cpf: String(formData.getAll("cpf")[i] ?? ""),
    data_nascimento: isoParaBr(String(formData.getAll("data_nascimento")[i] ?? "")),
    email: String(formData.getAll("email")[i] ?? ""),
    telefone: String(formData.getAll("telefone")[i] ?? ""),
  }));
  if (!linhas.length) return { erros: ["Inclua ao menos o titular."] };

  const contexto = await carregarContextoImportacao(supabase, [numero]);
  if (contexto.propostasExistentes[numero]) {
    return { erros: [`A proposta ${numero} já existe. Para acrescentar beneficiários, use a importação ou a ficha da proposta.`] };
  }
  const r = validarPlanilha(Object.keys(linhas[0]), linhas, contexto);
  const erros = r.linhas.flatMap((l, i) => l.erros.map((e) => `Beneficiário ${i + 1}${l.nome ? ` (${l.nome})` : ""}: ${e}`));
  if (erros.length) return { erros: [...new Set(erros)] };

  const { error } = await supabase.rpc("registrar_propostas", { p_origem: "manual", p_propostas: r.propostas });
  if (error) return { erros: [error.message] };

  revalidatePath("/fila");
  const { data: titular } = await supabase
    .from("vw_fila")
    .select("id")
    .eq("numero_planium", numero)
    .eq("tipo", "titular")
    .maybeSingle();
  redirect(titular ? `/beneficiarios/${titular.id}?cadastrado=1` : "/fila");
}
