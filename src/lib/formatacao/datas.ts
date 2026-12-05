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

/**
 * "aaaa-mm-ddThh:mm" digitado no fuso de São Paulo -> ISO UTC.
 * O Brasil não tem horário de verão desde 2019: o deslocamento é sempre -03:00.
 */
export function localSaoPauloParaIso(valor: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(valor)) return null;
  const d = new Date(`${valor}:00-03:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO -> "aaaa-mm-ddThh:mm" no fuso de São Paulo (para preencher input datetime-local). */
export function isoParaLocalSaoPaulo(iso: string): string {
  const d = new Date(new Date(iso).getTime() - 3 * 3600_000);
  return d.toISOString().slice(0, 16);
}

/** Data de hoje (aaaa-mm-dd) em São Paulo. */
export function hojeSaoPaulo(agora: Date = new Date()): string {
  return new Date(agora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
}

/** Soma dias a uma data aaaa-mm-dd. */
export function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Segunda-feira da semana da data (aaaa-mm-dd). */
export function inicioDaSemana(data: string): string {
  const d = new Date(`${data}T12:00:00Z`);
  const dia = d.getUTCDay(); // 0 = domingo
  return somarDias(data, dia === 0 ? -6 : 1 - dia);
}

/** Limites [início, fim) de um intervalo de dias em São Paulo, em ISO UTC. */
export function intervaloSaoPaulo(inicio: string, dias: number): { de: string; ate: string } {
  return {
    de: new Date(`${inicio}T00:00:00-03:00`).toISOString(),
    ate: new Date(`${somarDias(inicio, dias)}T00:00:00-03:00`).toISOString(),
  };
}

const fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
const fmtDiaSemana = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" });

export function formatarHora(iso: string): string {
  return fmtHora.format(new Date(iso));
}

/** "seg., 07/12" para uma data aaaa-mm-dd. */
export function formatarDiaSemana(data: string): string {
  return fmtDiaSemana.format(new Date(`${data}T12:00:00Z`));
}

/** Converte instante para a data (aaaa-mm-dd) em São Paulo. */
export function dataSaoPaulo(iso: string): string {
  return hojeSaoPaulo(new Date(iso));
}
