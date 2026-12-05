"use client";

import { useActionState } from "react";
import { verificarCodigo, type EstadoVerificacao } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";

export function FormularioVerificacao() {
  const [estado, acao, pendente] = useActionState<EstadoVerificacao, FormData>(verificarCodigo, {});
  return (
    <form action={acao} className="flex flex-col gap-4">
      {estado.erro && <Alert variant="destructive">{estado.erro}</Alert>}
      <div className="flex flex-col gap-2">
        <Label htmlFor="codigo">Código do aplicativo autenticador</Label>
        <Input
          id="codigo"
          name="codigo"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          autoFocus
        />
      </div>
      <Button type="submit" disabled={pendente}>
        {pendente ? "Verificando..." : "Confirmar"}
      </Button>
    </form>
  );
}
