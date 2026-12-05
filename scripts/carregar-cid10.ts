/**
 * Carga da tabela oficial CID-10 (DATASUS) na tabela public.cid10.
 *
 * 1. Baixe "CID10CSV.zip" em http://www2.datasus.gov.br/cid10/V2008/descrcsv.htm e descompacte.
 * 2. Rode: pnpm cid10:carregar <pasta-descompactada>
 *
 * Lê CID-10-CATEGORIAS.CSV (ex.: E11) e CID-10-SUBCATEGORIAS.CSV (ex.: E119), separados por ";"
 * e em ISO-8859-1, e faz upsert. Usa a service_role (só em máquina de desenvolvimento/servidor).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

function lerCsv(arquivo: string, colCodigo: string): { codigo: string; descricao: string }[] {
  const texto = new TextDecoder("latin1").decode(readFileSync(arquivo));
  const [cabecalho, ...linhas] = texto.split(/\r?\n/).filter(Boolean);
  const cols = cabecalho.split(";").map((c) => c.trim().toUpperCase());
  const iCod = cols.indexOf(colCodigo);
  const iDesc = cols.indexOf("DESCRICAO");
  if (iCod < 0 || iDesc < 0) throw new Error(`Colunas ${colCodigo}/DESCRICAO não encontradas em ${arquivo}`);
  return linhas.map((l) => {
    const c = l.split(";");
    return { codigo: c[iCod].trim().toUpperCase(), descricao: c[iDesc].trim() };
  });
}

async function main() {
  const pasta = process.argv[2];
  if (!pasta) throw new Error("Informe a pasta com os CSVs do DATASUS.");
  const registros = [
    ...lerCsv(path.join(pasta, "CID-10-CATEGORIAS.CSV"), "CAT"),
    ...lerCsv(path.join(pasta, "CID-10-SUBCATEGORIAS.CSV"), "SUBCAT"),
  ].filter((r) => /^[A-Z][0-9]{2}[0-9X]?$/.test(r.codigo));

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  for (let i = 0; i < registros.length; i += 1000) {
    const { error } = await db.from("cid10").upsert(registros.slice(i, i + 1000), { onConflict: "codigo" });
    if (error) throw error;
  }
  console.log(`CID-10 carregado: ${registros.length} códigos.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
