import { Suspense } from "react";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { LinhaParametro } from "../componentes";
import { Cabecalho } from "../voltar";

async function Lista() {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.from("parametro").select("chave, valor, descricao").order("chave");
  return (
    <div>
      {data?.map((p) => (
        <LinhaParametro key={p.chave} chave={p.chave} descricao={p.descricao} valor={p.valor === null ? "" : String(p.valor)} />
      ))}
    </div>
  );
}

export default async function PaginaParametros() {
  await exigirPerfil("gestao");
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Cabecalho titulo="Parâmetros" descricao="Deixe em branco o que ainda não foi definido (ex.: prazos de retenção)." />
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Lista />
      </Suspense>
    </div>
  );
}
