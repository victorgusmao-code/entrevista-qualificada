"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { lerPlanilha, LIMITE_BYTES, LIMITE_LINHAS } from "@/lib/importacao/ler";
import { mapearCabecalhos } from "@/lib/importacao/mapeamento";
import { validarPlanilha, type LinhaValidada } from "@/lib/importacao/validar";
import { carregarContextoImportacao } from "@/lib/dados/contexto-importacao";

export type EstadoImportacao =
  | { etapa: "inicial" }
  | { etapa: "erro"; mensagem: string }
  | {
      etapa: "previa";
      arquivo: string;
      linhas: LinhaValidada[];
      resumo: { total: number; validas: number; comErro: number; jaCadastradas: number };
      colunasDeclaracao: string[];
    }
  | {
      etapa: "concluida";
      arquivo: string;
      propostasNovas: number;
      propostasExistentes: number;
      beneficiariosNovos: number;
      ignorados: number;
      linhasComErro: number;
    };

async function lerEValidar(formData: FormData) {
  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) throw new Error("Selecione a planilha (.xlsx ou .csv).");
  if (arquivo.size > LIMITE_BYTES) throw new Error("Arquivo maior que 5 MB.");
  const lida = await lerPlanilha(arquivo.name, await arquivo.arrayBuffer());
  if (!lida.linhas.length) throw new Error("A planilha não tem linhas de beneficiários.");
  if (lida.linhas.length > LIMITE_LINHAS) throw new Error(`A planilha passa de ${LIMITE_LINHAS} linhas. Divida o arquivo.`);

  const supabase = await criarClienteServidor();
  const { campos } = mapearCabecalhos(lida.cabecalhos);
  const colunaNumero = campos.numero_proposta;
  const numeros = colunaNumero ? lida.linhas.map((l) => (l[colunaNumero] ?? "").trim()) : [];
  const contexto = await carregarContextoImportacao(supabase, numeros);
  const resultado = validarPlanilha(lida.cabecalhos, lida.linhas, contexto);
  if (resultado.errosCabecalho.length) throw new Error(resultado.errosCabecalho.join(". "));
  return { supabase, arquivo, resultado, colunasDeclaracao: Object.keys(mapearCabecalhos(lida.cabecalhos).respostas) };
}

export async function processarImportacao(_: EstadoImportacao, formData: FormData): Promise<EstadoImportacao> {
  await exigirPerfil("entrevistador", "gestao");
  const confirmar = formData.get("confirmar") === "1";
  try {
    const { supabase, arquivo, resultado, colunasDeclaracao } = await lerEValidar(formData);
    if (!confirmar) {
      return {
        etapa: "previa",
        arquivo: arquivo.name,
        linhas: resultado.linhas,
        resumo: resultado.resumo,
        colunasDeclaracao,
      };
    }
    if (!resultado.propostas.length) return { etapa: "erro", mensagem: "Nenhuma linha válida para importar." };

    const { data, error } = await supabase.rpc("registrar_propostas", {
      p_origem: "importacao",
      p_propostas: resultado.propostas,
      p_arquivo: arquivo.name,
      p_linhas_total: resultado.resumo.total,
      p_linhas_erro: resultado.resumo.comErro,
    });
    if (error) return { etapa: "erro", mensagem: `A importação foi desfeita: ${error.message}` };
    revalidatePath("/fila");
    revalidatePath("/importacao");
    return {
      etapa: "concluida",
      arquivo: arquivo.name,
      propostasNovas: data.propostas_novas,
      propostasExistentes: data.propostas_existentes,
      beneficiariosNovos: data.beneficiarios_novos,
      ignorados: data.ignorados.length + resultado.resumo.jaCadastradas,
      linhasComErro: resultado.resumo.comErro,
    };
  } catch (e) {
    return { etapa: "erro", mensagem: e instanceof Error ? e.message : "Não foi possível ler a planilha." };
  }
}
