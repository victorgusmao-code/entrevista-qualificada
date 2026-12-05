import { exigirPerfil } from "@/lib/auth/sessao";
import { EmConstrucao } from "../em-construcao";

export default async function Pagina() {
  await exigirPerfil("entrevistador", "gestao");
  return <EmConstrucao titulo="Notificações" fase={5} descricao="Alertas de assinatura concluída e agendamentos do dia." />;
}
