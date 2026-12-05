import { Suspense } from "react";
import Link from "next/link";
import { exigirPerfil, type UsuarioAtual } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { formatarDataHora, formatarHora, hojeSaoPaulo, intervaloSaoPaulo } from "@/lib/formatacao/datas";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { marcarLidas } from "./actions";

const TIPO: Record<string, string> = {
  assinatura_concluida: "Assinatura concluída",
  agendamento_do_dia: "Agendamento do dia",
  outro: "Aviso",
};

async function AgendaDeHoje({ usuario }: { usuario: UsuarioAtual }) {
  const supabase = await criarClienteServidor();
  const { de, ate } = intervaloSaoPaulo(hojeSaoPaulo(), 1);
  const { data } = await supabase
    .from("entrevista")
    .select("id, canal, data_agendada, link_reuniao, beneficiario:beneficiario_id(id, nome)")
    .eq("entrevistador_id", usuario.id)
    .eq("cancelada", false)
    .is("fim", null)
    .gte("data_agendada", de)
    .lt("data_agendada", ate)
    .order("data_agendada")
    .returns<{ id: string; canal: string; data_agendada: string; link_reuniao: string | null; beneficiario: { id: string; nome: string } }[]>();
  if (!data?.length) return <p className="text-sm text-muted-foreground">Nenhuma entrevista sua hoje.</p>;
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {data.map((e) => (
        <li key={e.id} className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{formatarHora(e.data_agendada)}</span>
          <Link className="text-primary hover:underline" href={`/beneficiarios/${e.beneficiario.id}`}>{e.beneficiario.nome}</Link>
          <span className="text-muted-foreground">{e.canal === "video" ? "Vídeo" : "Ligação"}</span>
          {e.link_reuniao && (
            <a className="text-primary hover:underline" href={e.link_reuniao} target="_blank" rel="noopener noreferrer">Abrir reunião</a>
          )}
        </li>
      ))}
    </ul>
  );
}

async function Alertas({ usuario }: { usuario: UsuarioAtual }) {
  const supabase = await criarClienteServidor();
  const { data } = await supabase
    .from("notificacao")
    .select("id, tipo, lida, criado_em, beneficiario:beneficiario_id(id, nome)")
    .eq("usuario_id", usuario.id)
    .order("lida")
    .order("criado_em", { ascending: false })
    .limit(50)
    .returns<{ id: string; tipo: string; lida: boolean; criado_em: string; beneficiario: { id: string; nome: string } | null }[]>();
  if (!data?.length) return <p className="text-sm text-muted-foreground">Nenhum alerta.</p>;
  return (
    <div className="flex flex-col gap-3">
      {data.some((n) => !n.lida) && (
        <form action={marcarLidas}>
          <Button type="submit" variant="outline" size="sm">Marcar todas como lidas</Button>
        </form>
      )}
      <ul className="flex flex-col gap-2 text-sm">
        {data.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center gap-2">
            {!n.lida && <Badge>Novo</Badge>}
            <span>{TIPO[n.tipo] ?? n.tipo}</span>
            {n.beneficiario && (
              <Link className="text-primary hover:underline" href={`/beneficiarios/${n.beneficiario.id}`}>{n.beneficiario.nome}</Link>
            )}
            <span className="text-muted-foreground">{formatarDataHora(n.criado_em)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function PaginaNotificacoes() {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-semibold">Notificações</h1>
      <Card>
        <CardHeader><CardTitle>Suas entrevistas de hoje</CardTitle></CardHeader>
        <CardContent>
          <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
            <AgendaDeHoje usuario={usuario} />
          </Suspense>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Alertas</CardTitle></CardHeader>
        <CardContent>
          <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
            <Alertas usuario={usuario} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}
