import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirPerfil, type UsuarioAtual } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { formatarData, formatarDataHora } from "@/lib/formatacao/datas";
import { formatarCpf } from "@/lib/regras/cpf";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { atribuirEntrevistador } from "./actions";
import { FormularioAnexarDeclaracao, FormularioDigitarDeclaracao, FormularioStatus } from "./formularios";
import { FormAgendar, FormCancelar, FormDispensa, FormReenviar, FormRemarcar, FormTentativa } from "@/components/agenda/formularios";
import { isoParaLocalSaoPaulo } from "@/lib/formatacao/datas";

type Pergunta = { id: string; texto: string; tipo: string };
const nomeDe = (v: unknown) => (v as { nome?: string } | null)?.nome ?? "";
const SITUACAO_ENVIO: Record<string, string> = {
  enviada: "link enviado",
  codigo_confirmado: "código confirmado",
  assinada: "assinado",
  cancelada: "cancelado",
  expirada: "vencido",
};
const RESULTADO: Record<string, string> = {
  sucesso: "Sucesso",
  sem_resposta: "Sem resposta",
  numero_invalido: "Número inválido",
  recusou: "Recusou",
  outro: "Outro",
};

function Dado({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="text-sm">{valor || "—"}</dd>
    </div>
  );
}

function Vazio({ texto }: { texto: string }) {
  return <p className="text-sm text-muted-foreground">{texto}</p>;
}

function formatarResposta(v: string | undefined) {
  if (v === "sim") return "Sim";
  if (v === "nao") return "Não";
  return v || "—";
}

async function Ficha({ id, usuario, cadastrado }: { id: string; usuario: UsuarioAtual; cadastrado: boolean }) {
  const supabase = await criarClienteServidor();
  const { data: b } = await supabase
    .from("beneficiario")
    .select(
      "id, nome, tipo, cpf, data_nascimento, email, telefone, sugere_entrevista, status_desde, entrevistador_id, criado_em, " +
        "status:status_id(codigo, nome, final), entrevistador:entrevistador_id(nome, equipe), " +
        "proposta:proposta_id(id, numero_planium, vigencia, vendedor, corretora, origem, operadora:operadora_id(id, nome))",
    )
    .eq("id", id)
    .maybeSingle<{
      id: string;
      nome: string;
      tipo: string;
      cpf: string;
      data_nascimento: string;
      email: string | null;
      telefone: string | null;
      sugere_entrevista: boolean | null;
      status_desde: string;
      entrevistador_id: string | null;
      status: { codigo: string; nome: string; final: boolean };
      entrevistador: { nome: string; equipe: string | null } | null;
      proposta: {
        id: string;
        numero_planium: string;
        vigencia: string;
        vendedor: string | null;
        corretora: string | null;
        origem: string;
        operadora: { id: string; nome: string };
      };
    }>();
  if (!b) notFound();

  // Dados de saúde: o RLS devolve vazio se o beneficiário estiver fora do escopo
  const [
    { data: outros },
    { data: historico },
    { data: tentativas },
    { data: entrevistas },
    { data: declaracoes },
    { data: termos },
    { data: assinaturas },
    { data: destinos },
    { data: regras },
    { data: motivos },
    { data: entrevistadores },
  ] = await Promise.all([
    supabase.from("beneficiario").select("id, nome, tipo").eq("proposta_id", b.proposta.id).neq("id", id).order("tipo", { ascending: false }),
    supabase
      .from("historico_status")
      .select("id, data_hora, justificativa, anterior:status_anterior_id(nome), novo:status_novo_id(nome), autor:autor_id(nome)")
      .eq("beneficiario_id", id)
      .order("data_hora", { ascending: false }),
    supabase.from("tentativa_contato").select("id, canal, data_hora, resultado, motivo, autor:autor_id(nome)").eq("beneficiario_id", id).order("data_hora", { ascending: false }),
    supabase.from("entrevista").select("id, canal, data_agendada, inicio, fim, cancelada, motivo_cancelamento, link_reuniao, gravacao_path, entrevistador:entrevistador_id(nome)").eq("beneficiario_id", id).order("data_agendada", { ascending: false }),
    supabase
      .from("declaracao")
      .select("id, numero_versao, origem, respostas, anexo_path, criado_em, bloqueada, autor:criado_por(nome), modelo:modelo_id(perguntas)")
      .eq("beneficiario_id", id)
      .order("numero_versao"),
    supabase.from("termo_cpt").select("id, criado_em, bloqueado").eq("beneficiario_id", id).order("criado_em", { ascending: false }),
    supabase.from("assinatura").select("id, status, email_usado, enviado_em, data_hora").eq("beneficiario_id", id).order("enviado_em", { ascending: false }),
    supabase.rpc("destinos_status", { p_beneficiario: id }),
    supabase.rpc("regras_triagem_atendidas", { p_beneficiario: id }),
    supabase.from("motivo_dispensa").select("id, nome").eq("ativo", true).order("nome"),
    usuario.perfil === "gestao"
      ? supabase.from("usuario").select("id, nome, equipe").in("perfil", ["entrevistador", "gestao"]).eq("ativo", true).order("nome")
      : Promise.resolve({ data: null }),
  ]);

  const noEscopo = declaracoes !== null && historico !== null && (historico.length > 0 || usuario.perfil === "gestao");
  if (noEscopo) {
    await supabase.rpc("registrar_auditoria", { p_acao: "visualizar", p_entidade: "beneficiario", p_registro_id: id });
  }

  const original = declaracoes?.find((d) => d.numero_versao === 1);
  const ativa = entrevistas?.find((e) => !e.cancelada && !e.fim);
  const podeAgendar = !ativa && ["aguardando_contato", "sem_contato", "reagendada_ausente"].includes(b.status.codigo);
  const podeDispensar = ["aguardando_contato", "sem_contato"].includes(b.status.codigo);
  const CANCELAMENTO: Record<string, string> = { faltou: "faltou", pediu_nova_data: "pediu nova data", cancelada_equipe: "cancelada pela equipe" };
  const { data: modeloAtivo } = original
    ? { data: null }
    : await supabase
        .from("modelo_declaracao")
        .select("perguntas")
        .eq("operadora_id", b.proposta.operadora.id)
        .eq("ativo", true)
        .order("versao", { ascending: false })
        .limit(1)
        .maybeSingle();

  return (
    <div className="flex flex-col gap-6">
      {cadastrado && <Alert>Proposta cadastrada. Todos os beneficiários entraram em &quot;Aguardando contato&quot;.</Alert>}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/fila" className="text-sm text-primary hover:underline">← Fila</Link>
          <h1 className="text-2xl font-semibold">{b.nome}</h1>
          <p className="text-muted-foreground">
            {b.tipo === "titular" ? "Titular" : "Dependente"} · Proposta {b.proposta.numero_planium} · {b.proposta.operadora.nome}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <Badge variant={b.status.final ? "secondary" : "default"} className="text-sm">{b.status.nome}</Badge>
          <span className="text-xs text-muted-foreground">desde {formatarDataHora(b.status_desde)}</span>
          {b.sugere_entrevista === true && <Badge variant="perigo">Triagem sugere entrevista</Badge>}
          {b.sugere_entrevista === false && <Badge variant="secondary">Triagem não sugere entrevista</Badge>}
        </div>
      </div>

      {!noEscopo && (
        <Alert>Este beneficiário é de outra equipe. Você vê só os dados cadastrais.</Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Dados cadastrais</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
              <Dado rotulo="CPF" valor={formatarCpf(b.cpf)} />
              <Dado rotulo="Data de nascimento" valor={formatarData(b.data_nascimento)} />
              <Dado rotulo="E-mail" valor={b.email} />
              <Dado rotulo="Celular" valor={b.telefone} />
              <Dado rotulo="Vigência" valor={formatarData(b.proposta.vigencia)} />
              <Dado rotulo="Origem" valor={b.proposta.origem === "importacao" ? "Importação" : "Cadastro manual"} />
              <Dado rotulo="Vendedor" valor={b.proposta.vendedor} />
              <Dado rotulo="Corretora" valor={b.proposta.corretora} />
              <Dado
                rotulo="Outros beneficiários da proposta"
                valor={
                  outros?.length ? (
                    <ul>
                      {outros.map((o) => (
                        <li key={o.id}>
                          <Link className="text-primary hover:underline" href={`/beneficiarios/${o.id}`}>{o.nome}</Link>{" "}
                          <span className="text-muted-foreground">({o.tipo === "titular" ? "titular" : "dependente"})</span>
                        </li>
                      ))}
                    </ul>
                  ) : null
                }
              />
            </dl>
            {regras && regras.length > 0 && (
              <p className="mt-4 text-sm">
                <span className="font-medium">Regras de triagem atendidas:</span> {regras.join("; ")}
              </p>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader><CardTitle>Entrevistador</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="text-sm">
                {b.entrevistador ? `${b.entrevistador.nome}${b.entrevistador.equipe ? ` (${b.entrevistador.equipe})` : ""}` : "Ninguém atribuído"}
              </p>
              {usuario.perfil === "gestao" && entrevistadores ? (
                <form action={atribuirEntrevistador} className="flex gap-2">
                  <input type="hidden" name="beneficiario_id" value={b.id} />
                  <Select name="entrevistador_id" defaultValue={b.entrevistador_id ?? ""} aria-label="Atribuir a">
                    <option value="">Ninguém</option>
                    {entrevistadores.map((e) => (
                      <option key={e.id} value={e.id}>{e.nome}{e.equipe ? ` (${e.equipe})` : ""}</option>
                    ))}
                  </Select>
                  <Button type="submit" variant="outline">Atribuir</Button>
                </form>
              ) : (
                !b.entrevistador_id && !b.status.final && (
                  <form action={atribuirEntrevistador}>
                    <input type="hidden" name="beneficiario_id" value={b.id} />
                    <Button type="submit" variant="outline">Assumir</Button>
                  </form>
                )
              )}
            </CardContent>
          </Card>

          {noEscopo && destinos && destinos.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Status</CardTitle></CardHeader>
              <CardContent>
                <FormularioStatus beneficiarioId={b.id} destinos={destinos} />
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {noEscopo && !b.status.final && (
        <Card>
          <CardHeader><CardTitle>Contato e agendamento</CardTitle></CardHeader>
          <CardContent className="grid gap-8 lg:grid-cols-3">
            <div className="flex flex-col gap-2">
              <h3 className="font-medium">Registrar tentativa de contato</h3>
              <FormTentativa beneficiarioId={b.id} />
            </div>
            <div className="flex flex-col gap-2">
              {ativa ? (
                <>
                  <h3 className="font-medium">Entrevista agendada</h3>
                  <p className="text-sm">
                    {formatarDataHora(ativa.data_agendada)} · {ativa.canal === "video" ? "Vídeo" : "Ligação"} · {nomeDe(ativa.entrevistador)}
                  </p>
                  {ativa.link_reuniao && (
                    <a className="text-sm text-primary hover:underline" href={ativa.link_reuniao} target="_blank" rel="noopener noreferrer">
                      Abrir reunião
                    </a>
                  )}
                  <Link className={buttonVariants({ size: "sm" })} href={`/beneficiarios/${b.id}/entrevista`}>
                    Ir para a tela da entrevista
                  </Link>
                  <FormReenviar entrevistaId={ativa.id} />
                  <FormRemarcar entrevistaId={ativa.id} beneficiarioId={b.id} dataAtual={isoParaLocalSaoPaulo(ativa.data_agendada)} canal={ativa.canal} />
                </>
              ) : podeAgendar ? (
                <>
                  <h3 className="font-medium">Agendar entrevista</h3>
                  <FormAgendar beneficiarioId={b.id} entrevistadores={entrevistadores ?? undefined} />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Sem agendamento a fazer neste status.</p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              {ativa && (
                <>
                  <h3 className="font-medium">Ausência ou cancelamento</h3>
                  <FormCancelar entrevistaId={ativa.id} beneficiarioId={b.id} />
                </>
              )}
              {podeDispensar && motivos && (
                <>
                  <h3 className="font-medium">Dispensar entrevista</h3>
                  <FormDispensa beneficiarioId={b.id} motivos={motivos} />
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {noEscopo && (
        <>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4">
              <CardTitle>Declaração de saúde</CardTitle>
              {original && (
                <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={`/beneficiarios/${b.id}/entrevista`}>
                  Entrevista e retificação
                </Link>
              )}
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {!original ? (
                modeloAtivo ? (
                  <div className="grid gap-6 lg:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <h3 className="font-medium">Digitar a declaração original</h3>
                      <FormularioDigitarDeclaracao beneficiarioId={b.id} perguntas={(modeloAtivo.perguntas as Pergunta[]) ?? []} />
                    </div>
                    <div className="flex flex-col gap-2">
                      <h3 className="font-medium">Ou anexar o PDF da declaração original</h3>
                      <FormularioAnexarDeclaracao beneficiarioId={b.id} />
                    </div>
                  </div>
                ) : (
                  <Vazio texto="A operadora não tem modelo de declaração ativo." />
                )
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Versão</TableHead>
                        <TableHead>Origem</TableHead>
                        <TableHead>Registrada em</TableHead>
                        <TableHead>Por</TableHead>
                        <TableHead>Situação</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {declaracoes!.map((d) => (
                        <TableRow key={d.id}>
                          <TableCell>{d.numero_versao}</TableCell>
                          <TableCell>{d.origem === "original" ? "Original" : "Retificação"}</TableCell>
                          <TableCell>{formatarDataHora(d.criado_em)}</TableCell>
                          <TableCell>{nomeDe(d.autor)}</TableCell>
                          <TableCell>
                            {d.numero_versao === 1 ? "Imutável" : d.bloqueada ? "Bloqueada (assinada)" : "Em edição"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <div>
                    <h3 className="mb-2 font-medium">Respostas da declaração original</h3>
                    {original.anexo_path && (
                      <a className="text-sm text-primary hover:underline" href={`/beneficiarios/${b.id}/declaracao-original`} target="_blank" rel="noopener">
                        Abrir PDF anexado
                      </a>
                    )}
                    {Object.keys(original.respostas ?? {}).length > 0 && (
                      <ol className="mt-2 flex flex-col gap-1 text-sm">
                        {((original.modelo as unknown as { perguntas: Pergunta[] })?.perguntas ?? []).map((p, i) => (
                          <li key={p.id}>
                            {i + 1}. {p.texto} <span className="font-medium">{formatarResposta((original.respostas as Record<string, string>)[p.id])}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Tentativas de contato</CardTitle></CardHeader>
              <CardContent>
                {tentativas?.length ? (
                  <ul className="flex flex-col gap-2 text-sm">
                    {tentativas.map((t) => (
                      <li key={t.id}>
                        {formatarDataHora(t.data_hora)} · {t.canal} · {RESULTADO[t.resultado] ?? t.resultado}
                        {t.motivo ? ` · ${t.motivo}` : ""} <span className="text-muted-foreground">({nomeDe(t.autor)})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Vazio texto="Nenhuma tentativa registrada." />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Entrevistas</CardTitle></CardHeader>
              <CardContent>
                {entrevistas?.length ? (
                  <ul className="flex flex-col gap-2 text-sm">
                    {entrevistas.map((e) => (
                      <li key={e.id}>
                        {formatarDataHora(e.data_agendada)} · {e.canal === "video" ? "Vídeo" : "Ligação"} · {nomeDe(e.entrevistador)}
                        {e.cancelada ? ` · Cancelada (${CANCELAMENTO[e.motivo_cancelamento ?? ""] ?? ""})` : e.fim ? " · Realizada" : " · Agendada"}
                        {e.gravacao_path ? (
                          <>
                            {" · "}
                            <a className="text-primary hover:underline" href={`/beneficiarios/${b.id}/gravacao/${e.id}`} target="_blank" rel="noopener">
                              gravação
                            </a>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Vazio texto="Nenhuma entrevista agendada." />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Termo de CPT e assinatura</CardTitle></CardHeader>
              <CardContent className="flex flex-col gap-2 text-sm">
                {termos?.length ? (
                  termos.map((t) => (
                    <p key={t.id}>
                      <a className="text-primary hover:underline" href={`/beneficiarios/${b.id}/termo/${t.id}`} target="_blank" rel="noopener">
                        Termo de CPT
                      </a>{" "}
                      gerado em {formatarDataHora(t.criado_em)}
                      {t.bloqueado ? " (assinado)" : ""}
                    </p>
                  ))
                ) : (
                  <Vazio texto="Sem termo de CPT." />
                )}
                {assinaturas?.some((a) => a.status === "assinada") && (
                  <div className="flex gap-3">
                    <a className="text-primary hover:underline" href={`/beneficiarios/${b.id}/assinado`} target="_blank" rel="noopener">PDF assinado</a>
                    <a className="text-primary hover:underline" href={`/beneficiarios/${b.id}/dossie`} target="_blank" rel="noopener">Dossiê</a>
                  </div>
                )}
                {assinaturas?.map((a) => (
                  <p key={a.id}>
                    Envio para {a.email_usado} em {formatarDataHora(a.enviado_em)} · {SITUACAO_ENVIO[a.status] ?? a.status}
                    {a.data_hora ? ` · assinado em ${formatarDataHora(a.data_hora)}` : ""}
                  </p>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Histórico de status</CardTitle></CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-2 text-sm">
                  {historico!.map((h) => (
                    <li key={h.id}>
                      <span className="text-muted-foreground">{formatarDataHora(h.data_hora)}</span>{" "}
                      {h.anterior ? `${nomeDe(h.anterior)} → ` : ""}
                      <span className="font-medium">{nomeDe(h.novo)}</span>
                      {h.autor ? <span className="text-muted-foreground"> · {nomeDe(h.autor)}</span> : null}
                      {h.justificativa ? <div className="text-muted-foreground">“{h.justificativa}”</div> : null}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

export default async function PaginaBeneficiario({ params, searchParams }: PageProps<"/beneficiarios/[id]">) {
  const usuario = await exigirPerfil("entrevistador", "gestao");
  const { id } = await params;
  const { cadastrado } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
      <Ficha id={id} usuario={usuario} cadastrado={cadastrado === "1"} />
    </Suspense>
  );
}
