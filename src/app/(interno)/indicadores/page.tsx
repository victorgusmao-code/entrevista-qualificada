import { exigirPerfil } from "@/lib/auth/sessao";
import { EmConstrucao } from "../em-construcao";

export default async function Pagina() {
  await exigirPerfil("gestao");
  return <EmConstrucao titulo="Indicadores" fase={6} descricao="Volumes, tempos médios, taxas de retificação, DLP e CPT." />;
}
