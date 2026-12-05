export type Perfil = "entrevistador" | "comercial" | "gestao" | "admin";

export const NOME_PERFIL: Record<Perfil, string> = {
  entrevistador: "Entrevistador",
  comercial: "Comercial",
  gestao: "Gestão",
  admin: "Administrador",
};

export type ItemMenu = { href: string; rotulo: string; perfis: Perfil[] };

/** Menu e rotas por perfil (seção 6 da especificação). O RLS é a proteção real. */
export const MENU: ItemMenu[] = [
  { href: "/fila", rotulo: "Fila", perfis: ["entrevistador", "gestao"] },
  { href: "/agenda", rotulo: "Agenda", perfis: ["entrevistador", "gestao"] },
  { href: "/importacao", rotulo: "Importação", perfis: ["entrevistador", "gestao"] },
  { href: "/notificacoes", rotulo: "Notificações", perfis: ["entrevistador", "gestao"] },
  { href: "/comercial", rotulo: "Painel comercial", perfis: ["comercial", "gestao"] },
  { href: "/indicadores", rotulo: "Indicadores", perfis: ["gestao"] },
  { href: "/configuracoes", rotulo: "Configurações", perfis: ["gestao"] },
  { href: "/usuarios", rotulo: "Usuários", perfis: ["gestao", "admin"] },
];

export function menuDoPerfil(perfil: Perfil): ItemMenu[] {
  return MENU.filter((i) => i.perfis.includes(perfil));
}

export function rotaInicial(perfil: Perfil): string {
  return menuDoPerfil(perfil)[0]?.href ?? "/login";
}

/** Perfis que podem abrir uma rota (prefixo). null = rota não restrita a perfil. */
export function perfisDaRota(caminho: string): Perfil[] | null {
  const item = MENU.find((i) => caminho === i.href || caminho.startsWith(i.href + "/"));
  if (item) return item.perfis;
  if (caminho.startsWith("/beneficiarios") || caminho.startsWith("/propostas")) return ["entrevistador", "gestao"];
  return null;
}
