import { Suspense } from "react";
import Link from "next/link";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { parametroNumero } from "@/lib/dados/parametros";
import { consultaComercial, lerFiltrosComercial, rotuloConclusao, type FiltrosComercial, type LinhaComercial } from "@/lib/dados/comercial";
import { formatarData, formatarDataHora } from "@/lib/formatacao/datas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const POR_PAGINA = 50;

const query = (f: FiltrosComercial, extra: Record<string, string> = {}) =>
  new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v) as [string, string][]).toString();

async function Filtros({ f }: { f: FiltrosComercial }) {
  const supabase = await criarClienteServidor();
  const [{ data: operadoras }, { data: status }] = await Promise.all([
    supabase.from("operadora").select("nome").order("nome"),
    supabase.from("status").select("codigo, nome").eq("visivel_comercial", true).order("ordem"),
  ]);
  return (
    <form method="get" className="grid grid-cols-2 gap-3 rounded-lg border p-4 md:grid-cols-4 xl:grid-cols-7">
      <div className="col-span-2 flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="busca">Beneficiário ou proposta</label>
        <Input id="busca" name="busca" defaultValue={f.busca} />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="operadora">Operadora</label>
        <Select id="operadora" name="operadora" defaultValue={f.operadora ?? ""}>
          <option value="">Todas</option>
          {operadoras?.map((o) => <option key={o.nome} value={o.nome}>{o.nome}</option>)}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="status">Status</label>
        <Select id="status" name="status" defaultValue={f.status ?? "todos"}>
          <option value="todos">Todos</option>
          <option value="abertos">Em andamento</option>
          <option value="concluidos">Encerrados</option>
          {status?.map((s) => <option key={s.codigo} value={s.codigo}>{s.nome}</option>)}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="vigencia">Vigência</label>
        <Input id="vigencia" name="vigencia" type="date" defaultValue={f.vigencia} />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="vendedor">Vendedor</label>
        <Input id="vendedor" name="vendedor" defaultValue={f.vendedor} />
      </div>
      <label className="flex items-end gap-2 pb-2 text-sm">
        <input type="checkbox" name="parados" value="1" defaultChecked={f.parados === "1"} /> Só parados
      </label>
      <div className="col-span-2 flex items-end gap-2 md:col-span-4 xl:col-span-7">
        <Button type="submit">Filtrar</Button>
        <Button asChild variant="ghost"><Link href="/comercial">Limpar</Link></Button>
      </div>
    </form>
  );
}

async function Resultados({ f }: { f: FiltrosComercial }) {
  const supabase = await criarClienteServidor();
  const diasParado = await parametroNumero(supabase, "dias_pendencia_parada", 5);
  const pagina = Math.max(1, Number(f.pagina) || 1);
  const { data, count, error } = await consultaComercial(supabase, f, diasParado).range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);
  if (error) return <p className="text-destructive">Não foi possível carregar o painel.</p>;
  const linhas = (data ?? []) as LinhaComercial[];
  if (!linhas.length) return <p className="text-muted-foreground">Nenhum beneficiário encontrado com esses filtros.</p>;
  const total = count ?? linhas.length;
  const paginas = Math.ceil(total / POR_PAGINA);
  const { pagina: _p, ...semPagina } = f;
  void _p;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{total} beneficiário(s). Destaque para pendências paradas há mais de {diasParado} dias.</p>
        <Button asChild variant="outline">
          <a href={`/comercial/exportar?${query(semPagina)}`}>Exportar CSV</a>
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Proposta</TableHead>
            <TableHead>Beneficiário</TableHead>
            <TableHead>Vigência</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Dias parado</TableHead>
            <TableHead>Agendamento</TableHead>
            <TableHead>Vendedor</TableHead>
            <TableHead>Entrevistador</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((l) => {
            const parado = !l.status_final && l.dias_no_status > diasParado;
            const conclusao = rotuloConclusao(l);
            return (
              <TableRow key={l.beneficiario_id} className={parado ? "bg-amber-50" : undefined}>
                <TableCell>
                  {l.numero_planium}
                  <div className="text-xs text-muted-foreground">{l.operadora}</div>
                </TableCell>
                <TableCell>
                  <span className="font-medium">{l.nome}</span>
                  <div className="text-xs text-muted-foreground">{l.tipo === "titular" ? "Titular" : "Dependente"} · {l.cpf_mascarado}</div>
                </TableCell>
                <TableCell>{formatarData(l.vigencia)}</TableCell>
                <TableCell>
                  <Badge variant={l.status_final ? "secondary" : "default"}>{l.status}</Badge>
                  {conclusao && <div className="mt-1 text-xs font-medium">{conclusao}</div>}
                </TableCell>
                <TableCell className="text-right">{l.status_final ? "—" : parado ? <Badge variant="alerta">{l.dias_no_status}</Badge> : l.dias_no_status}</TableCell>
                <TableCell>{formatarDataHora(l.data_agendamento) || "—"}</TableCell>
                <TableCell>{l.vendedor ?? "—"}{l.corretora ? <div className="text-xs text-muted-foreground">{l.corretora}</div> : null}</TableCell>
                <TableCell>{l.entrevistador ?? "—"}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {paginas > 1 && (
        <div className="flex items-center gap-3 text-sm">
          {pagina > 1 && <Link className="text-primary hover:underline" href={`/comercial?${query(f, { pagina: String(pagina - 1) })}`}>Anterior</Link>}
          <span>Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="text-primary hover:underline" href={`/comercial?${query(f, { pagina: String(pagina + 1) })}`}>Próxima</Link>}
        </div>
      )}
    </div>
  );
}

export default async function PaginaComercial({ searchParams }: PageProps<"/comercial">) {
  await exigirPerfil("comercial", "gestao");
  const f = lerFiltrosComercial(await searchParams);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Painel comercial</h1>
        <p className="text-muted-foreground">Andamento por proposta e beneficiário. Sem dados de saúde.</p>
      </div>
      <Suspense fallback={<div className="h-32 rounded-lg border" />}>
        <Filtros f={f} />
      </Suspense>
      <Suspense key={JSON.stringify(f)} fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Resultados f={f} />
      </Suspense>
    </div>
  );
}
