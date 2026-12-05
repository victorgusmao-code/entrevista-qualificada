import { cpfValido, somenteDigitos } from "@/lib/regras/cpf";
import { parseDataBr } from "@/lib/formatacao/datas";
import { mapearCabecalhos, normalizarCabecalho, type Campo } from "./mapeamento";
import type { LinhaBruta } from "./ler";

export type Operadora = { id: string; nome: string };
export type PropostaExistente = { operadora_id: string; tem_titular: boolean; cpfs: string[] };

export type BeneficiarioValidado = {
  tipo: "titular" | "dependente";
  nome: string;
  cpf: string;
  data_nascimento: string; // aaaa-mm-dd
  email: string | null;
  telefone: string | null;
  respostas: Record<string, string> | null;
};

export type PropostaValidada = {
  numero_planium: string;
  operadora_id: string;
  vigencia: string;
  vendedor: string | null;
  corretora: string | null;
  beneficiarios: BeneficiarioValidado[];
};

export type LinhaValidada = {
  numero: number; // linha da planilha (cabeçalho = 1)
  numero_proposta: string;
  nome: string;
  cpf: string;
  tipo: string;
  erros: string[];
  avisos: string[];
};

export type ResultadoValidacao = {
  errosCabecalho: string[];
  linhas: LinhaValidada[];
  propostas: PropostaValidada[];
  resumo: { total: number; validas: number; comErro: number; jaCadastradas: number };
};

const semAcento = (s: string) => normalizarCabecalho(s);

export function emailValido(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

/** Celular brasileiro com DDD: 11 dígitos, DDD sem zero, começa com 9. Aceita +55. */
export function normalizarCelular(valor: string): string | null {
  let d = somenteDigitos(valor);
  if (d.length === 13 && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 11) return null;
  if (!/^[1-9][1-9]9\d{8}$/.test(d)) return null;
  return d;
}

export function normalizarTipo(valor: string): "titular" | "dependente" | null {
  const v = semAcento(valor);
  if (v === "titular" || v === "t") return "titular";
  if (v === "dependente" || v === "d") return "dependente";
  return null;
}

export function normalizarResposta(valor: string): string {
  const v = semAcento(valor);
  if (["sim", "s", "x", "yes"].includes(v)) return "sim";
  if (["nao", "n", "no"].includes(v)) return "nao";
  return valor.trim();
}

function normalizarCpf(valor: string): string {
  const d = somenteDigitos(valor);
  // Excel costuma tirar zeros à esquerda de CPF digitado como número
  return d.length > 0 && d.length < 11 ? d.padStart(11, "0") : d;
}

export function validarPlanilha(
  cabecalhos: string[],
  linhasBrutas: LinhaBruta[],
  contexto: { operadoras: Operadora[]; propostasExistentes: Record<string, PropostaExistente>; hoje?: string },
): ResultadoValidacao {
  const { campos, respostas: colunasResposta, faltando } = mapearCabecalhos(cabecalhos);
  const errosCabecalho = faltando.map((c) => `Coluna obrigatória não encontrada: ${c}`);
  if (errosCabecalho.length) {
    return { errosCabecalho, linhas: [], propostas: [], resumo: { total: linhasBrutas.length, validas: 0, comErro: 0, jaCadastradas: 0 } };
  }

  const hoje = contexto.hoje ?? new Date().toISOString().slice(0, 10);
  const operadoraPorNome = new Map(contexto.operadoras.map((o) => [semAcento(o.nome), o]));
  const valor = (linha: LinhaBruta, campo: Campo) => (campos[campo] ? (linha[campos[campo]!] ?? "").trim() : "");

  type Interna = LinhaValidada & { dados?: BeneficiarioValidado; proposta?: Omit<PropostaValidada, "beneficiarios"> };
  const linhas: Interna[] = linhasBrutas.map((bruta, i) => {
    const erros: string[] = [];
    const avisos: string[] = [];
    const numeroProposta = valor(bruta, "numero_proposta");
    const nome = valor(bruta, "nome");
    const cpf = normalizarCpf(valor(bruta, "cpf"));
    const tipoTexto = valor(bruta, "tipo");
    const tipo = normalizarTipo(tipoTexto);

    if (!numeroProposta) erros.push("Número da proposta não informado");
    const operadora = operadoraPorNome.get(semAcento(valor(bruta, "operadora")));
    if (!valor(bruta, "operadora")) erros.push("Operadora não informada");
    else if (!operadora) erros.push(`Operadora "${valor(bruta, "operadora")}" não cadastrada`);
    const vigencia = parseDataBr(valor(bruta, "vigencia"));
    if (!vigencia) erros.push("Vigência inválida (use dd/mm/aaaa)");
    if (!tipo) erros.push('Tipo deve ser "Titular" ou "Dependente"');
    if (!nome) erros.push("Nome não informado");
    if (!cpfValido(cpf)) erros.push("CPF inválido");
    const nascimento = parseDataBr(valor(bruta, "data_nascimento"));
    if (!nascimento) erros.push("Data de nascimento inválida (use dd/mm/aaaa)");
    else if (nascimento > hoje) erros.push("Data de nascimento no futuro");

    const emailTexto = valor(bruta, "email").toLowerCase();
    let email: string | null = null;
    if (emailTexto) {
      if (emailValido(emailTexto)) email = emailTexto;
      else erros.push("E-mail inválido");
    } else if (tipo === "titular") erros.push("E-mail obrigatório para o titular");

    const telTexto = valor(bruta, "telefone");
    let telefone: string | null = null;
    if (telTexto) {
      telefone = normalizarCelular(telTexto);
      if (!telefone) erros.push("Telefone deve ser celular com DDD (11 dígitos)");
    } else if (tipo === "titular") erros.push("Telefone obrigatório para o titular");

    let respostas: Record<string, string> | null = null;
    for (const [pergunta, coluna] of Object.entries(colunasResposta)) {
      const r = (bruta[coluna] ?? "").trim();
      if (r) (respostas ??= {})[pergunta] = normalizarResposta(r);
    }

    const existente = numeroProposta ? contexto.propostasExistentes[numeroProposta] : undefined;
    if (existente && operadora && existente.operadora_id !== operadora.id) {
      erros.push("A proposta já existe com outra operadora");
    }
    if (existente && existente.cpfs.includes(cpf)) avisos.push("Já cadastrado nesta proposta (será ignorado)");

    return {
      numero: i + 2,
      numero_proposta: numeroProposta,
      nome,
      cpf,
      tipo: tipoTexto,
      erros,
      avisos,
      dados: erros.length
        ? undefined
        : { tipo: tipo!, nome, cpf, data_nascimento: nascimento!, email, telefone, respostas },
      proposta: erros.length
        ? undefined
        : {
            numero_planium: numeroProposta,
            operadora_id: operadora!.id,
            vigencia: vigencia!,
            vendedor: valor(bruta, "vendedor") || null,
            corretora: valor(bruta, "corretora") || null,
          },
    };
  });

  // Regras por proposta
  const grupos = new Map<string, Interna[]>();
  for (const l of linhas) {
    if (!l.numero_proposta) continue;
    grupos.set(l.numero_proposta, [...(grupos.get(l.numero_proposta) ?? []), l]);
  }

  for (const [numero, grupo] of grupos) {
    const vistos = new Map<string, number>();
    for (const l of grupo) {
      if (!l.cpf) continue;
      if (vistos.has(l.cpf)) l.erros.push(`CPF repetido na proposta (linha ${vistos.get(l.cpf)})`);
      else vistos.set(l.cpf, l.numero);
    }
    const referencia = grupo.find((l) => l.proposta)?.proposta;
    if (referencia) {
      for (const l of grupo) {
        if (l.proposta && (l.proposta.operadora_id !== referencia.operadora_id || l.proposta.vigencia !== referencia.vigencia)) {
          l.erros.push("Operadora ou vigência diferente das outras linhas da mesma proposta");
        }
      }
    }
    const titulares = grupo.filter((l) => normalizarTipo(l.tipo) === "titular");
    if (titulares.length > 1) titulares.slice(1).forEach((l) => l.erros.push("A proposta já tem um titular nesta planilha"));
    const existente = contexto.propostasExistentes[numero];
    if (existente?.tem_titular && titulares.length && !existente.cpfs.includes(titulares[0].cpf)) {
      titulares[0].erros.push("A proposta já tem titular cadastrado");
    }
    const temTitularValido = existente?.tem_titular || grupo.some((l) => normalizarTipo(l.tipo) === "titular" && l.erros.length === 0);
    if (!temTitularValido) {
      for (const l of grupo) if (l.erros.length === 0) l.erros.push("A proposta precisa de um titular válido");
    }
  }

  // Monta as propostas só com as linhas válidas
  const propostas = new Map<string, PropostaValidada>();
  for (const l of linhas) {
    if (l.erros.length || !l.dados || !l.proposta) continue;
    if (l.avisos.some((a) => a.startsWith("Já cadastrado"))) continue;
    const p = propostas.get(l.numero_proposta) ?? { ...l.proposta, beneficiarios: [] };
    p.beneficiarios.push(l.dados);
    propostas.set(l.numero_proposta, p);
  }
  // Titular primeiro (a proposta precisa do titular antes do fim da transação)
  for (const p of propostas.values()) p.beneficiarios.sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === "titular" ? -1 : 1));

  const saida: LinhaValidada[] = linhas.map(({ numero, numero_proposta, nome, cpf, tipo, erros, avisos }) => ({
    numero,
    numero_proposta,
    nome,
    cpf,
    tipo,
    erros,
    avisos,
  }));
  const jaCadastradas = saida.filter((l) => !l.erros.length && l.avisos.length).length;
  const validas = saida.filter((l) => !l.erros.length).length - jaCadastradas;
  return {
    errosCabecalho: [],
    linhas: saida,
    propostas: [...propostas.values()],
    resumo: { total: saida.length, validas, comErro: saida.filter((l) => l.erros.length).length, jaCadastradas },
  };
}
