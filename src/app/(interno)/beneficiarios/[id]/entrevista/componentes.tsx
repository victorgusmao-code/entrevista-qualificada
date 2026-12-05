"use client";

import { startTransition, useActionState, useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormularioAcao } from "@/components/formulario-acao";
import { criarClienteNavegador } from "@/lib/supabase/browser";
import { formatarCid } from "@/lib/termo/montar";
import { concluirEntrevista, enviarParaAssinatura, gerarTermoCpt, iniciarEntrevista, salvarRetificacao, type EstadoAcao } from "./actions";

type Pergunta = { id: string; texto: string; tipo: string };
type Dlp = { descricao: string; cid10: string | null; confirmada: boolean };

export function Roteiro({ itens }: { itens: string[] }) {
  const [feitos, setFeitos] = useState<Set<number>>(new Set());
  return (
    <ol className="flex flex-col gap-2 text-sm">
      {itens.map((item, i) => (
        <li key={i}>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={feitos.has(i)}
              onChange={() =>
                setFeitos((s) => {
                  const n = new Set(s);
                  if (n.has(i)) n.delete(i);
                  else n.add(i);
                  return n;
                })
              }
            />
            <span className={feitos.has(i) ? "text-muted-foreground line-through" : ""}>{item}</span>
          </label>
        </li>
      ))}
    </ol>
  );
}

export function FormIniciar({ beneficiarioId, entrevistaId }: { beneficiarioId: string; entrevistaId: string }) {
  return (
    <FormularioAcao acao={iniciarEntrevista}>
      {(pendente) => (
        <>
          <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
          <input type="hidden" name="entrevista_id" value={entrevistaId} />
          <Button type="submit" disabled={pendente}>{pendente ? "Iniciando..." : "Iniciar entrevista"}</Button>
        </>
      )}
    </FormularioAcao>
  );
}

const LIMITE_GRAVACAO = 2 * 1024 * 1024 * 1024;

export function FormConcluir({ beneficiarioId, entrevistaId, detalhamento }: { beneficiarioId: string; entrevistaId: string; detalhamento: string }) {
  const [estado, executar, pendente] = useActionState<EstadoAcao, FormData>(concluirEntrevista, {});
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviado, setEnviado] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState<string | null>(null);

  async function enviar(): Promise<string | null> {
    if (enviado) return enviado;
    if (!arquivo) {
      setErroEnvio("Selecione o arquivo da gravação.");
      return null;
    }
    if (!/^(video|audio)\//.test(arquivo.type)) {
      setErroEnvio("A gravação deve ser um arquivo de vídeo ou áudio.");
      return null;
    }
    if (arquivo.size > LIMITE_GRAVACAO) {
      setErroEnvio("A gravação passa de 2 GB.");
      return null;
    }
    setEnviando(true);
    setErroEnvio(null);
    const extensao = arquivo.name.includes(".") ? arquivo.name.split(".").pop()!.toLowerCase().replace(/[^a-z0-9]/g, "") : "bin";
    const caminho = `${beneficiarioId}/entrevista-${entrevistaId}-${crypto.randomUUID()}.${extensao}`;
    // Envio direto do navegador para o bucket privado; o RLS do Storage confere o escopo
    const { error } = await criarClienteNavegador().storage.from("gravacoes").upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
    setEnviando(false);
    if (error) {
      setErroEnvio("Não foi possível enviar a gravação. Tente de novo.");
      return null;
    }
    setEnviado(caminho);
    return caminho;
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const caminho = await enviar();
        if (!caminho) return;
        fd.set("gravacao", caminho);
        startTransition(() => executar(fd));
      }}
    >
      {(erroEnvio || estado.erro) && <Alert variant="destructive">{erroEnvio ?? estado.erro}</Alert>}
      {estado.ok && <Alert>{estado.ok}</Alert>}
      <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
      <input type="hidden" name="entrevista_id" value={entrevistaId} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="arquivo-gravacao">Gravação da entrevista (vídeo ou áudio, até 2 GB)</Label>
        <Input
          id="arquivo-gravacao"
          type="file"
          accept="video/*,audio/*"
          onChange={(e) => {
            setArquivo(e.target.files?.[0] ?? null);
            setEnviado(null);
          }}
        />
        {enviado && <span className="text-xs text-muted-foreground">Gravação enviada.</span>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="detalhamento">Detalhamento da entrevista</Label>
        <Textarea id="detalhamento" name="detalhamento" rows={5} defaultValue={detalhamento} required />
      </div>
      <Button type="submit" disabled={enviando || pendente}>
        {enviando ? "Enviando gravação..." : pendente ? "Concluindo..." : "Concluir entrevista"}
      </Button>
    </form>
  );
}

function BuscaCid({ onEscolher }: { onEscolher: (c: { codigo: string; descricao: string }) => void }) {
  const [termo, setTermo] = useState("");
  const [resultados, setResultados] = useState<{ codigo: string; descricao: string }[]>([]);
  useEffect(() => {
    if (termo.trim().length < 2) return;
    const controle = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/cid10?q=${encodeURIComponent(termo)}`, { signal: controle.signal });
        if (r.ok) setResultados(await r.json());
      } catch {
        /* busca cancelada */
      }
    }, 250);
    return () => {
      clearTimeout(t);
      controle.abort();
    };
  }, [termo]);
  const visiveis = termo.trim().length >= 2 ? resultados : [];
  return (
    <div className="relative">
      <Input placeholder="Buscar CID-10 por código ou nome" aria-label="Buscar CID-10" value={termo} onChange={(e) => setTermo(e.target.value)} />
      {visiveis.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-background text-sm shadow" role="listbox">
          {visiveis.map((c) => (
            <li key={c.codigo}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="w-full px-3 py-1.5 text-left hover:bg-muted"
                onClick={() => {
                  onEscolher(c);
                  setTermo("");
                  setResultados([]);
                }}
              >
                <span className="font-mono">{formatarCid(c.codigo)}</span> {c.descricao}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const rotuloResposta = (p: Pergunta, v: string | undefined) => {
  if (!v) return "—";
  if (p.tipo === "sim_nao") return v === "sim" ? "Sim" : v === "nao" ? "Não" : v;
  return v;
};

export function FormRetificacao({
  beneficiarioId,
  perguntas,
  original,
  atual,
  dlpsAtuais,
  versaoAtual,
}: {
  beneficiarioId: string;
  perguntas: Pergunta[];
  original: Record<string, string>;
  atual: Record<string, string>;
  dlpsAtuais: Dlp[];
  versaoAtual: number;
}) {
  const [estado, executar, pendente] = useActionState<EstadoAcao, FormData>(salvarRetificacao, {});
  const [respostas, setRespostas] = useState<Record<string, string>>(atual);
  const [dlps, setDlps] = useState<Dlp[]>(dlpsAtuais);
  const [novaDescricao, setNovaDescricao] = useState("");
  const [cidNovo, setCidNovo] = useState<{ codigo: string; descricao: string } | null>(null);

  // Depois de salvar, a página recarrega com a nova versão: recomeça a partir dela
  const [versaoVista, setVersaoVista] = useState(versaoAtual);
  if (versaoVista !== versaoAtual) {
    setVersaoVista(versaoAtual);
    setRespostas(atual);
    setDlps(dlpsAtuais);
  }

  const normalizar = (l: Dlp[]) => JSON.stringify(l.map((d) => [d.descricao.trim(), d.cid10, d.confirmada]).sort());
  const dlpMudou = useMemo(() => normalizar(dlps) !== normalizar(dlpsAtuais), [dlps, dlpsAtuais]);
  const mudou = (id: string) => (respostas[id] ?? "").trim() !== (atual[id] ?? "").trim();

  function adicionarDlp() {
    const descricao = novaDescricao.trim() || cidNovo?.descricao || "";
    if (!descricao) return;
    setDlps((l) => [...l, { descricao, cid10: cidNovo?.codigo ?? null, confirmada: Boolean(cidNovo) }]);
    setNovaDescricao("");
    setCidNovo(null);
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => executar(fd));
      }}
    >
      {estado.erro && <Alert variant="destructive">{estado.erro}</Alert>}
      {estado.ok && <Alert>{estado.ok}</Alert>}
      <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
      <input type="hidden" name="perguntas" value={perguntas.map((p) => p.id).join(",")} />
      <input type="hidden" name="dlps" value={JSON.stringify(dlps)} />
      <p className="text-sm text-muted-foreground">
        Editando a partir da versão {versaoAtual}. Cada item alterado exige o motivo; o minuto da gravação é opcional (mm:ss).
      </p>

      <ol className="flex flex-col divide-y rounded-md border">
        {perguntas.map((p, i) => (
          <li key={p.id} className={`flex flex-col gap-2 p-3 ${mudou(p.id) ? "bg-amber-50" : ""}`} data-pergunta={p.id}>
            <span className="text-sm font-medium">{i + 1}. {p.texto}</span>
            <span className="text-xs text-muted-foreground">
              Original: {rotuloResposta(p, original[p.id])}
              {versaoAtual > 1 ? ` · Versão ${versaoAtual}: ${rotuloResposta(p, atual[p.id])}` : ""}
            </span>
            {p.tipo === "sim_nao" ? (
              <div className="flex gap-4 text-sm">
                {["sim", "nao"].map((v) => (
                  <label key={v} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name={`resp_${p.id}`}
                      value={v}
                      checked={respostas[p.id] === v}
                      onChange={() => setRespostas((r) => ({ ...r, [p.id]: v }))}
                    />
                    {v === "sim" ? "Sim" : "Não"}
                  </label>
                ))}
              </div>
            ) : (
              <Input
                aria-label={`Resposta: ${p.texto}`}
                name={`resp_${p.id}`}
                type={p.tipo === "numero" ? "number" : "text"}
                step="any"
                value={respostas[p.id] ?? ""}
                onChange={(e) => setRespostas((r) => ({ ...r, [p.id]: e.target.value }))}
              />
            )}
            {mudou(p.id) && (
              <div className="grid gap-2 md:grid-cols-[1fr_8rem]">
                <Input name={`motivo_${p.id}`} aria-label={`Motivo da alteração: ${p.texto}`} placeholder="Motivo da alteração" required />
                <Input name={`minuto_${p.id}`} aria-label={`Minuto da gravação: ${p.texto}`} placeholder="mm:ss" pattern="\d{1,3}:[0-5]\d" />
              </div>
            )}
          </li>
        ))}
      </ol>

      <fieldset className="flex flex-col gap-3 rounded-md border p-3">
        <legend className="px-1 text-sm font-medium">Doenças e lesões preexistentes (DLP)</legend>
        {dlps.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma DLP registrada.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {dlps.map((d, i) => (
              <li key={`${d.descricao}-${i}`} className="flex flex-wrap items-center gap-3" data-dlp={d.descricao}>
                <span className="font-medium">{d.descricao}</span>
                <span className="font-mono text-muted-foreground">{d.cid10 ? formatarCid(d.cid10) : "sem CID"}</span>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={d.confirmada}
                    disabled={!d.cid10}
                    onChange={() => setDlps((l) => l.map((x, j) => (j === i ? { ...x, confirmada: !x.confirmada } : x)))}
                  />
                  Confirmada
                </label>
                <Button type="button" variant="ghost" size="sm" onClick={() => setDlps((l) => l.filter((_, j) => j !== i))}>
                  Remover
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-2 md:grid-cols-[1fr_1fr_auto]">
          <Input aria-label="Descrição da DLP" placeholder="Descrição da DLP" value={novaDescricao} onChange={(e) => setNovaDescricao(e.target.value)} />
          {cidNovo ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="font-mono">{formatarCid(cidNovo.codigo)}</span> {cidNovo.descricao}
              <Button type="button" variant="ghost" size="sm" onClick={() => setCidNovo(null)}>Trocar</Button>
            </div>
          ) : (
            <BuscaCid onEscolher={setCidNovo} />
          )}
          <Button type="button" variant="outline" onClick={adicionarDlp}>Adicionar DLP</Button>
        </div>
        <p className="text-xs text-muted-foreground">DLP com CID-10 entra como confirmada. Sem CID, fica a confirmar e não gera Termo de CPT.</p>
        {dlpMudou && (
          <div className="grid gap-2 md:grid-cols-[1fr_8rem]">
            <Input name="motivo_dlp" aria-label="Motivo da alteração das DLP" placeholder="Motivo (padrão: DLP identificada na entrevista qualificada)" />
            <Input name="minuto_dlp" aria-label="Minuto da gravação das DLP" placeholder="mm:ss" pattern="\d{1,3}:[0-5]\d" />
          </div>
        )}
      </fieldset>

      <Button type="submit" disabled={pendente}>{pendente ? "Salvando..." : "Salvar retificação"}</Button>
    </form>
  );
}

export function FormTermo({ beneficiarioId }: { beneficiarioId: string }) {
  return (
    <FormularioAcao acao={gerarTermoCpt}>
      {(pendente) => (
        <>
          <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
          <Button type="submit" disabled={pendente}>{pendente ? "Gerando..." : "Gerar Termo de CPT"}</Button>
        </>
      )}
    </FormularioAcao>
  );
}

export function FormEnvioAssinatura({ beneficiarioId, emailProposta, reenvio }: { beneficiarioId: string; emailProposta: string; reenvio: boolean }) {
  const [email, setEmail] = useState(emailProposta);
  const trocou = email.trim().toLowerCase() !== emailProposta.trim().toLowerCase();
  return (
    <FormularioAcao acao={enviarParaAssinatura}>
      {(pendente) => (
        <>
          <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email-assinatura">E-mail que recebe o link</Label>
            <Input id="email-assinatura" name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <span className="text-xs text-muted-foreground">E-mail da proposta: {emailProposta || "não informado"}</span>
          </div>
          {trocou && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="observacao-troca">Observação da troca de e-mail</Label>
              <Textarea
                id="observacao-troca"
                name="observacao_troca"
                rows={3}
                placeholder="Como o titular formalizou a troca (ex.: e-mail de 05/12 autorizando o novo endereço)"
                required
              />
            </div>
          )}
          <Button type="submit" disabled={pendente}>
            {pendente ? "Enviando..." : reenvio ? "Reenviar link de assinatura" : "Enviar para assinatura"}
          </Button>
          {reenvio && <p className="text-xs text-muted-foreground">Um novo envio cancela o link anterior.</p>}
        </>
      )}
    </FormularioAcao>
  );
}
