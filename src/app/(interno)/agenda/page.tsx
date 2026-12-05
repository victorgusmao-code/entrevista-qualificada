import { exigirPerfil } from "@/lib/auth/sessao";
import { EmConstrucao } from "../em-construcao";

export default async function Pagina() {
  await exigirPerfil("entrevistador", "gestao");
  return <EmConstrucao titulo="Agenda" fase={3} descricao="Visão diária e semanal, própria e da equipe." />;
}
