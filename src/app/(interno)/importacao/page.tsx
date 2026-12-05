import { Suspense } from "react";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { FormularioImportacao } from "./formulario";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatarDataHora } from "@/lib/formatacao/datas";

async function UltimosLotes() {
  const supabase = await criarClienteServidor();
  const { data } = await supabase
    .from("lote_importacao")
    .select("id, data_hora, arquivo, linhas_total, linhas_ok, linhas_erro, autor:autor_id(nome)")
    .order("data_hora", { ascending: false })
    .limit(20);
  if (!data?.length) return <p className="text-sm text-muted-foreground">Nenhuma importação ainda.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Data</TableHead>
          <TableHead>Arquivo</TableHead>
          <TableHead>Autor</TableHead>
          <TableHead className="text-right">Linhas</TableHead>
          <TableHead className="text-right">Importadas</TableHead>
          <TableHead className="text-right">Com erro</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.map((l) => (
          <TableRow key={l.id}>
            <TableCell>{formatarDataHora(l.data_hora)}</TableCell>
            <TableCell>{l.arquivo}</TableCell>
            <TableCell>{(l.autor as unknown as { nome: string } | null)?.nome}</TableCell>
            <TableCell className="text-right">{l.linhas_total}</TableCell>
            <TableCell className="text-right">{l.linhas_ok}</TableCell>
            <TableCell className="text-right">{l.linhas_erro}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default async function PaginaImportacao() {
  await exigirPerfil("entrevistador", "gestao");
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold">Importação de planilha</h1>
        <p className="text-muted-foreground">
          Uma linha por beneficiário. Linhas com o mesmo número de proposta formam uma proposta. Você confere a prévia
          antes de gravar; as linhas válidas são importadas mesmo que outras tenham erro.
        </p>
      </div>
      <FormularioImportacao />
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Últimos lotes</h2>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
          <UltimosLotes />
        </Suspense>
      </section>
    </div>
  );
}
