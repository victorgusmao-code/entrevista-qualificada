import { Suspense } from "react";
import { exigirPerfil, type UsuarioAtual } from "@/lib/auth/sessao";
import type { Perfil } from "@/lib/auth/perfis";
import { criarClienteServidor } from "@/lib/supabase/server";
import { formatarDataHora } from "@/lib/formatacao/datas";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormNovoUsuario, LinhaUsuario } from "./componentes";

const CAMPO: Record<string, string> = { nome: "nome", perfil: "perfil", equipe: "equipe", ativo: "situação", email: "e-mail" };
function colunas(detalhes: unknown) {
  const c = ((detalhes as { colunas?: string[] } | null)?.colunas ?? []).map((x) => CAMPO[x]).filter(Boolean);
  return c.length ? ` (${c.join(", ")})` : "";
}

const ACAO: Record<string, string> = { insert: "criou", update: "alterou", delete: "excluiu" };

async function Lista({ usuario }: { usuario: UsuarioAtual }) {
  const supabase = await criarClienteServidor();
  const [{ data: usuarios }, { data: log }] = await Promise.all([
    supabase.from("usuario").select("id, nome, email, perfil, equipe, ativo").order("ativo", { ascending: false }).order("nome"),
    supabase.from("log_auditoria").select("id, acao, registro_id, data_hora, usuario_id, detalhes").eq("entidade", "usuario").order("data_hora", { ascending: false }).limit(20),
  ]);
  const nomes = new Map((usuarios ?? []).map((u) => [u.id, u.nome]));
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
      <Card>
        <CardHeader><CardTitle>Usuários</CardTitle></CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y">
            {usuarios?.map((u) => <LinhaUsuario key={u.id} u={{ ...u, perfil: u.perfil as Perfil }} quem={usuario.perfil} eu={u.id === usuario.id} />)}
          </ul>
        </CardContent>
      </Card>
      <Card className="h-fit">
        <CardHeader><CardTitle>Alterações recentes</CardTitle></CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2 text-sm">
            {log?.map((l) => (
              <li key={l.id}>
                <span className="text-muted-foreground">{formatarDataHora(l.data_hora)}</span> · {nomes.get(l.usuario_id ?? "") ?? "Sistema"} {ACAO[l.acao] ?? l.acao}{" "}
                {nomes.get(l.registro_id ?? "") ?? "um usuário"}
                {colunas(l.detalhes)}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

export default async function PaginaUsuarios() {
  const usuario = await exigirPerfil("gestao", "admin");
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Usuários</h1>
        <p className="text-muted-foreground">
          {usuario.perfil === "admin" ? "Crie, edite perfis e desative acessos." : "A Gestão gerencia entrevistadores, comercial e gestão; Administradores ficam com o perfil Admin."}
        </p>
      </div>
      <Card>
        <CardHeader><CardTitle>Novo usuário</CardTitle></CardHeader>
        <CardContent><FormNovoUsuario quem={usuario.perfil} /></CardContent>
      </Card>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Lista usuario={usuario} />
      </Suspense>
    </div>
  );
}
