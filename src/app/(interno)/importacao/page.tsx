import { exigirPerfil } from "@/lib/auth/sessao";
import { EmConstrucao } from "../em-construcao";

export default async function Pagina() {
  await exigirPerfil("entrevistador", "gestao");
  return <EmConstrucao titulo="Importação de planilha" fase={2} descricao="Upload da planilha, prévia com erros por linha e confirmação." />;
}
