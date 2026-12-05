import { exigirPerfil } from "@/lib/auth/sessao";
import { EmConstrucao } from "../em-construcao";

export default async function Pagina() {
  await exigirPerfil("gestao");
  return <EmConstrucao titulo="Configurações" fase={6} descricao="Operadoras, modelos, roteiros, status, transições, motivos e triagem." />;
}
