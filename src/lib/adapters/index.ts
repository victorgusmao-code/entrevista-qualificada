import "server-only";
import { agendaManual, assinaturaPropria, emailFake, smsFake, whatsappFake } from "./fake";
import type { AdapterAgenda, AdapterAssinatura, AdapterEmail, AdapterSms, AdapterWhatsapp } from "./tipos";

function escolher<T>(variavel: string, opcoes: Record<string, T>, padrao: string): T {
  const nome = process.env[variavel] ?? padrao;
  const adapter = opcoes[nome];
  if (!adapter) throw new Error(`${variavel}="${nome}" não tem implementação. Opções: ${Object.keys(opcoes).join(", ")}`);
  return adapter;
}

export const adapters = {
  get email(): AdapterEmail {
    return escolher("EMAIL_ADAPTER", { fake: emailFake }, "fake");
  },
  get whatsapp(): AdapterWhatsapp {
    return escolher("WHATSAPP_ADAPTER", { fake: whatsappFake }, "fake");
  },
  get sms(): AdapterSms {
    return escolher("SMS_ADAPTER", { fake: smsFake }, "fake");
  },
  get assinatura(): AdapterAssinatura {
    return escolher("ASSINATURA_ADAPTER", { propria: assinaturaPropria }, "propria");
  },
  get agenda(): AdapterAgenda {
    return agendaManual;
  },
};
