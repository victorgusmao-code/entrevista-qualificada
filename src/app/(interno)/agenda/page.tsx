import { Suspense } from "react";
import Link from "next/link";
import { exigirPerfil, type UsuarioAtual } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import {
  dataSaoPaulo,
  formatarData,
  formatarDiaSemana,
  formatarHora,
  hojeSaoPaulo,
  inicioDaSemana,
  intervaloSaoPaulo,
  isoParaLocalSaoPaulo,
  somarDias,
} from "@/lib/formatacao/datas";
import { formatarCpf } from "@/lib/regras/cpf";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAgendar, FormCancelar, FormReenviar, FormRemarcar } from "@/components/agenda/formularios";
import { cn } from "@/lib/utils";

type Params = { visao: "dia" | "semana"; data: string; quem: string; canceladas: boolean };

type Item = {
  id: string;
  canal: string;
  data_agendada: string;
  link_reuniao: string | null;
  cancelada: boolean;
  motivo_cancelamento: string | null;
  entrevistador_id: string;
  beneficiario: { id: string; nome: string };
  entrevistador: { nome: string };
};

function url(p: Params, mudar: Partial<Params>) {
  const n = { ...p, ...mudar };
  const q = new URLSearchParams({ visao: n.visao, data: n.data, quem: n.quem });
  if (n.canceladas) q.set("canceladas", "1");
  return `/agenda?${q}`;
}

function Compromisso({ item, compacto }: { item: Item; compacto?: boolean }) {
  return (
    <details className={cn("group rounded-md border bg-background p-2 text-sm", item.cancelada && "opacity-60")}>
      <summary className="cursor-pointer list-none">
        <span className="font-medium">{formatarHora(item.data_agendada)}</span>{" "}
        <span className={cn(item.cancelada && "line-through")}>{item.beneficiario.nome}</span>
        <div className="text-xs text-muted-foreground">
          {item.canal === "video" ? "Vídeo" : "Ligação"} · {item.entrevistador.nome}
          {item.cancelada ? " · cancelada" : ""}
        </div>
      </summary>
      <div className={cn("mt-3 flex flex-col gap-3", compacto && "text-xs")}>
        <Link className="text-primary hover:underline" href={`/beneficiarios/${item.beneficiario.id}`}>Abrir ficha</Link>
        {item.link_reuniao && !item.cancelada && (
          <a className="text-primary hover:underline" href={item.link_reuniao} target="_blank" rel="noopener noreferrer">Abrir reunião</a>
        )}
        {!item.cancelada && (
          <>
            <FormReenviar entrevistaId={item.id} />
            <FormRemarcar entrevistaId={item.id} beneficiarioId={item.beneficiario.id} dataAtual={isoParaLocalSaoPaulo(item.data_agendada)} canal={item.canal} />
            <FormCancelar entrevistaId={item.id} beneficiarioId={item.beneficiario.id} />
          </>
        )}
      </div>
    </details>
  );
}

async function Calendario({ p, usuario }: { p: Params; usuario: UsuarioAtual }) {
  const supabase = await criarClienteServidor();
  const inicio = p.visao === "semana" ? inicioDaSemana(p.data) : p.data;
  const dias = p.visao === "semana" ? 7 : 1;
  const { de, ate } = intervaloSaoPaulo(inicio, dias);

  let q = supabase
    .from("entrevista")
    .select("id, canal, data_agendada, link_reuniao, cancelada, motivo_cancelamento, entrevistador_id, beneficiario:beneficiario_id(id, nome), entrevistador:entrevistador_id(nome)")
    .gte("data_agendada", de)
    .lt("data_agendada", ate)
    .is("fim", null)
    .order("data_agendada");
  if (!p.canceladas) q = q.eq("cancelada", false);
  if (p.quem === "meus") q = q.eq("entrevistador_id", usuario.id);
  else if (/^[0-9a-f-]{36}$/i.test(p.quem)) q = q.eq("entrevistador_id", p.quem);
  const { data, error } = await q.returns<Item[]>();
  if (error) return <p className="text-destructive">Não foi possível carregar a agenda.</p>;

  const porDia = new Map<string, Item[]>();
  for (const item of data ?? []) {
    const d = dataSaoPaulo(item.data_agendada);
    porDia.set(d, [...(porDia.get(d) ?? []), item]);
  }
  const hoje = hojeSaoPaulo();
  const listaDias = Array.from({ length: dias }, (_, i) => somarDias(inicio, i));

  if (p.visao === "dia") {
    const itens = porDia.get(p.data) ?? [];
    return itens.length ? (
      <div className="flex max-w-2xl flex-col gap-2">{itens.map((i) => <Compromisso key={i.id} item={i} />)}</div>
    ) : (
      <p className="text-muted-foreground">Nenhuma entrevista neste dia.</p>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
      {listaDias.map((d) => (
        <div key={d} className={cn("flex min-h-40 flex-col gap-2 rounded-lg border bg-muted/30 p-2", d === hoje && "border-primary")}>
          <Link href={url(p, { visao: "dia", data: d })} className={cn("text-sm font-medium capitalize hover:underline", d === hoje && "text-primary")}>
            {formatarDiaSemana(d)}
          </Link>
          {(porDia.get(d) ?? []).map((i) => <Compromisso key={i.id} item={i} compacto />)}
        </div>
      ))}
    </div>
  );
}

async function NovoAgendamento({ usuario, data }: { usuario: UsuarioAtual; data: string }) {
  const supabase = await criarClienteServidor();
  const [{ data: pendentes }, { data: entrevistadores }] = await Promise.all([
    supabase
      .from("vw_fila")
      .select("id, nome, cpf")
      .in("status_codigo", ["aguardando_contato", "sem_contato", "reagendada_ausente"])
      .is("proxima_entrevista", null)
      .order("nome")
      .limit(500),
    usuario.perfil === "gestao"
      ? supabase.from("usuario").select("id, nome").in("perfil", ["entrevistador", "gestao"]).eq("ativo", true).neq("id", usuario.id).order("nome")
      : Promise.resolve({ data: null }),
  ]);
  return (
    <FormAgendar
      pendentes={(pendentes ?? []).map((b) => ({ id: b.id, rotulo: `${b.nome} — ${formatarCpf(b.cpf)}` }))}
      entrevistadores={entrevistadores ?? undefined}
      dataInicial={`${data}T09:00`}
    />
  );
}

async function FiltroQuem({ p, usuario }: { p: Params; usuario: UsuarioAtual }) {
  const supabase = await criarClienteServidor();
  const { data: pessoas } = await supabase.from("usuario").select("id, nome, equipe").in("perfil", ["entrevistador", "gestao"]).eq("ativo", true).order("nome");
  const visiveis = usuario.perfil === "gestao" ? pessoas : pessoas?.filter((x) => x.equipe && x.equipe === usuario.equipe);
  return (
    <form method="get" className="flex items-center gap-2">
      <input type="hidden" name="visao" value={p.visao} />
      <input type="hidden" name="data" value={p.data} />
      <Select name="quem" defaultValue={p.quem} aria-label="De quem" className="w-56">
        <option value="meus">Minha agenda</option>
        <option value="equipe">{usuario.perfil === "gestao" ? "Todos" : "Minha equipe"}</option>
        {visiveis?.filter((x) => x.id !== usuario.id).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
      </Select>
      <label className="flex items-center gap-1.5 text-sm">
        <input type="checkbox" name="canceladas" value="1" defaultChecked={p.canceladas} /> Canceladas
      </label>
      <Button type="submit" variant="outline" size="sm">Aplicar</Button>
    </form>
  );
}

export default async function PaginaAgenda({ searchParams }: PageProps<"/agenda">) {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  const sp = await searchParams;
  const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const data = /^\d{4}-\d{2}-\d{2}$/.test(um(sp.data) ?? "") ? um(sp.data)! : hojeSaoPaulo();
  const p: Params = {
    visao: um(sp.visao) === "dia" ? "dia" : "semana",
    data,
    quem: um(sp.quem) ?? (usuario.perfil === "gestao" ? "equipe" : "meus"),
    canceladas: um(sp.canceladas) === "1",
  };
  const passo = p.visao === "semana" ? 7 : 1;
  const titulo = p.visao === "semana" ? `Semana de ${formatarData(inicioDaSemana(p.data))}` : formatarDiaSemana(p.data);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Agenda</h1>
          <p className="capitalize text-muted-foreground">{titulo}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm"><Link href={url(p, { data: somarDias(p.data, -passo) })}>Anterior</Link></Button>
          <Button asChild variant="outline" size="sm"><Link href={url(p, { data: hojeSaoPaulo() })}>Hoje</Link></Button>
          <Button asChild variant="outline" size="sm"><Link href={url(p, { data: somarDias(p.data, passo) })}>Próxima</Link></Button>
          <Badge variant={p.visao === "dia" ? "default" : "secondary"}><Link href={url(p, { visao: "dia" })}>Dia</Link></Badge>
          <Badge variant={p.visao === "semana" ? "default" : "secondary"}><Link href={url(p, { visao: "semana" })}>Semana</Link></Badge>
        </div>
      </div>
      <Suspense fallback={null}>
        <FiltroQuem p={p} usuario={usuario} />
      </Suspense>
      <Suspense key={JSON.stringify(p)} fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        <Calendario p={p} usuario={usuario} />
      </Suspense>
      <Card className="max-w-2xl">
        <CardHeader><CardTitle>Novo agendamento</CardTitle></CardHeader>
        <CardContent>
          <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
            <NovoAgendamento usuario={usuario} data={p.data} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}
