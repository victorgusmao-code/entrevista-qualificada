import { exigirPerfil } from "@/lib/auth/sessao";
import { EmConstrucao } from "../em-construcao";

export default async function Pagina() {
  await exigirPerfil("entrevistador", "gestao");
  return <EmConstrucao titulo="Fila de beneficiários" fase={2} descricao="Beneficiários por status, prazo e triagem, com a ação de assumir." />;
}
