"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FormularioAcao } from "@/components/formulario-acao";
import { montarTextoTermo, VARIAVEIS_TERMO } from "@/lib/termo/montar";
import {
  criarMotivo, criarOperadora, criarRegra, criarStatus, publicarDeclaracao, publicarRoteiro, publicarTermo,
  salvarParametro, salvarStatus, salvarTransicoes,
} from "./actions";

type Pergunta = { id: string; texto: string; tipo: string };
const TIPOS: Record<string, string> = { sim_nao: "Sim ou não", texto: "Texto", numero: "Número", data: "Data" };

function Enviar({ pendente, rotulo }: { pendente: boolean; rotulo: string }) {
  return <Button type="submit" disabled={pendente} className="self-start">{pendente ? "Salvando..." : rotulo}</Button>;
}

export function FormNovaOperadora() {
  return (
    <FormularioAcao acao={criarOperadora} className="flex-row flex-wrap items-end">
      {(p) => (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nome-operadora">Nova operadora</Label>
            <Input id="nome-operadora" name="nome" required className="w-72" />
          </div>
          <Enviar pendente={p} rotulo="Cadastrar" />
        </>
      )}
    </FormularioAcao>
  );
}

export function EditorDeclaracao({ operadoraId, inicial }: { operadoraId: string; inicial: Pergunta[] }) {
  const [perguntas, setPerguntas] = useState<Pergunta[]>(inicial.length ? inicial : [{ id: "p1", texto: "", tipo: "sim_nao" }]);
  const mudar = (i: number, campo: keyof Pergunta, valor: string) => setPerguntas((l) => l.map((p, j) => (j === i ? { ...p, [campo]: valor } : p)));
  const mover = (i: number, d: number) =>
    setPerguntas((l) => {
      const n = [...l];
      const [x] = n.splice(i, 1);
      n.splice(i + d, 0, x);
      return n;
    });
  const proximoId = () => {
    const usados = new Set(perguntas.map((p) => p.id));
    let k = perguntas.length + 1;
    while (usados.has(`p${k}`)) k++;
    return `p${k}`;
  };
  return (
    <FormularioAcao acao={publicarDeclaracao}>
      {(p) => (
        <>
          <input type="hidden" name="operadora_id" value={operadoraId} />
          <input type="hidden" name="perguntas" value={JSON.stringify(perguntas.map((q) => ({ ...q, texto: q.texto.trim() })))} />
          <p className="text-xs text-muted-foreground">
            O código identifica a pergunta nas respostas e nas regras de triagem (ex.: p8 = peso). Não reutilize um código para outra pergunta.
          </p>
          <ol className="flex flex-col gap-2">
            {perguntas.map((q, i) => (
              <li key={i} className="grid gap-2 md:grid-cols-[5rem_1fr_9rem_auto]" data-pergunta-editor={i}>
                <Input aria-label={`Código da pergunta ${i + 1}`} value={q.id} onChange={(e) => mudar(i, "id", e.target.value)} />
                <Input aria-label={`Texto da pergunta ${i + 1}`} value={q.texto} onChange={(e) => mudar(i, "texto", e.target.value)} />
                <Select aria-label={`Tipo da pergunta ${i + 1}`} value={q.tipo} onChange={(e) => mudar(i, "tipo", e.target.value)}>
                  {Object.entries(TIPOS).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
                </Select>
                <div className="flex gap-1">
                  <Button type="button" size="sm" variant="ghost" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir">↑</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={i === perguntas.length - 1} onClick={() => mover(i, 1)} aria-label="Descer">↓</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setPerguntas((l) => l.filter((_, j) => j !== i))}>Remover</Button>
                </div>
              </li>
            ))}
          </ol>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setPerguntas((l) => [...l, { id: proximoId(), texto: "", tipo: "sim_nao" }])}>
              Adicionar pergunta
            </Button>
            <Enviar pendente={p} rotulo="Publicar nova versão" />
          </div>
        </>
      )}
    </FormularioAcao>
  );
}

const EXEMPLO = {
  nome: "Maria da Silva",
  cpf: "52998224725",
  proposta: "PLN-000123",
  operadora: "Operadora Exemplo",
  dlps: [
    { descricao: "Hipertensão arterial", cid10: "I10" },
    { descricao: "Diabetes tipo 2", cid10: "E119" },
  ],
};

export function EditorTermo({ operadoraId, inicial, operadora }: { operadoraId: string; inicial: string; operadora: string }) {
  const [texto, setTexto] = useState(inicial);
  let previa = "";
  try {
    previa = montarTextoTermo(texto, { ...EXEMPLO, operadora });
  } catch {
    previa = "";
  }
  return (
    <FormularioAcao acao={publicarTermo}>
      {(p) => (
        <>
          <input type="hidden" name="operadora_id" value={operadoraId} />
          <p className="text-xs text-muted-foreground">
            Variáveis: {VARIAVEIS_TERMO.map((v) => (
              <button key={v} type="button" className="mr-2 font-mono text-primary hover:underline" onClick={() => setTexto((t) => `${t}{{${v}}}`)}>
                {`{{${v}}}`}
              </button>
            ))}
            A primeira linha vira o título do PDF.
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <Textarea aria-label="Texto do termo" name="texto" rows={14} value={texto} onChange={(e) => setTexto(e.target.value)} />
            <div className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-sm" aria-label="Prévia do termo">
              {previa}
            </div>
          </div>
          <Enviar pendente={p} rotulo="Publicar nova versão" />
        </>
      )}
    </FormularioAcao>
  );
}

export function EditorRoteiro({ operadoraId, inicial }: { operadoraId: string; inicial: string[] }) {
  return (
    <FormularioAcao acao={publicarRoteiro}>
      {(p) => (
        <>
          <input type="hidden" name="operadora_id" value={operadoraId} />
          <Label htmlFor={`roteiro-${operadoraId}`}>Um item por linha, na ordem da entrevista</Label>
          <Textarea id={`roteiro-${operadoraId}`} name="itens" rows={10} defaultValue={inicial.join("\n")} />
          <Enviar pendente={p} rotulo="Publicar nova versão" />
        </>
      )}
    </FormularioAcao>
  );
}

export function LinhaStatus({ s }: { s: { id: string; codigo: string; nome: string; ordem: number; final: boolean; visivel_comercial: boolean } }) {
  return (
    <FormularioAcao acao={salvarStatus} className="grid items-center gap-2 border-b py-2 md:grid-cols-[1fr_6rem_9rem_10rem_auto]">
      {(p) => (
        <>
          <input type="hidden" name="id" value={s.id} />
          <Input aria-label={`Nome do status ${s.codigo}`} name="nome" defaultValue={s.nome} required />
          <Input aria-label={`Ordem do status ${s.codigo}`} name="ordem" type="number" defaultValue={s.ordem} required />
          <span className="font-mono text-xs text-muted-foreground">{s.codigo}{s.final ? " · final" : ""}</span>
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" name="visivel_comercial" defaultChecked={s.visivel_comercial} /> Visível ao comercial
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={p}>Salvar</Button>
        </>
      )}
    </FormularioAcao>
  );
}

export function FormNovoStatus() {
  return (
    <FormularioAcao acao={criarStatus} className="grid items-end gap-2 md:grid-cols-[1fr_12rem_6rem_10rem_auto]">
      {(p) => (
        <>
          <div className="flex flex-col gap-1.5"><Label htmlFor="ns-nome">Nome</Label><Input id="ns-nome" name="nome" required /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="ns-codigo">Código</Label><Input id="ns-codigo" name="codigo" placeholder="ex.: aguardando_documento" required /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="ns-ordem">Ordem</Label><Input id="ns-ordem" name="ordem" type="number" required /></div>
          <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" name="visivel_comercial" defaultChecked /> Visível ao comercial</label>
          <Enviar pendente={p} rotulo="Criar status" />
        </>
      )}
    </FormularioAcao>
  );
}

export function MatrizTransicoes({ status, marcadas }: { status: { id: string; nome: string; final: boolean }[]; marcadas: string[] }) {
  const set = new Set(marcadas);
  return (
    <FormularioAcao acao={salvarTransicoes}>
      {(p) => (
        <>
          <p className="text-xs text-muted-foreground">
            Linha = status atual; coluna = para onde pode ir. Status finais só são reabertos pela Gestão, com justificativa, para qualquer status.
          </p>
          <div className="overflow-x-auto">
            <table className="text-xs">
              <thead>
                <tr>
                  <th className="p-1 text-left">De \ Para</th>
                  {status.map((d) => (
                    <th key={d.id} className="h-36 w-8 p-1 align-bottom">
                      <span className="inline-block -rotate-60 whitespace-nowrap font-normal">{d.nome}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {status.filter((o) => !o.final).map((o) => (
                  <tr key={o.id} className="border-t">
                    <th className="whitespace-nowrap p-1 text-left font-normal">{o.nome}</th>
                    {status.map((d) => (
                      <td key={d.id} className="p-1 text-center">
                        {o.id === d.id ? (
                          "—"
                        ) : (
                          <input type="checkbox" name="t" value={`${o.id}>${d.id}`} defaultChecked={set.has(`${o.id}>${d.id}`)} aria-label={`${o.nome} para ${d.nome}`} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Enviar pendente={p} rotulo="Salvar transições" />
        </>
      )}
    </FormularioAcao>
  );
}

export function FormNovoMotivo() {
  return (
    <FormularioAcao acao={criarMotivo} className="flex-row flex-wrap items-end">
      {(p) => (
        <>
          <div className="flex flex-col gap-1.5"><Label htmlFor="motivo-nome">Novo motivo</Label><Input id="motivo-nome" name="nome" required className="w-96" /></div>
          <Enviar pendente={p} rotulo="Incluir" />
        </>
      )}
    </FormularioAcao>
  );
}

export function FormNovaRegra({ operadoras }: { operadoras: { id: string; nome: string }[] }) {
  const [tipo, setTipo] = useState("alguma_resposta");
  return (
    <FormularioAcao acao={criarRegra} className="grid items-end gap-3 md:grid-cols-3">
      {(p) => (
        <>
          <div className="flex flex-col gap-1.5 md:col-span-3"><Label htmlFor="regra-descricao">Descrição</Label><Input id="regra-descricao" name="descricao" required /></div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="regra-tipo">Tipo</Label>
            <Select id="regra-tipo" name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="alguma_resposta">Alguma resposta igual a</option>
              <option value="imc_minimo">IMC maior ou igual a</option>
              <option value="idade_minima">Idade maior ou igual a</option>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="regra-valor">{tipo === "alguma_resposta" ? "Resposta" : tipo === "imc_minimo" ? "IMC" : "Idade (anos)"}</Label>
            <Input id="regra-valor" name="valor" defaultValue={tipo === "alguma_resposta" ? "sim" : ""} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="regra-operadora">Operadora</Label>
            <Select id="regra-operadora" name="operadora_id" defaultValue="">
              <option value="">Todas</option>
              {operadoras.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
            </Select>
          </div>
          {tipo === "imc_minimo" && (
            <>
              <div className="flex flex-col gap-1.5"><Label htmlFor="regra-peso">Código da pergunta de peso (kg)</Label><Input id="regra-peso" name="peso" defaultValue="p8" /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="regra-altura">Código da pergunta de altura</Label><Input id="regra-altura" name="altura" defaultValue="p9" /></div>
            </>
          )}
          <Enviar pendente={p} rotulo="Incluir regra" />
        </>
      )}
    </FormularioAcao>
  );
}

export function LinhaParametro({ chave, valor, descricao }: { chave: string; valor: string; descricao: string }) {
  return (
    <FormularioAcao acao={salvarParametro} className="grid items-center gap-2 border-b py-2 md:grid-cols-[1fr_10rem_auto]">
      {(p) => (
        <>
          <input type="hidden" name="chave" value={chave} />
          <div>
            <div className="text-sm">{descricao}</div>
            <div className="font-mono text-xs text-muted-foreground">{chave}</div>
          </div>
          <Input aria-label={descricao} name="valor" defaultValue={valor} placeholder="a definir" />
          <Button type="submit" size="sm" variant="outline" disabled={p}>Salvar</Button>
        </>
      )}
    </FormularioAcao>
  );
}

