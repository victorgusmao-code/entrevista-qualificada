"use client";

import { startTransition, useActionState } from "react";
import { anexarDeclaracaoOriginal, digitarDeclaracaoOriginal, mudarStatus, type EstadoAcao } from "./actions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";

function Mensagem({ estado }: { estado: EstadoAcao }) {
  if (estado.erro) return <Alert variant="destructive">{estado.erro}</Alert>;
  if (estado.ok) return <Alert>{estado.ok}</Alert>;
  return null;
}

function submeter(acao: (fd: FormData) => void) {
  return (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => acao(fd));
  };
}

export function FormularioStatus({
  beneficiarioId,
  destinos,
}: {
  beneficiarioId: string;
  destinos: { codigo: string; nome: string; reabertura: boolean }[];
}) {
  const [estado, acao, pendente] = useActionState<EstadoAcao, FormData>(mudarStatus, {});
  const reabertura = destinos.some((d) => d.reabertura);
  return (
    <form onSubmit={submeter(acao)} className="flex flex-col gap-3">
      <Mensagem estado={estado} />
      <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
      <Select name="destino" defaultValue="" required aria-label="Novo status">
        <option value="" disabled>
          {reabertura ? "Reabrir para..." : "Mudar para..."}
        </option>
        {destinos.map((d) => (
          <option key={d.codigo} value={d.codigo}>
            {d.nome}
          </option>
        ))}
      </Select>
      <Textarea
        name="justificativa"
        aria-label="Justificativa"
        placeholder={reabertura ? "Justificativa da reabertura (obrigatória)" : "Justificativa ou observação"}
        required={reabertura}
      />
      <p className="text-xs text-muted-foreground">
        Agendada, Sem contato, Dispensada, retificação e assinatura são registradas pelas próprias telas (agenda,
        contato, dispensa, entrevista e envio), que mudam o status ao concluir.
      </p>
      <Button type="submit" disabled={pendente}>
        {pendente ? "Salvando..." : reabertura ? "Reabrir" : "Mudar status"}
      </Button>
    </form>
  );
}

export function FormularioDigitarDeclaracao({
  beneficiarioId,
  perguntas,
}: {
  beneficiarioId: string;
  perguntas: { id: string; texto: string; tipo: string }[];
}) {
  const [estado, acao, pendente] = useActionState<EstadoAcao, FormData>(digitarDeclaracaoOriginal, {});
  return (
    <form onSubmit={submeter(acao)} className="flex flex-col gap-3">
      <Mensagem estado={estado} />
      <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
      {perguntas.map((p, i) => (
        <div key={p.id} className="flex flex-col gap-1.5 text-sm">
          <span>
            {i + 1}. {p.texto}
          </span>
          {p.tipo === "sim_nao" ? (
            <div className="flex gap-4">
              <label className="flex items-center gap-1.5">
                <input type="radio" name={`resp_${p.id}`} value="sim" required /> Sim
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" name={`resp_${p.id}`} value="nao" /> Não
              </label>
            </div>
          ) : (
            <Input name={`resp_${p.id}`} inputMode={p.tipo === "numero" ? "decimal" : undefined} />
          )}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Transcreva exatamente o que o beneficiário declarou. Depois de salva, a declaração original não pode ser alterada.
      </p>
      <Button type="submit" disabled={pendente}>
        {pendente ? "Salvando..." : "Salvar declaração original"}
      </Button>
    </form>
  );
}

export function FormularioAnexarDeclaracao({ beneficiarioId }: { beneficiarioId: string }) {
  const [estado, acao, pendente] = useActionState<EstadoAcao, FormData>(anexarDeclaracaoOriginal, {});
  return (
    <form onSubmit={submeter(acao)} className="flex flex-col gap-3">
      <Mensagem estado={estado} />
      <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
      <Input type="file" name="arquivo" accept="application/pdf,.pdf" required aria-label="PDF da declaração" />
      <Button type="submit" variant="outline" disabled={pendente}>
        {pendente ? "Enviando..." : "Anexar PDF"}
      </Button>
    </form>
  );
}
