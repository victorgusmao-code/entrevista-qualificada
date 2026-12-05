/**
 * Integrações externas atrás de interfaces. O provedor real (WhatsApp, e-mail, SMS,
 * assinatura) será escolhido depois; em desenvolvimento usamos implementações "fake"
 * que só registram no console.
 *
 * Regra (RN09 e seção 10): nenhuma mensagem leva dado de saúde nem status.
 */

/** RN09: o beneficiário só recebe estes dois tipos de e-mail. */
export type EmailBeneficiario =
  | { tipo: "link_reuniao"; para: string; nome: string; dataHora: string; link: string }
  | { tipo: "link_assinatura"; para: string; nome: string; link: string; expiraEm: string };

/** E-mails internos (ex.: recuperação de senha é feita pelo próprio Supabase Auth). */
export interface AdapterEmail {
  enviarAoBeneficiario(mensagem: EmailBeneficiario): Promise<{ idExterno: string }>;
}

export type MensagemWhatsapp =
  | { tipo: "convite_video"; telefone: string; nome: string; dataHora: string; link: string }
  | { tipo: "aviso_ligacao"; telefone: string; nome: string; dataHora: string };

export interface AdapterWhatsapp {
  enviar(mensagem: MensagemWhatsapp): Promise<{ idExterno: string }>;
}

export interface AdapterSms {
  /** Código de confirmação da assinatura. */
  enviarCodigo(telefone: string, codigo: string): Promise<{ idExterno: string }>;
}

export type DocumentoAssinatura = { nome: string; caminho: string };

/** Permite trocar a assinatura própria por Clicksign/ZapSign/D4Sign no futuro. */
export interface AdapterAssinatura {
  criarEnvio(params: {
    assinaturaId: string;
    email: string;
    nome: string;
    documentos: DocumentoAssinatura[];
    expiraEm: Date;
  }): Promise<{ link: string }>;
  cancelarEnvio(assinaturaId: string): Promise<void>;
}

/** Ponto de extensão para criar o evento no Google Agenda/Meet (MVP: link colado à mão). */
export interface AdapterAgenda {
  criarReuniao(params: { titulo: string; inicio: Date; fim: Date; convidado: string }): Promise<{ link: string } | null>;
}
