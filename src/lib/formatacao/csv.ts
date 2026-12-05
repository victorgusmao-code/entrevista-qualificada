/** CSV separado por ";" com BOM, para abrir direto no Excel em português. */
export function paraCsv(linhas: string[][]): string {
  const celula = (v: string) => {
    // evita fórmula no Excel (CSV injection) e escapa aspas
    const seguro = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[";\n\r]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  };
  return "﻿" + linhas.map((l) => l.map(celula).join(";")).join("\r\n") + "\r\n";
}
