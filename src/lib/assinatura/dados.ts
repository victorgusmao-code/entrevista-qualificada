import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DadosDeclaracaoPdf } from "./pdf-declaracao";

type Linha = {
  id: string;
  numero_versao: number;
  respostas: Record<string, string>;
  bloqueada: boolean;
  modelo: { perguntas: DadosDeclaracaoPdf["perguntas"] };
  dlp: { descricao: string; cid10: string | null; confirmada: boolean }[];
  beneficiario: { nome: string; cpf: string; proposta: { numero_planium: string; operadora: { nome: string } } };
};

const SELECT =
  "id, numero_versao, respostas, bloqueada, modelo:modelo_id(perguntas), dlp(descricao, cid10, confirmada), " +
  "beneficiario:beneficiario_id(nome, cpf, proposta:proposta_id(numero_planium, operadora:operadora_id(nome)))";

function montar(d: Linha): { declaracaoId: string; bloqueada: boolean; dados: DadosDeclaracaoPdf } {
  return {
    declaracaoId: d.id,
    bloqueada: d.bloqueada,
    dados: {
      nome: d.beneficiario.nome,
      cpf: d.beneficiario.cpf,
      proposta: d.beneficiario.proposta.numero_planium,
      operadora: d.beneficiario.proposta.operadora.nome,
      versao: d.numero_versao,
      perguntas: d.modelo?.perguntas ?? [],
      respostas: d.respostas ?? {},
      dlps: d.dlp
        .filter((x) => x.confirmada)
        .sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR"))
        .map((x) => ({ descricao: x.descricao, cid10: x.cid10 })),
    },
  };
}

/** Versão mais recente da declaração (o RLS de quem chama decide se ela aparece). */
export async function declaracaoAtual(supabase: SupabaseClient, beneficiarioId: string) {
  const { data } = await supabase
    .from("declaracao")
    .select(SELECT)
    .eq("beneficiario_id", beneficiarioId)
    .order("numero_versao", { ascending: false })
    .limit(1)
    .maybeSingle<Linha>();
  return data ? montar(data) : null;
}

export async function declaracaoPorId(supabase: SupabaseClient, declaracaoId: string) {
  const { data } = await supabase.from("declaracao").select(SELECT).eq("id", declaracaoId).maybeSingle<Linha>();
  return data ? montar(data) : null;
}
