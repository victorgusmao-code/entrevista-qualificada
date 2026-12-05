import type { AdapterAgenda, AdapterAssinatura, AdapterEmail, AdapterSms, AdapterWhatsapp } from "./tipos";
import { textoEmail, textoWhatsapp } from "./textos";

const id = () => `fake-${crypto.randomUUID()}`;
const log = (canal: string, conteudo: unknown) => console.info(`[adapter fake:${canal}]`, conteudo);

export const emailFake: AdapterEmail = {
  async enviarAoBeneficiario(m) {
    log("email", { para: m.para, ...textoEmail(m) });
    return { idExterno: id() };
  },
};

export const whatsappFake: AdapterWhatsapp = {
  async enviar(m) {
    log("whatsapp", { telefone: m.telefone, texto: textoWhatsapp(m) });
    return { idExterno: id() };
  },
};

export const smsFake: AdapterSms = {
  async enviarCodigo(telefone, codigo) {
    log("sms", { telefone, texto: `Seu código de confirmação é ${codigo}` });
    return { idExterno: id() };
  },
};

export const assinaturaPropria: AdapterAssinatura = {
  async criarEnvio({ assinaturaId }) {
    // Implementação própria (Fase 5): o link é /assinar/<token>, gerado no servidor.
    log("assinatura", { assinaturaId });
    return { link: "" };
  },
  async cancelarEnvio(assinaturaId) {
    log("assinatura:cancelar", { assinaturaId });
  },
};

export const agendaManual: AdapterAgenda = {
  async criarReuniao() {
    return null; // MVP: o entrevistador cola o link do Meet
  },
};
