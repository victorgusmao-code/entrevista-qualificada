import ExcelJS from "exceljs";
import Papa from "papaparse";

export type LinhaBruta = Record<string, string>;
export type PlanilhaLida = { cabecalhos: string[]; linhas: LinhaBruta[] };

export const LIMITE_LINHAS = 5000;
export const LIMITE_BYTES = 5 * 1024 * 1024;

function dataParaTexto(d: Date): string {
  // Datas do Excel chegam em UTC à meia-noite
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function valorCelula(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return dataParaTexto(v);
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v).replace(".", ",");
  if (typeof v === "object") {
    if ("result" in v && v.result !== undefined) {
      const r = v.result as unknown;
      return r instanceof Date ? dataParaTexto(r) : String(r ?? "");
    }
    if ("text" in v) return String(v.text ?? "");
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
  }
  return cell.text ?? String(v);
}

async function lerXlsx(conteudo: ArrayBuffer): Promise<PlanilhaLida> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(conteudo);
  const ws = wb.worksheets[0];
  if (!ws) return { cabecalhos: [], linhas: [] };
  const cabecalhos: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    cabecalhos[col - 1] = valorCelula(cell).trim();
  });
  const linhas: LinhaBruta[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const linha: LinhaBruta = {};
    let vazia = true;
    cabecalhos.forEach((cab, i) => {
      if (!cab) return;
      const valor = valorCelula(row.getCell(i + 1)).trim();
      if (valor) vazia = false;
      linha[cab] = valor;
    });
    if (!vazia) linhas.push(linha);
    if (linhas.length > LIMITE_LINHAS) break;
  }
  return { cabecalhos: cabecalhos.filter(Boolean), linhas };
}

function lerCsv(conteudo: ArrayBuffer): PlanilhaLida {
  let texto = new TextDecoder("utf-8").decode(conteudo);
  if (texto.includes("�")) texto = new TextDecoder("latin1").decode(conteudo); // planilhas antigas do Excel
  texto = texto.replace(/^﻿/, "");
  const r = Papa.parse<LinhaBruta>(texto, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim(),
    transform: (v) => (v ?? "").trim(),
  });
  return { cabecalhos: (r.meta.fields ?? []).filter(Boolean), linhas: r.data.slice(0, LIMITE_LINHAS + 1) };
}

export async function lerPlanilha(nomeArquivo: string, conteudo: ArrayBuffer): Promise<PlanilhaLida> {
  const nome = nomeArquivo.toLowerCase();
  if (nome.endsWith(".csv")) return lerCsv(conteudo);
  if (nome.endsWith(".xlsx")) return lerXlsx(conteudo);
  throw new Error("Formato não aceito. Envie um arquivo .xlsx ou .csv.");
}
