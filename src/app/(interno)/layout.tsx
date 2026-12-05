import { exigirPerfil } from "@/lib/auth/sessao";
import { menuDoPerfil, NOME_PERFIL } from "@/lib/auth/perfis";
import { sair } from "@/app/(auth)/login/actions";
import { Button } from "@/components/ui/button";
import { MenuLateral } from "./menu-lateral";

export default async function LayoutInterno({ children }: LayoutProps<"/">) {
  const usuario = await exigirPerfil();
  const itens = menuDoPerfil(usuario.perfil).map(({ href, rotulo }) => ({ href, rotulo }));
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col border-r bg-muted/40">
        <div className="border-b px-5 py-4">
          <p className="font-semibold">Entrevista Qualificada</p>
        </div>
        <MenuLateral itens={itens} />
        <div className="mt-auto border-t px-5 py-4 text-sm">
          <p className="font-medium">{usuario.nome}</p>
          <p className="text-muted-foreground">
            {NOME_PERFIL[usuario.perfil]}
            {usuario.equipe ? ` · ${usuario.equipe}` : ""}
          </p>
          <form action={sair} className="mt-3">
            <Button type="submit" variant="outline" size="sm" className="w-full">
              Sair
            </Button>
          </form>
        </div>
      </aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}
