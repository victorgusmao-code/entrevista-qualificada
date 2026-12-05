import type { EmailBeneficiario, MensagemWhatsapp } from "./tipos";

/** Textos-modelo SEM dado de saúde e SEM status (RN09). Informam a gravação (RN17). */
export function textoEmail(m: EmailBeneficiario): { assunto: string; corpo: string } {
  if (m.tipo === "link_reuniao") {
    return {
      assunto: "Sua entrevista qualificada",
      corpo:
        `Olá, ${m.nome}.\n\nSua entrevista qualificada está marcada para ${m.dataHora}.\n` +
        `Acesse pelo link: ${m.link}\n\nA entrevista será gravada.`,
    };
  }
  return {
    assunto: "Documentos para assinatura",
    corpo:
      `Olá, ${m.nome}.\n\nSeus documentos estão disponíveis para assinatura eletrônica no link abaixo, ` +
      `válido até ${m.expiraEm}:\n${m.link}`,
  };
}

export function textoWhatsapp(m: MensagemWhatsapp): string {
  if (m.tipo === "convite_video") {
    return (
      `Olá, ${m.nome}. Sua entrevista qualificada por vídeo está marcada para ${m.dataHora}. ` +
      `Link da reunião: ${m.link}. A entrevista será gravada.`
    );
  }
  return `Olá, ${m.nome}. Vamos ligar para você em ${m.dataHora} para a entrevista qualificada. A ligação será gravada.`;
}
