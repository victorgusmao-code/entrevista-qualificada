/**
 * Mapeamento das colunas da planilha. O layout é PROVISÓRIO: quando o relatório da Planium
 * for definido, basta acrescentar os nomes das colunas dele nas listas abaixo.
 * Os nomes são comparados sem acento, sem caixa, com espaços/hífens trocados por "_"
 * e sem as preposições de/da/do.
 */
export const COLUNAS = {
  numero_proposta: ["numero_proposta", "proposta", "n_proposta", "nr_proposta", "no_proposta"],
  operadora: ["operadora"],
  vigencia: ["vigencia", "inicio_vigencia", "data_vigencia"],
  tipo: ["tipo", "tipo_beneficiario", "parentesco_tipo"],
  nome: ["nome", "nome_beneficiario", "beneficiario"],
  cpf: ["cpf", "cpf_beneficiario"],
  data_nascimento: ["data_nascimento", "nascimento", "dt_nascimento"],
  email: ["email", "e_mail"],
  telefone: ["telefone", "celular", "whatsapp", "telefone_celular"],
  vendedor: ["vendedor"],
  corretora: ["corretora"],
} as const;

export type Campo = keyof typeof COLUNAS;

/** Colunas de respostas da declaração: "decl_<id da pergunta>", ex.: decl_p1, decl_p2. */
export const PREFIXO_RESPOSTA = "decl_";

export const CAMPOS_OBRIGATORIOS: Campo[] = [
  "numero_proposta",
  "operadora",
  "vigencia",
  "tipo",
  "nome",
  "cpf",
  "data_nascimento",
];

export function normalizarCabecalho(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s\-./]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    // "data_de_nascimento" -> "data_nascimento", "numero_da_proposta" -> "numero_proposta"
    .split("_")
    .filter((parte) => parte && !["de", "da", "do", "das", "dos"].includes(parte))
    .join("_");
}

/** Descobre qual coluna da planilha corresponde a cada campo. */
export function mapearCabecalhos(cabecalhos: string[]): {
  campos: Partial<Record<Campo, string>>;
  respostas: Record<string, string>; // id da pergunta -> cabeçalho original
  faltando: Campo[];
} {
  const campos: Partial<Record<Campo, string>> = {};
  const respostas: Record<string, string> = {};
  for (const original of cabecalhos) {
    const n = normalizarCabecalho(original);
    if (n.startsWith(PREFIXO_RESPOSTA) && n.length > PREFIXO_RESPOSTA.length) {
      respostas[n.slice(PREFIXO_RESPOSTA.length)] = original;
      continue;
    }
    for (const [campo, apelidos] of Object.entries(COLUNAS) as [Campo, readonly string[]][]) {
      if (!campos[campo] && apelidos.includes(n)) {
        campos[campo] = original;
        break;
      }
    }
  }
  const faltando = CAMPOS_OBRIGATORIOS.filter((c) => !campos[c]);
  return { campos, respostas, faltando };
}
