import { exigirPerfil } from "@/lib/auth/sessao";
import { EmConstrucao } from "../em-construcao";

export default async function Pagina() {
  await exigirPerfil("comercial", "gestao");
  return <EmConstrucao titulo="Painel comercial" fase={6} descricao="Andamento por proposta e beneficiário, sem dados de saúde." />;
}
