import { Suspense } from "react";
import Link from "next/link";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { formatarCid } from "@/lib/termo/montar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Filtros = { de?: string; ate?: string; operadora?: string; entrevistador?: string };
type Dados = {
  dias_parado: number;
  volumes: Record<"cadastrados" | "entrevistados" | "dispensados" | "concluidos" | "com_cpt" | "sem_cpt" | "em_aberto", number>;
  taxas: Record<"retificacao" | "dlp" | "cpt" | "sem_contato" | "ausencia", number | null>;
  tempos_dias: Record<"cadastro_agendamento" | "agendamento_entrevista" | "entrevista_assinatura", number | null>;
  dispensas_por_motivo: { motivo: string; total: number }[];
  cids: { codigo: string; descricao: string; total: number }[];
  parados_por_status: { status: string; total: number }[];
  por_status: { status: string; total: number }[];
  entrevistadores: { nome: string; equipe: string | null; entrevistas: number; duracao_media_min: number | null; dias_ate_entrevista: number | null; pendencias: number; parados: number }[];
};

const num = (v: number | null | undefined, sufixo = "") => (v === null || v === undefined ? "—" : `${v.toLocaleString("pt-BR")}${sufixo}`);
const data = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-background p-4">
      <span className="text-xs text-muted-foreground">{rotulo}</span>
      <span className="text-2xl font-semibold tabular-nums">{valor}</span>
      {detalhe && <span className="text-xs text-muted-foreground">{detalhe}</span>}
    </div>
  );
}

/** Barras horizontais de uma série só (cor única, rótulo e valor em texto; título nativo no hover). */
function Barras({ itens, vazio }: { itens: { rotulo: string; total: number }[]; vazio: string }) {
  if (itens.length === 0) return <p className="text-sm text-muted-foreground">{vazio}</p>;
  const max = Math.max(...itens.map((i) => i.total), 1);
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {itens.map((i) => (
        <li key={i.rotulo} className="grid grid-cols-[minmax(8rem,14rem)_1fr_3rem] items-center gap-3" title={`${i.rotulo}: ${i.total}`}>
          <span className="truncate">{i.rotulo}</span>
          <span className="h-3 rounded-r bg-muted">
            <span className="block h-3 rounded-r bg-primary" style={{ width: `${Math.max((i.total / max) * 100, 2)}%` }} />
          </span>
          <span className="text-right tabular-nums">{i.total}</span>
        </li>
      ))}
    </ul>
  );
}

async function Filtro({ f }: { f: Filtros }) {
  const supabase = await criarClienteServidor();
  const [{ data: operadoras }, { data: entrevistadores }] = await Promise.all([
    supabase.from("operadora").select("id, nome").order("nome"),
    supabase.from("usuario").select("id, nome").in("perfil", ["entrevistador", "gestao"]).order("nome"),
  ]);
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border p-4">
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="de">Vigência de</label>
        <Input id="de" name="de" type="date" defaultValue={f.de} />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="ate">até</label>
        <Input id="ate" name="ate" type="date" defaultValue={f.ate} />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="operadora">Operadora</label>
        <Select id="operadora" name="operadora" defaultValue={f.operadora ?? ""}>
          <option value="">Todas</option>
          {operadoras?.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="entrevistador">Entrevistador</label>
        <Select id="entrevistador" name="entrevistador" defaultValue={f.entrevistador ?? ""}>
          <option value="">Todos</option>
          {entrevistadores?.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </Select>
      </div>
      <Button type="submit">Aplicar</Button>
      <Button asChild variant="ghost"><Link href="/indicadores">Limpar</Link></Button>
    </form>
  );
}

async function Painel({ f }: { f: Filtros }) {
  const supabase = await criarClienteServidor();
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  const { data: d, error } = await supabase.rpc("indicadores", {
    p_vigencia_de: data(f.de) ?? null,
    p_vigencia_ate: data(f.ate) ?? null,
    p_operadora: uuid(f.operadora),
    p_entrevistador: uuid(f.entrevistador),
  });
  if (error || !d) return <p className="text-destructive">Não foi possível calcular os indicadores.</p>;
  const x = d as Dados;
  const v = x.volumes;

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Volumes" className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Numero rotulo="Cadastrados" valor={num(v.cadastrados)} />
        <Numero rotulo="Entrevistados" valor={num(v.entrevistados)} />
        <Numero rotulo="Dispensados" valor={num(v.dispensados)} />
        <Numero rotulo="Concluídos" valor={num(v.concluidos)} />
        <Numero rotulo="Com CPT" valor={num(v.com_cpt)} />
        <Numero rotulo="Sem CPT" valor={num(v.sem_cpt)} />
        <Numero rotulo="Em aberto" valor={num(v.em_aberto)} />
      </section>

      <section aria-label="Taxas e tempos" className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Numero rotulo="Taxa de retificação" valor={num(x.taxas.retificacao, "%")} detalhe="declarações alteradas / entrevistados" />
        <Numero rotulo="Taxa de DLP" valor={num(x.taxas.dlp, "%")} detalhe="entrevistados com DLP confirmada" />
        <Numero rotulo="Taxa de CPT" valor={num(x.taxas.cpt, "%")} detalhe="conclusões com CPT" />
        <Numero rotulo="Taxa de sem contato" valor={num(x.taxas.sem_contato, "%")} detalhe="passaram por Sem contato" />
        <Numero rotulo="Taxa de ausência" valor={num(x.taxas.ausencia, "%")} detalhe="faltas / entrevistas" />
        <Numero rotulo="Cadastro → agendamento" valor={num(x.tempos_dias.cadastro_agendamento, " dias")} detalhe="média" />
        <Numero rotulo="Agendamento → entrevista" valor={num(x.tempos_dias.agendamento_entrevista, " dias")} detalhe="média" />
        <Numero rotulo="Entrevista → assinatura" valor={num(x.tempos_dias.entrevista_assinatura, " dias")} detalhe="média" />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Beneficiários por status</CardTitle></CardHeader>
          <CardContent><Barras itens={x.por_status.map((s) => ({ rotulo: s.status, total: s.total }))} vazio="Nenhum beneficiário no filtro." /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Pendências paradas há mais de {x.dias_parado} dias</CardTitle></CardHeader>
          <CardContent><Barras itens={x.parados_por_status.map((s) => ({ rotulo: s.status, total: s.total }))} vazio="Nenhuma pendência parada." /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Dispensas por motivo</CardTitle></CardHeader>
          <CardContent><Barras itens={x.dispensas_por_motivo.map((s) => ({ rotulo: s.motivo, total: s.total }))} vazio="Nenhuma dispensa." /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>CIDs mais frequentes</CardTitle></CardHeader>
          <CardContent>
            <Barras itens={x.cids.map((c) => ({ rotulo: `${formatarCid(c.codigo)} ${c.descricao}`, total: c.total }))} vazio="Nenhuma DLP confirmada." />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Desempenho por entrevistador</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Entrevistador</TableHead>
                <TableHead className="text-right">Entrevistas</TableHead>
                <TableHead className="text-right">Duração média</TableHead>
                <TableHead className="text-right">Agendamento → entrevista</TableHead>
                <TableHead className="text-right">Pendências</TableHead>
                <TableHead className="text-right">Paradas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {x.entrevistadores.map((e) => (
                <TableRow key={e.nome}>
                  <TableCell>{e.nome}{e.equipe ? <span className="text-muted-foreground"> · {e.equipe}</span> : null}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.entrevistas}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(e.duracao_media_min, " min")}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(e.dias_ate_entrevista, " dias")}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.pendencias}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.parados}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

export default async function PaginaIndicadores({ searchParams }: PageProps<"/indicadores">) {
  await exigirPerfil("gestao");
  const sp = await searchParams;
  const um = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) || undefined;
  };
  const f: Filtros = { de: um("de"), ate: um("ate"), operadora: um("operadora"), entrevistador: um("entrevistador") };
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Indicadores</h1>
        <p className="text-muted-foreground">Filtre por período de vigência, operadora e entrevistador.</p>
      </div>
      <Suspense fallback={<div className="h-20 rounded-lg border" />}>
        <Filtro f={f} />
      </Suspense>
      <Suspense key={JSON.stringify(f)} fallback={<p className="text-sm text-muted-foreground">Calculando...</p>}>
        <Painel f={f} />
      </Suspense>
    </div>
  );
}
