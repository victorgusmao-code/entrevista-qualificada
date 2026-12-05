import { describe, expect, it } from "vitest";
import { textoEmail, textoWhatsapp } from "@/lib/adapters/textos";

const PROIBIDAS = /cid|dlp|doen|diagn|cpt|status|retifica|aguardando|conclu/i;

describe("RN09: mensagens ao beneficiário sem dado de saúde e sem status", () => {
  it("e-mail de reunião e de assinatura", () => {
    const r = textoEmail({ tipo: "link_reuniao", para: "a@b.c", nome: "Maria", dataHora: "10/01/2027 14:00", link: "https://meet" });
    const a = textoEmail({ tipo: "link_assinatura", para: "a@b.c", nome: "Maria", link: "https://x", expiraEm: "12/01/2027 14:00" });
    for (const t of [r.assunto, r.corpo, a.assunto, a.corpo]) expect(t).not.toMatch(PROIBIDAS);
    expect(r.corpo).toMatch(/gravada/);
  });
  it("WhatsApp informa a gravação", () => {
    const v = textoWhatsapp({ tipo: "convite_video", telefone: "11999990000", nome: "Maria", dataHora: "10/01/2027 14:00", link: "https://meet" });
    const l = textoWhatsapp({ tipo: "aviso_ligacao", telefone: "11999990000", nome: "Maria", dataHora: "10/01/2027 14:00" });
    for (const t of [v, l]) {
      expect(t).not.toMatch(PROIBIDAS);
      expect(t).toMatch(/gravad/);
    }
  });
});
