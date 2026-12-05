import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatarDataHora } from "@/lib/formatacao/datas";
import { sha256 } from "./segredos";

export type Evidencias = {
  assinaturaId: string;
  nome: string;
  cpf: string;
  email: string;
  dataHora: Date;
  ip: string | null;
  dispositivo: string;
  geolocalizacao: { latitude: number; longitude: number; precisao: number } | null;
  telefoneCodigo: string;
  codigoConfirmadoEm: Date;
};

export type DocumentoPdf = { nome: string; bytes: Uint8Array };

/** Quebra texto em linhas que cabem na largura (fonte padrão WinAnsi). */
function linhas(texto: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const saida: string[] = [];
  for (const paragrafo of texto.split("\n")) {
    let atual = "";
    for (const palavra of paragrafo.split(/\s+/)) {
      const tentativa = atual ? `${atual} ${palavra}` : palavra;
      if (fonte.widthOfTextAtSize(tentativa, tamanho) > largura && atual) {
        saida.push(atual);
        atual = palavra;
      } else {
        atual = tentativa;
      }
    }
    saida.push(atual);
  }
  return saida;
}

/** Remove caracteres fora do WinAnsi (fontes padrão do PDF). */
const limpar = (t: string) => t.replace(/[^\x20-\x7E -ÿ·\n]/g, "?");

/**
 * Junta os documentos e acrescenta a página de evidências com o SHA-256 de cada documento.
 * Devolve o PDF final, o hash dele (guardado no banco) e os hashes dos documentos.
 */
export async function gerarPdfAssinado(documentos: DocumentoPdf[], ev: Evidencias) {
  const final = await PDFDocument.create();
  final.setTitle("Documentos assinados eletronicamente");
  final.setLanguage("pt-BR");
  const hashes = documentos.map((d) => ({ nome: d.nome, sha256: sha256(d.bytes) }));
  for (const d of documentos) {
    const origem = await PDFDocument.load(d.bytes);
    const paginas = await final.copyPages(origem, origem.getPageIndices());
    paginas.forEach((p) => final.addPage(p));
  }

  const normal = await final.embedFont(StandardFonts.Helvetica);
  const negrito = await final.embedFont(StandardFonts.HelveticaBold);
  let pagina: PDFPage = final.addPage([595.28, 841.89]);
  const margem = 50;
  const largura = 595.28 - margem * 2;
  let y = 841.89 - margem;

  const escrever = (texto: string, opcoes: { fonte?: PDFFont; tamanho?: number; espaco?: number } = {}) => {
    const fonte = opcoes.fonte ?? normal;
    const tamanho = opcoes.tamanho ?? 10;
    for (const l of linhas(limpar(texto), fonte, tamanho, largura)) {
      if (y < margem + 20) {
        pagina = final.addPage([595.28, 841.89]);
        y = 841.89 - margem;
      }
      pagina.drawText(l, { x: margem, y, size: tamanho, font: fonte, color: rgb(0, 0, 0) });
      y -= tamanho * 1.45;
    }
    y -= opcoes.espaco ?? 4;
  };

  const geo = ev.geolocalizacao
    ? `${ev.geolocalizacao.latitude.toFixed(6)}, ${ev.geolocalizacao.longitude.toFixed(6)} (precisão de ${Math.round(ev.geolocalizacao.precisao)} m)`
    : "Não autorizada pelo navegador";

  escrever("PÁGINA DE EVIDÊNCIAS DA ASSINATURA ELETRÔNICA", { fonte: negrito, tamanho: 13, espaco: 10 });
  escrever(`Signatário: ${ev.nome} · CPF ${ev.cpf}`);
  escrever(`E-mail que recebeu o link: ${ev.email}`);
  escrever(`Data e hora da assinatura: ${formatarDataHora(ev.dataHora)} (horário de Brasília) · ${ev.dataHora.toISOString()}`);
  escrever(`Código de confirmação enviado para ${ev.telefoneCodigo} e confirmado em ${formatarDataHora(ev.codigoConfirmadoEm)}`);
  escrever(`Endereço IP: ${ev.ip ?? "não identificado"}`);
  escrever(`Geolocalização: ${geo}`);
  escrever(`Dispositivo e navegador: ${ev.dispositivo || "não identificado"}`);
  escrever(`Identificador do envio: ${ev.assinaturaId}`, { espaco: 12 });
  escrever("Documentos assinados (SHA-256 de cada original):", { fonte: negrito });
  hashes.forEach((h, i) => {
    escrever(`${i + 1}. ${h.nome}`);
    escrever(h.sha256, { tamanho: 8 });
  });
  escrever(
    "O signatário leu os documentos acima, confirmou a identidade pelo código enviado ao celular e aceitou o conteúdo. " +
      "O hash SHA-256 deste arquivo completo fica registrado no sistema para conferência de integridade.",
    { tamanho: 9 },
  );

  const bytes = await final.save();
  return { bytes, hash: sha256(bytes), hashes };
}
