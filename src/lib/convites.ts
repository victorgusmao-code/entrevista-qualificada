import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adapters } from "@/lib/adapters";
import { formatarDataHora } from "@/lib/formatacao/datas";

export type ResultadoConvite = { enviados: string[]; avisos: string[] };

/**
 * Envia o convite da entrevista (RN09 e seção 8): WhatsApp com data/hora e link (ou aviso de ligação)
 * e, para vídeo, o e-mail com o link da reunião. Nenhum dado de saúde nem status no texto.
 * Cada envio fica no log de auditoria.
 */
export async function enviarConvite(supabase: SupabaseClient, entrevistaId: string): Promise<ResultadoConvite> {
  const { data: e } = await supabase
    .from("entrevista")
    .select("id, beneficiario_id, canal, data_agendada, link_reuniao, cancelada, fim")
    .eq("id", entrevistaId)
    .single();
  if (!e || e.cancelada || e.fim) return { enviados: [], avisos: ["Agendamento não está ativo."] };

  const { data: contato } = await supabase
    .rpc("contato_convite", { p_beneficiario: e.beneficiario_id })
    .single<{ nome: string; email: string | null; telefone: string | null; do_titular: boolean }>();
  if (!contato) return { enviados: [], avisos: ["Contato do beneficiário não encontrado."] };

  const dataHora = formatarDataHora(e.data_agendada);
  const resultado: ResultadoConvite = { enviados: [], avisos: [] };
  if (contato.do_titular) resultado.avisos.push("Contato do titular usado para o dependente.");

  if (contato.telefone) {
    const r =
      e.canal === "video"
        ? await adapters.whatsapp.enviar({ tipo: "convite_video", telefone: contato.telefone, nome: contato.nome, dataHora, link: e.link_reuniao! })
        : await adapters.whatsapp.enviar({ tipo: "aviso_ligacao", telefone: contato.telefone, nome: contato.nome, dataHora });
    resultado.enviados.push("WhatsApp");
    await supabase.rpc("registrar_auditoria", {
      p_acao: "envio_convite",
      p_entidade: "entrevista",
      p_registro_id: e.id,
      p_detalhes: { canal: "whatsapp", id_externo: r.idExterno },
    });
  } else {
    resultado.avisos.push("Sem celular cadastrado: WhatsApp não enviado.");
  }

  if (e.canal === "video") {
    if (contato.email) {
      const r = await adapters.email.enviarAoBeneficiario({ tipo: "link_reuniao", para: contato.email, nome: contato.nome, dataHora, link: e.link_reuniao! });
      resultado.enviados.push("e-mail");
      await supabase.rpc("registrar_auditoria", {
        p_acao: "envio_convite",
        p_entidade: "entrevista",
        p_registro_id: e.id,
        p_detalhes: { canal: "email", id_externo: r.idExterno },
      });
    } else {
      resultado.avisos.push("Sem e-mail cadastrado: e-mail não enviado.");
    }
  }
  return resultado;
}
