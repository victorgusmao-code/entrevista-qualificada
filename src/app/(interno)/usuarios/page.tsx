import { exigirPerfil } from "@/lib/auth/sessao";
import { EmConstrucao } from "../em-construcao";

export default async function Pagina() {
  await exigirPerfil("gestao", "admin");
  return <EmConstrucao titulo="Usuários" fase={6} descricao="Criar, editar perfil e equipe, desativar." />;
}
