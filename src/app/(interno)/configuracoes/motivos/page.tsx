import { Suspense } from "react";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { alternarMotivo } from "../actions";
import { FormNovoMotivo } from "../componentes";
import { Cabecalho } from "../voltar";

async function Lista() {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.from("motivo_dispensa").select("id, nome, ativo").order("nome");
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {data?.map((m) => (
        <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
          <span className={m.ativo ? "" : "text-muted-foreground line-through"}>{m.nome}</span>
          <form action={alternarMotivo}>
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="ativo" value={String(!m.ativo)} />
            <Button size="sm" variant="ghost" type="submit">{m.ativo ? "Desativar" : "Reativar"}</Button>
          </form>
        </li>
      ))}
    </ul>
  );
}

export default async function PaginaMotivos() {
  await exigirPerfil("gestao");
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Cabecalho titulo="Motivos de dispensa" descricao="Motivos desativados saem da lista, mas as dispensas já registradas mantêm o motivo." />
      <FormNovoMotivo />
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Lista />
      </Suspense>
    </div>
  );
}
