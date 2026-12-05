import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { formatarDataHora } from "@/lib/formatacao/datas";
import { formatarCid } from "@/lib/termo/montar";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormConcluir, FormEnvioAssinatura, FormIniciar, FormRetificacao, FormTermo, Roteiro } from "./componentes";

type Pergunta = { id: string; texto: string; tipo: string };
type Dlp = { descricao: string; cid10: string | null; confirmada: boolean };
type Declaracao = {
  id: string;
  numero_versao: number;
  respostas: Record<string, string>;
  anexo_path: string | null;
  bloqueada: boolean;
  criado_em: string;
  modelo: { perguntas: Pergunta[] };
  dlp: Dlp[];
  alteracao_declaracao: {
    id: string;
    pergunta: string;
    valor_anterior: string | null;
    valor_novo: string | null;
    motivo: string;
    minuto_gravacao: string | null;
    data_hora: string;
    autor: { nome: string } | null;
  }[];
};

const SITUACAO_ENVIO: Record<string, string> = {
  enviada: "link enviado",
  codigo_confirmado: "código confirmado",
  assinada: "assinado",
  cancelada: "cancelado",
  expirada: "vencido",
};

const STATUS_RETIFICAVEIS = ["em_retificacao", "aguardando_assinatura"];

function resposta(p: Pergunta | undefined, v: string | undefined) {
  if (!v) return "—";
  if (p?.tipo === "sim_nao") return v === "sim" ? "Sim" : v === "nao" ? "Não" : v;
  return v;
}

async function Tela({ id }: { id: string }) {
  const supabase = await criarClienteServidor();
  const { data: b } = await supabase
    .from("beneficiario")
    .select("id, nome, status:status_id(codigo, nome), proposta:proposta_id(numero_planium, operadora_id, operadora:operadora_id(nome))")
    .eq("id", id)
    .maybeSingle<{
      id: string;
      nome: string;
      status: { codigo: string; nome: string };
      proposta: { numero_planium: string; operadora_id: string; operadora: { nome: string } };
    }>();
  if (!b) notFound();

  const [{ data: decls }, { data: entrevistas }, { data: roteiro }, { data: termos }, { data: envios }, { data: contato }] = await Promise.all([
    supabase
      .from("declaracao")
      .select(
        "id, numero_versao, respostas, anexo_path, bloqueada, criado_em, modelo:modelo_id(perguntas), dlp(descricao, cid10, confirmada), " +
          "alteracao_declaracao(id, pergunta, valor_anterior, valor_novo, motivo, minuto_gravacao, data_hora, autor:autor_id(nome))",
      )
      .eq("beneficiario_id", id)
      .order("numero_versao")
      .returns<Declaracao[]>(),
    supabase
      .from("entrevista")
      .select("id, canal, data_agendada, inicio, fim, cancelada, link_reuniao, gravacao_path, detalhamento")
      .eq("beneficiario_id", id)
      .eq("cancelada", false)
      .order("data_agendada", { ascending: false }),
    supabase.from("roteiro").select("itens").eq("operadora_id", b.proposta.operadora_id).eq("ativo", true).order("versao", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("termo_cpt").select("id, declaracao_id, criado_em, bloqueado").eq("beneficiario_id", id).order("criado_em", { ascending: false }),
    supabase
      .from("assinatura")
      .select("id, status, email_usado, troca_email, observacao_troca, enviado_em, expira_em, data_hora, hash, pdf_assinado_path, enviado:enviado_por(nome)")
      .eq("beneficiario_id", id)
      .order("enviado_em", { ascending: false }),
    supabase.rpc("contato_convite", { p_beneficiario: id }).maybeSingle<{ email: string | null }>(),
  ]);

  if (!decls || decls.length === 0) {
    const semEscopo = decls === null || entrevistas === null;
    return (
      <div className="flex flex-col gap-4">
        <Link href={`/beneficiarios/${id}`} className="text-sm text-primary hover:underline">← Ficha do beneficiário</Link>
        <Alert>{semEscopo ? "Beneficiário fora do seu escopo." : "Registre a declaração original na ficha antes da entrevista."}</Alert>
      </div>
    );
  }
  await supabase.rpc("registrar_auditoria", { p_acao: "visualizar", p_entidade: "entrevista", p_registro_id: id });

  const original = decls[0];
  const atual = decls[decls.length - 1];
  const perguntas = atual.modelo?.perguntas ?? [];
  const porId = new Map(perguntas.map((p) => [p.id, p]));
  const ativa = entrevistas?.find((e) => !e.fim);
  const realizada = entrevistas?.find((e) => e.fim);
  const emChamada = b.status.codigo === "agendada" && ativa?.inicio;
  const podeRetificar = !atual.bloqueada && (STATUS_RETIFICAVEIS.includes(b.status.codigo) || Boolean(emChamada));
  const termoAtual = termos?.find((t) => t.declaracao_id === atual.id);
  const temConfirmada = atual.dlp.some((d) => d.confirmada);
  const assinada = envios?.find((a) => a.status === "assinada");
  const ativo = envios?.find((a) => a.status === "enviada" || a.status === "codigo_confirmado");
  const podeEnviar = !atual.bloqueada && ["em_retificacao", "aguardando_assinatura"].includes(b.status.codigo);
  const pendenciaEnvio =
    Object.keys(atual.respostas).length === 0
      ? "Registre as respostas da declaração na retificação antes de enviar."
      : atual.dlp.some((d) => !d.confirmada)
        ? "Há DLP a confirmar: escolha o CID-10 ou remova antes de enviar."
        : temConfirmada && !termoAtual
          ? "Gere o Termo de CPT antes de enviar."
          : null;
  const alteracoes = decls
    .flatMap((d) => d.alteracao_declaracao.map((a) => ({ ...a, versao: d.numero_versao })))
    .sort((x, y) => y.data_hora.localeCompare(x.data_hora));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href={`/beneficiarios/${id}`} className="text-sm text-primary hover:underline">← Ficha do beneficiário</Link>
          <h1 className="text-2xl font-semibold">Entrevista · {b.nome}</h1>
          <p className="text-muted-foreground">Proposta {b.proposta.numero_planium} · {b.proposta.operadora.nome}</p>
        </div>
        <Badge className="text-sm">{b.status.nome}</Badge>
      </div>

      <Card>
        <CardHeader><CardTitle>Chamada</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {ativa ? (
            <>
              <p className="text-sm">
                Agendada para {formatarDataHora(ativa.data_agendada)} · {ativa.canal === "video" ? "Vídeo" : "Ligação"}
                {ativa.inicio ? ` · iniciada em ${formatarDataHora(ativa.inicio)}` : ""}
              </p>
              <div className="flex flex-wrap items-start gap-3">
                {ativa.link_reuniao && (
                  <a className={buttonVariants({ variant: "outline" })} href={ativa.link_reuniao} target="_blank" rel="noopener noreferrer">
                    Abrir no Google Meet
                  </a>
                )}
                {!ativa.inicio && <FormIniciar beneficiarioId={id} entrevistaId={ativa.id} />}
              </div>
              {ativa.inicio && (
                <div className="max-w-2xl">
                  <FormConcluir beneficiarioId={id} entrevistaId={ativa.id} detalhamento={ativa.detalhamento ?? ""} />
                </div>
              )}
            </>
          ) : realizada ? (
            <div className="flex flex-col gap-2 text-sm">
              <p>Realizada em {formatarDataHora(realizada.inicio)} a {formatarDataHora(realizada.fim)}.</p>
              <a className="text-primary hover:underline" href={`/beneficiarios/${id}/gravacao/${realizada.id}`} target="_blank" rel="noopener">
                Ouvir ou assistir a gravação
              </a>
              {realizada.detalhamento && <p className="whitespace-pre-wrap text-muted-foreground">{realizada.detalhamento}</p>}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhuma entrevista ativa. Agende na ficha do beneficiário.</p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <Card className="h-fit lg:sticky lg:top-4">
          <CardHeader><CardTitle>Roteiro</CardTitle></CardHeader>
          <CardContent>
            {roteiro ? <Roteiro itens={roteiro.itens as string[]} /> : <p className="text-sm text-muted-foreground">Sem roteiro ativo para a operadora.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Declaração de saúde e retificação</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4">
            {original.anexo_path && Object.keys(original.respostas).length === 0 && (
              <Alert>
                A original foi anexada em PDF.{" "}
                <a className="text-primary hover:underline" href={`/beneficiarios/${id}/declaracao-original`} target="_blank" rel="noopener">Abrir PDF</a>
              </Alert>
            )}
            {podeRetificar ? (
              <FormRetificacao
                beneficiarioId={id}
                perguntas={perguntas}
                original={original.respostas}
                atual={atual.respostas}
                dlpsAtuais={atual.dlp.map((d) => ({ descricao: d.descricao, cid10: d.cid10, confirmada: d.confirmada }))}
                versaoAtual={atual.numero_versao}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {atual.bloqueada
                  ? "Declaração assinada: não pode mais ser alterada."
                  : b.status.codigo === "agendada"
                    ? "Inicie a entrevista para retificar durante a chamada."
                    : "A retificação fica disponível durante e depois da entrevista, até a assinatura."}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Comparativo: original × versão {atual.numero_versao}</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Pergunta</TableHead>
                <TableHead>Original</TableHead>
                <TableHead>Versão {atual.numero_versao}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {perguntas.map((p, i) => {
                const mudou = (original.respostas[p.id] ?? "") !== (atual.respostas[p.id] ?? "");
                return (
                  <TableRow key={p.id} className={mudou ? "bg-amber-50" : ""}>
                    <TableCell>{i + 1}. {p.texto}</TableCell>
                    <TableCell>{resposta(p, original.respostas[p.id])}</TableCell>
                    <TableCell className={mudou ? "font-medium" : ""}>{resposta(p, atual.respostas[p.id])}</TableCell>
                  </TableRow>
                );
              })}
              <TableRow>
                <TableCell>DLP</TableCell>
                <TableCell>{original.dlp.map((d) => `${d.descricao}${d.cid10 ? ` (${formatarCid(d.cid10)})` : ""}`).join("; ") || "—"}</TableCell>
                <TableCell>
                  {atual.dlp.map((d) => `${d.descricao}${d.cid10 ? ` (${formatarCid(d.cid10)})` : ""}${d.confirmada ? "" : " a confirmar"}`).join("; ") || "—"}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Assinatura do beneficiário</CardTitle></CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <div className="flex flex-col gap-3 text-sm">
            {assinada ? (
              <>
                <p className="font-medium">Assinado em {formatarDataHora(assinada.data_hora)} por e-mail enviado a {assinada.email_usado}.</p>
                <p className="break-all text-xs text-muted-foreground">SHA-256 do PDF assinado: {assinada.hash}</p>
                <div className="flex flex-wrap gap-3">
                  <a className={buttonVariants({ variant: "outline" })} href={`/beneficiarios/${id}/assinado`} target="_blank" rel="noopener">PDF assinado</a>
                  <a className={buttonVariants({ variant: "outline" })} href={`/beneficiarios/${id}/dossie`} target="_blank" rel="noopener">Baixar dossiê</a>
                </div>
              </>
            ) : (
              <>
                <p className="text-muted-foreground">O beneficiário vê só a declaração na versão {atual.numero_versao}{temConfirmada ? " e o Termo de CPT" : ""}, sem o comparativo.</p>
                <a className="text-primary hover:underline" href={`/beneficiarios/${id}/previa-declaracao`} target="_blank" rel="noopener">
                  Prévia da declaração que será assinada
                </a>
                {termoAtual && (
                  <a className="text-primary hover:underline" href={`/beneficiarios/${id}/termo/${termoAtual.id}`} target="_blank" rel="noopener">
                    Prévia do Termo de CPT
                  </a>
                )}
              </>
            )}
            {envios && envios.length > 0 && (
              <ul className="flex flex-col gap-1">
                {envios.map((a) => (
                  <li key={a.id} className="text-muted-foreground">
                    {formatarDataHora(a.enviado_em)} · {a.email_usado}
                    {a.troca_email ? ` (e-mail trocado: ${a.observacao_troca})` : ""} · {SITUACAO_ENVIO[a.status] ?? a.status}
                    {a.status === "enviada" || a.status === "codigo_confirmado" ? ` até ${formatarDataHora(a.expira_em)}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            {podeEnviar &&
              (pendenciaEnvio ? (
                <Alert>{pendenciaEnvio}</Alert>
              ) : (
                <FormEnvioAssinatura beneficiarioId={id} emailProposta={contato?.email ?? ""} reenvio={Boolean(ativo)} />
              ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Histórico de alterações</CardTitle></CardHeader>
          <CardContent>
            {alteracoes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma alteração registrada.</p>
            ) : (
              <ul className="flex flex-col gap-3 text-sm">
                {alteracoes.map((a) => {
                  const [pid, ...texto] = a.pergunta.split(" · ");
                  const p = porId.get(pid);
                  return (
                    <li key={a.id}>
                      <div className="text-muted-foreground">
                        {formatarDataHora(a.data_hora)} · versão {a.versao} · {a.autor?.nome}
                        {a.minuto_gravacao ? ` · minuto ${a.minuto_gravacao}` : ""}
                      </div>
                      <div>
                        <span className="font-medium">{p ? p.texto : texto.join(" · ") || a.pergunta}</span>: {resposta(p, a.valor_anterior ?? undefined)} → {resposta(p, a.valor_novo ?? undefined)}
                      </div>
                      <div className="text-muted-foreground">Motivo: {a.motivo}</div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Termo de CPT</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {termos?.map((t) => {
              const v = decls.find((d) => d.id === t.declaracao_id)?.numero_versao;
              return (
                <p key={t.id}>
                  <a className="text-primary hover:underline" href={`/beneficiarios/${id}/termo/${t.id}`} target="_blank" rel="noopener">
                    Termo da versão {v}
                  </a>{" "}
                  · gerado em {formatarDataHora(t.criado_em)}
                  {t.declaracao_id !== atual.id ? " · substituído por retificação posterior" : ""}
                  {t.bloqueado ? " · assinado" : ""}
                </p>
              );
            })}
            {termoAtual ? null : temConfirmada ? (
              podeRetificar ? (
                <FormTermo beneficiarioId={id} />
              ) : null
            ) : (
              <p className="text-muted-foreground">Sem DLP confirmada na versão atual: não há Termo de CPT a gerar.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default async function PaginaEntrevista({ params }: PageProps<"/beneficiarios/[id]/entrevista">) {
  await exigirPerfil("entrevistador", "gestao");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
      <Tela id={id} />
    </Suspense>
  );
}
