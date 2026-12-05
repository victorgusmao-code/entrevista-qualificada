import { Suspense } from "react";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { alternarRegra } from "../actions";
import { FormNovaRegra } from "../componentes";
import { Cabecalho } from "../voltar";

function condicaoLegivel(c: { tipo: string; valor: unknown; peso?: string; altura?: string }) {
  if (c.tipo === "alguma_resposta") return `alguma resposta "${c.valor}"`;
  if (c.tipo === "imc_minimo") return `IMC ≥ ${c.valor} (peso ${c.peso}, altura ${c.altura})`;
  if (c.tipo === "idade_minima") return `idade ≥ ${c.valor} anos`;
  return c.tipo;
}

async function Conteudo() {
  const supabase = await criarClienteServidor();
  const [{ data: regras }, { data: operadoras }] = await Promise.all([
    supabase.from("regra_triagem").select("id, descricao, condicao, ativa, operadora:operadora_id(nome)").order("descricao"),
    supabase.from("operadora").select("id, nome").eq("ativa", true).order("nome"),
  ]);
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Regra</TableHead>
            <TableHead>Condição</TableHead>
            <TableHead>Operadora</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {regras?.map((r) => (
            <TableRow key={r.id} className={r.ativa ? "" : "text-muted-foreground"}>
              <TableCell>{r.descricao}</TableCell>
              <TableCell>{condicaoLegivel(r.condicao)}</TableCell>
              <TableCell>{(r.operadora as unknown as { nome: string } | null)?.nome ?? "Todas"}</TableCell>
              <TableCell className="text-right">
                <form action={alternarRegra}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="ativa" value={String(!r.ativa)} />
                  <Button size="sm" variant="ghost" type="submit">{r.ativa ? "Desativar" : "Reativar"}</Button>
                </form>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Card>
        <CardHeader><CardTitle>Nova regra</CardTitle></CardHeader>
        <CardContent><FormNovaRegra operadoras={operadoras ?? []} /></CardContent>
      </Card>
    </>
  );
}

export default async function PaginaTriagem() {
  await exigirPerfil("gestao");
  return (
    <div className="flex flex-col gap-6">
      <Cabecalho titulo="Regras de triagem" descricao="Usam a declaração original. Basta uma regra atendida para o sistema sugerir a entrevista. Ao mudar as regras, a triagem dos beneficiários em aberto é recalculada." />
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </div>
  );
}
