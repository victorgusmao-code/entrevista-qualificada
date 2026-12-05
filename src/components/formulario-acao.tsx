"use client";

import { startTransition, useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

export type EstadoAcao = { erro?: string; ok?: string };

/**
 * Formulário ligado a uma server action com mensagem de retorno.
 * Usa onSubmit (e não action) para o React não limpar os campos quando há erro.
 */
export function FormularioAcao({
  acao,
  children,
  className,
}: {
  acao: (estado: EstadoAcao, fd: FormData) => Promise<EstadoAcao>;
  children: (pendente: boolean) => React.ReactNode;
  className?: string;
}) {
  const [estado, executar, pendente] = useActionState<EstadoAcao, FormData>(acao, {});
  return (
    <form
      className={cn("flex flex-col gap-3", className)}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => executar(fd));
      }}
    >
      {estado.erro && <Alert variant="destructive">{estado.erro}</Alert>}
      {estado.ok && <Alert>{estado.ok}</Alert>}
      {children(pendente)}
    </form>
  );
}
