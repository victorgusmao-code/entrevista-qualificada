// Confere, depois do `pnpm build`, que nenhum segredo do servidor foi parar no JavaScript enviado ao navegador.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";

config({ path: ".env.local" });
config({ path: ".env" });

const pasta = ".next/static";
const segredos = ["SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET"]
  .map((nome) => [nome, process.env[nome]])
  .filter(([, valor]) => valor && valor.length >= 16);
const proibidos = ["SUPABASE_SERVICE_ROLE_KEY", "service_role"];

function arquivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? arquivos(p) : [p];
  });
}

let problemas = 0;
for (const arquivo of arquivos(pasta).filter((a) => a.endsWith(".js"))) {
  const conteudo = readFileSync(arquivo, "utf8");
  for (const [nome, valor] of segredos) {
    if (conteudo.includes(valor)) {
      console.error(`ERRO: valor de ${nome} encontrado em ${arquivo}`);
      problemas++;
    }
  }
  for (const termo of proibidos) {
    if (conteudo.includes(termo)) {
      console.error(`ERRO: "${termo}" aparece em ${arquivo}`);
      problemas++;
    }
  }
}
if (problemas) process.exit(1);
console.log(`OK: nenhum segredo do servidor nos ${arquivos(pasta).length} arquivos de ${pasta}.`);
