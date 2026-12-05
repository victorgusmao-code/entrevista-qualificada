import { Suspense } from "react";
import Link from "next/link";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { alternarOperadora } from "../actions";
import { FormNovaOperadora } from "../componentes";
import { Cabecalho } from "../voltar";

async function Lista() {
  const supabase = await criarClienteServidor();
  const { data: operadoras } = await supabase
    .from("operadora")
    .select("id, nome, ativa, modelo_declaracao(versao, ativo), modelo_termo_cpt(versao, ativo), roteiro(versao, ativo)")
    .order("nome");
  const ativa = (l: { versao: number; ativo: boolean }[] | null) => l?.find((x) => x.ativo)?.versao;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Operadora</TableHead>
          <TableHead>Declaração</TableHead>
          <TableHead>Termo de CPT</TableHead>
          <TableHead>Roteiro</TableHead>
          <TableHead>Situação</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {operadoras?.map((o) => {
          const versoes = [ativa(o.modelo_declaracao), ativa(o.modelo_termo_cpt), ativa(o.roteiro)];
          return (
            <TableRow key={o.id}>
              <TableCell>
                <Link className="font-medium text-primary hover:underline" href={`/configuracoes/operadoras/${o.id}`}>{o.nome}</Link>
              </TableCell>
              {versoes.map((v, i) => (
                <TableCell key={i}>{v ? `versão ${v}` : <Badge variant="alerta">sem modelo</Badge>}</TableCell>
              ))}
              <TableCell>{o.ativa ? "Ativa" : <span className="text-muted-foreground">Inativa</span>}</TableCell>
              <TableCell className="text-right">
                <form action={alternarOperadora}>
                  <input type="hidden" name="id" value={o.id} />
                  <input type="hidden" name="ativa" value={String(!o.ativa)} />
                  <Button size="sm" variant="ghost" type="submit">{o.ativa ? "Desativar" : "Reativar"}</Button>
                </form>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export default async function PaginaOperadoras() {
  await exigirPerfil("gestao");
  return (
    <div className="flex flex-col gap-6">
      <Cabecalho titulo="Operadoras, modelos e roteiros" descricao="Cada publicação cria uma nova versão; o que já foi registrado continua na versão em que foi feito." />
      <FormNovaOperadora />
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Lista />
      </Suspense>
    </div>
  );
}
