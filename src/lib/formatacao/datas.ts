export const FUSO = "America/Sao_Paulo";

const fmtData = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" });
const fmtDataHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Data (dd/mm/aaaa) no fuso de São Paulo. Aceita "aaaa-mm-dd" (data pura, sem fuso) ou instante. */
export function formatarData(valor: string | Date | null | undefined): string {
  if (!valor) return "";
  if (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const [a, m, d] = valor.split("-");
    return `${d}/${m}/${a}`;
  }
  return fmtData.format(new Date(valor));
}

/** Data e hora (dd/mm/aaaa hh:mm) no fuso de São Paulo. */
export function formatarDataHora(valor: string | Date | null | undefined): string {
  if (!valor) return "";
  return fmtDataHora.format(new Date(valor)).replace(",", "");
}

/** Converte "dd/mm/aaaa" em "aaaa-mm-dd"; retorna null se a data for inválida. */
export function parseDataBr(valor: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor.trim());
  if (!m) return null;
  const [, d, mes, a] = m;
  const data = new Date(Date.UTC(Number(a), Number(mes) - 1, Number(d)));
  if (data.getUTCFullYear() !== Number(a) || data.getUTCMonth() !== Number(mes) - 1 || data.getUTCDate() !== Number(d)) {
    return null;
  }
  return `${a}-${mes}-${d}`;
}
