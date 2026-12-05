"use client";

import { startTransition, useActionState, useState } from "react";
import { cadastrarProposta, type EstadoCadastro } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Alert } from "@/components/ui/alert";

type Linha = { chave: number; tipo: "titular" | "dependente" };

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  // o <label> envolve o campo: leitor de tela e clique no rótulo funcionam sem ids
  return (
    <Label className="flex flex-col gap-1.5">
      <span>{label}</span>
      {children}
    </Label>
  );
}

export function FormularioProposta({ operadoras }: { operadoras: { id: string; nome: string }[] }) {
  const [estado, acao, pendente] = useActionState<EstadoCadastro, FormData>(cadastrarProposta, {});
  const [linhas, setLinhas] = useState<Linha[]>([{ chave: 0, tipo: "titular" }]);

  return (
    <form
      // onSubmit em vez de action: assim o React não limpa os campos quando há erro de validação
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => acao(fd));
      }}
      className="flex flex-col gap-6"
    >
      {estado.erros?.length ? (
        <Alert variant="destructive">
          <ul className="list-disc pl-4">
            {estado.erros.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <fieldset className="grid grid-cols-1 gap-4 rounded-lg border p-4 md:grid-cols-3">
        <legend className="px-1 font-medium">Proposta</legend>
        <Campo label="Número da proposta (Planium)">
          <Input name="numero_proposta" required />
        </Campo>
        <Campo label="Operadora">
          <Select name="operadora_id" required defaultValue="">
            <option value="" disabled>
              Selecione
            </option>
            {operadoras.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nome}
              </option>
            ))}
          </Select>
        </Campo>
        <Campo label="Vigência">
          <Input name="vigencia" type="date" required />
        </Campo>
        <Campo label="Vendedor">
          <Input name="vendedor" />
        </Campo>
        <Campo label="Corretora">
          <Input name="corretora" />
        </Campo>
      </fieldset>

      {linhas.map((linha, i) => (
        <fieldset key={linha.chave} className="grid grid-cols-1 gap-4 rounded-lg border p-4 md:grid-cols-3">
          <legend className="px-1 font-medium">
            {linha.tipo === "titular" ? "Titular" : `Dependente ${i}`}
          </legend>
          <input type="hidden" name="tipo" value={linha.tipo} />
          <Campo label="Nome completo">
            <Input name="nome" required />
          </Campo>
          <Campo label="CPF">
            <Input name="cpf" required inputMode="numeric" placeholder="000.000.000-00" />
          </Campo>
          <Campo label="Data de nascimento">
            <Input name="data_nascimento" type="date" required />
          </Campo>
          <Campo label={linha.tipo === "titular" ? "E-mail" : "E-mail (opcional)"}>
            <Input name="email" type="email" required={linha.tipo === "titular"} />
          </Campo>
          <Campo label={linha.tipo === "titular" ? "Celular com DDD" : "Celular com DDD (opcional)"}>
            <Input name="telefone" required={linha.tipo === "titular"} inputMode="tel" placeholder="(11) 99999-0000" />
          </Campo>
          {linha.tipo === "dependente" && (
            <div className="flex items-end">
              <Button type="button" variant="ghost" onClick={() => setLinhas((ls) => ls.filter((l) => l.chave !== linha.chave))}>
                Remover dependente
              </Button>
            </div>
          )}
        </fieldset>
      ))}

      <div className="flex gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => setLinhas((ls) => [...ls, { chave: Math.max(...ls.map((l) => l.chave)) + 1, tipo: "dependente" }])}
        >
          Adicionar dependente
        </Button>
        <Button type="submit" disabled={pendente}>
          {pendente ? "Salvando..." : "Cadastrar proposta"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        A declaração de saúde original é digitada ou anexada depois, na ficha de cada beneficiário.
      </p>
    </form>
  );
}
