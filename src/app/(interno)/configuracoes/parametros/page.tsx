import { Suspense } from "react";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { LinhaParametro } from "../componentes";
import { Cabecalho } from "../voltar";
import { formatarDataHora } from "@/lib/formatacao/datas";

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

async function Descartes() {
  const supabase = await criarClienteServidor();
  const { data } = await supabase
    .from("descarte_registro")
    .select("id, entidade, caminho, motivo, data_hora")
    .order("data_hora", { ascending: false })
    .limit(20);
  if (!data?.length) {
    return <p className="text-sm text-muted-foreground">Nenhum arquivo foi descartado até agora.</p>;
  }
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground">
        <tr>
          <th className="py-1 pr-3 font-medium">Data</th>
          <th className="py-1 pr-3 font-medium">Tipo</th>
          <th className="py-1 pr-3 font-medium">Arquivo</th>
          <th className="py-1 font-medium">Motivo</th>
        </tr>
      </thead>
      <tbody>
        {data.map((d) => (
          <tr key={d.id} className="border-t">
            <td className="py-1 pr-3 whitespace-nowrap">{formatarDataHora(d.data_hora)}</td>
            <td className="py-1 pr-3">{d.entidade === "gravacoes" ? "Gravação" : "Documento"}</td>
            <td className="py-1 pr-3 font-mono text-xs break-all">{d.caminho}</td>
            <td className="py-1">{d.motivo}</td>
          </tr>
        ))}
      </tbody>
    </table>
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
      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Últimos descartes por retenção</h2>
        <p className="text-sm text-muted-foreground">
          A rotina diária apaga gravações e documentos de beneficiários em status final quando o prazo acima vence, e registra cada arquivo aqui.
        </p>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
          <Descartes />
        </Suspense>
      </section>
    </div>
  );
}
