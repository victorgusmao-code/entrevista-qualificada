import { formatarCpf } from "@/lib/regras/cpf";

export type DlpTermo = { descricao: string; cid10: string | null };

export type DadosTermo = {
  nome: string;
  cpf: string;
  proposta: string;
  operadora: string;
  dlps: DlpTermo[];
};

export const VARIAVEIS_TERMO = ["nome", "cpf", "proposta", "operadora", "lista_dlp"] as const;

/** Lista numerada das DLP confirmadas: "1. Hipertensão arterial (CID-10 I10)". */
export function listarDlp(dlps: DlpTermo[]): string {
  return dlps
    .map((d, i) => `${i + 1}. ${d.descricao.trim()}${d.cid10 ? ` (CID-10 ${formatarCid(d.cid10)})` : ""}`)
    .join("\n");
}

/** Código DATASUS sem ponto ("E119") para a forma usual ("E11.9"). */
export function formatarCid(codigo: string): string {
  const c = codigo.trim().toUpperCase().replace(".", "");
  return c.length > 3 ? `${c.slice(0, 3)}.${c.slice(3)}` : c;
}

/**
 * Substitui as variáveis {{nome}} {{cpf}} {{proposta}} {{operadora}} {{lista_dlp}} do modelo.
 * Variáveis desconhecidas ficam como estão, para a Gestão perceber o erro no modelo.
 */
export function montarTextoTermo(modelo: string, dados: DadosTermo): string {
  if (dados.dlps.length === 0) {
    throw new Error("O Termo de CPT exige ao menos uma DLP confirmada");
  }
  const valores: Record<(typeof VARIAVEIS_TERMO)[number], string> = {
    nome: dados.nome.trim(),
    cpf: formatarCpf(dados.cpf),
    proposta: dados.proposta,
    operadora: dados.operadora,
    lista_dlp: listarDlp(dados.dlps),
  };
  return modelo.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (inteiro, nome: string) =>
    nome in valores ? valores[nome as keyof typeof valores] : inteiro,
  );
}
