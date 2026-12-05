import { Suspense } from "react";
import Link from "next/link";
import { exigirPerfil, type UsuarioAtual } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { parametroNumero } from "@/lib/dados/parametros";
import { formatarData, formatarDataHora } from "@/lib/formatacao/datas";
import { formatarCpf } from "@/lib/regras/cpf";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { assumir } from "./actions";

const POR_PAGINA = 50;
type Filtros = Record<string, string | undefined>;

function lerFiltros(sp: Record<string, string | string[] | undefined>): Filtros {
  const f: Filtros = {};
  for (const [k, v] of Object.entries(sp)) f[k] = Array.isArray(v) ? v[0] : v;
  return f;
}

function linkPagina(filtros: Filtros, pagina: number) {
  const p = new URLSearchParams(Object.entries({ ...filtros, pagina: String(pagina) }).filter(([, v]) => v) as [string, string][]);
  return `/fila?${p}`;
}

async function Filtros({ filtros, usuario }: { filtros: Filtros; usuario: UsuarioAtual }) {
  const supabase = await criarClienteServidor();
  const [{ data: operadoras }, { data: status }, { data: entrevistadores }] = await Promise.all([
    supabase.from("operadora").select("id, nome").order("nome"),
    supabase.from("status").select("codigo, nome").order("ordem"),
    supabase.from("usuario").select("id, nome, equipe").in("perfil", ["entrevistador", "gestao"]).eq("ativo", true).order("nome"),
  ]);
  return (
    <form className="grid grid-cols-2 gap-3 rounded-lg border p-4 md:grid-cols-4 xl:grid-cols-8" method="get">
      <div className="col-span-2 flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="busca">Nome, CPF ou proposta</label>
        <Input id="busca" name="busca" defaultValue={filtros.busca} />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="vigencia">Vigência</label>
        <Input id="vigencia" name="vigencia" type="date" defaultValue={filtros.vigencia} />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="operadora">Operadora</label>
        <Select id="operadora" name="operadora" defaultValue={filtros.operadora ?? ""}>
          <option value="">Todas</option>
          {operadoras?.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="status">Status</label>
        <Select id="status" name="status" defaultValue={filtros.status ?? "abertos"}>
          <option value="abertos">Em aberto</option>
          <option value="todos">Todos</option>
          {status?.map((s) => <option key={s.codigo} value={s.codigo}>{s.nome}</option>)}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="entrevistador">Entrevistador</label>
        <Select id="entrevistador" name="entrevistador" defaultValue={filtros.entrevistador ?? ""}>
          <option value="">{usuario.perfil === "gestao" ? "Todos" : "Minha fila e equipe"}</option>
          <option value="meus">Só os meus</option>
          <option value="sem">Sem entrevistador</option>
          {entrevistadores?.filter((e) => e.id !== usuario.id).map((e) => (
            <option key={e.id} value={e.id}>{e.nome}{e.equipe ? ` (${e.equipe})` : ""}</option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="prazo">Prazo</label>
        <Select id="prazo" name="prazo" defaultValue={filtros.prazo ?? ""}>
          <option value="">Qualquer</option>
          <option value="parados">Parados além do prazo</option>
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium" htmlFor="triagem">Triagem</label>
        <Select id="triagem" name="triagem" defaultValue={filtros.triagem ?? ""}>
          <option value="">Qualquer</option>
          <option value="sim">Sugere entrevista</option>
          <option value="nao">Não sugere</option>
          <option value="indefinida">Sem declaração</option>
        </Select>
      </div>
      <div className="col-span-2 flex items-end gap-2 md:col-span-4 xl:col-span-8">
        <Button type="submit">Filtrar</Button>
        <Button asChild variant="ghost"><Link href="/fila">Limpar</Link></Button>
      </div>
    </form>
  );
}

async function Resultados({ filtros, usuario }: { filtros: Filtros; usuario: UsuarioAtual }) {
  const supabase = await criarClienteServidor();
  const diasParado = await parametroNumero(supabase, "dias_pendencia_parada", 5);
  const pagina = Math.max(1, Number(filtros.pagina) || 1);

  let q = supabase.from("vw_fila").select("*", { count: "exact" });
  if (filtros.vigencia) q = q.eq("vigencia", filtros.vigencia);
  if (filtros.operadora) q = q.eq("operadora_id", filtros.operadora);
  const st = filtros.status ?? "abertos";
  if (st === "abertos") q = q.eq("status_final", false);
  else if (st !== "todos") q = q.eq("status_codigo", st);
  if (filtros.entrevistador === "meus") q = q.eq("entrevistador_id", usuario.id);
  else if (filtros.entrevistador === "sem") q = q.is("entrevistador_id", null);
  else if (filtros.entrevistador) q = q.eq("entrevistador_id", filtros.entrevistador);
  if (filtros.prazo === "parados") q = q.eq("status_final", false).gt("dias_no_status", diasParado);
  if (filtros.triagem === "sim") q = q.eq("sugere_entrevista", true);
  else if (filtros.triagem === "nao") q = q.eq("sugere_entrevista", false);
  else if (filtros.triagem === "indefinida") q = q.is("sugere_entrevista", null);
  const busca = filtros.busca?.trim();
  if (busca) {
    const digitos = busca.replace(/\D/g, "");
    const termo = busca.replace(/[%,()*]/g, " ");
    q = digitos.length === 11 ? q.eq("cpf", digitos) : q.or(`nome.ilike.%${termo}%,numero_planium.ilike.%${termo}%`);
  }
  const { data, count, error } = await q
    .order("dias_no_status", { ascending: false })
    .order("nome")
    .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);

  if (error) return <p className="text-destructive">Não foi possível carregar a fila.</p>;
  if (!data?.length) return <p className="text-muted-foreground">Nenhum beneficiário encontrado com esses filtros.</p>;
  const total = count ?? data.length;
  const paginas = Math.ceil(total / POR_PAGINA);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {total} beneficiário(s). Destaque para quem está há mais de {diasParado} dias no mesmo status.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Beneficiário</TableHead>
            <TableHead>Proposta</TableHead>
            <TableHead>Vigência</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Dias</TableHead>
            <TableHead>Triagem</TableHead>
            <TableHead>Entrevistador</TableHead>
            <TableHead>Próxima entrevista</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((b) => {
            const parado = !b.status_final && b.dias_no_status > diasParado;
            return (
              <TableRow key={b.id} className={parado ? "bg-amber-50" : undefined}>
                <TableCell>
                  <Link href={`/beneficiarios/${b.id}`} className="font-medium text-primary hover:underline">
                    {b.nome}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {b.tipo === "titular" ? "Titular" : "Dependente"} · {formatarCpf(b.cpf)}
                  </div>
                </TableCell>
                <TableCell>
                  {b.numero_planium}
                  <div className="text-xs text-muted-foreground">{b.operadora}</div>
                </TableCell>
                <TableCell>{formatarData(b.vigencia)}</TableCell>
                <TableCell>
                  <Badge variant={b.status_final ? "secondary" : "default"}>{b.status}</Badge>
                </TableCell>
                <TableCell className="text-right">
                  {parado ? <Badge variant="alerta">{b.dias_no_status}</Badge> : b.dias_no_status}
                </TableCell>
                <TableCell>
                  {b.sugere_entrevista === true && <Badge variant="perigo">Sugere entrevista</Badge>}
                  {b.sugere_entrevista === false && <span className="text-xs text-muted-foreground">Não sugere</span>}
                  {b.sugere_entrevista === null && <span className="text-xs text-muted-foreground">Sem declaração</span>}
                </TableCell>
                <TableCell>{b.entrevistador_nome ?? <span className="text-muted-foreground">Ninguém</span>}</TableCell>
                <TableCell>{formatarDataHora(b.proxima_entrevista)}</TableCell>
                <TableCell className="text-right">
                  {!b.entrevistador_id && !b.status_final && (
                    <form action={assumir}>
                      <input type="hidden" name="beneficiario_id" value={b.id} />
                      <Button size="sm" variant="outline" type="submit">Assumir</Button>
                    </form>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {paginas > 1 && (
        <div className="flex items-center gap-3 text-sm">
          {pagina > 1 && <Link className="text-primary hover:underline" href={linkPagina(filtros, pagina - 1)}>Anterior</Link>}
          <span>Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="text-primary hover:underline" href={linkPagina(filtros, pagina + 1)}>Próxima</Link>}
        </div>
      )}
    </div>
  );
}

export default async function PaginaFila({ searchParams }: PageProps<"/fila">) {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  const filtros = lerFiltros(await searchParams);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Fila de beneficiários</h1>
          <p className="text-muted-foreground">
            {usuario.perfil === "gestao" ? "Toda a operação." : "Seus beneficiários, os da sua equipe e os ainda sem entrevistador."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline"><Link href="/importacao">Importar planilha</Link></Button>
          <Button asChild><Link href="/propostas/nova">Nova proposta</Link></Button>
        </div>
      </div>
      <Suspense fallback={<div className="h-32 rounded-lg border" />}>
        <Filtros filtros={filtros} usuario={usuario} />
      </Suspense>
      <Suspense key={JSON.stringify(filtros)} fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Resultados filtros={filtros} usuario={usuario} />
      </Suspense>
    </div>
  );
}
