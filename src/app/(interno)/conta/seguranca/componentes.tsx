"use client";

import { useActionState, useState, useTransition } from "react";
import { confirmarAtivacao, desativar, iniciarAtivacao, type EstadoAtivacao } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";

function CampoCodigo({ id }: { id: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Código de 6 dígitos</Label>
      <Input id={id} name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required className="w-40" />
    </div>
  );
}

export function Ativar() {
  const [inicio, setInicio] = useState<EstadoAtivacao>({});
  const [carregando, iniciar] = useTransition();
  const [estado, acao, pendente] = useActionState<EstadoAtivacao, FormData>(confirmarAtivacao, {});

  if (estado.concluido) {
    return <Alert>Verificação em duas etapas ativada. A partir do próximo login, o sistema vai pedir o código.</Alert>;
  }
  if (!inicio.fatorId) {
    return (
      <div className="flex flex-col gap-3">
        {inicio.erro && <Alert variant="destructive">{inicio.erro}</Alert>}
        <Button className="w-fit" disabled={carregando} onClick={() => iniciar(async () => setInicio(await iniciarAtivacao()))}>
          {carregando ? "Preparando..." : "Ativar verificação em duas etapas"}
        </Button>
      </div>
    );
  }
  return (
    <form action={acao} className="flex flex-col gap-4">
      <input type="hidden" name="fatorId" value={inicio.fatorId} />
      {estado.erro && <Alert variant="destructive">{estado.erro}</Alert>}
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        <li>Instale um aplicativo autenticador no celular (Google Authenticator, Microsoft Authenticator ou similar).</li>
        <li>No aplicativo, adicione uma conta lendo o QR code abaixo.</li>
        <li>Digite o código de 6 dígitos que o aplicativo mostrar.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={inicio.qr} alt="QR code para o aplicativo autenticador" width={180} height={180} className="rounded border bg-white p-2" />
      <p className="text-sm text-muted-foreground">
        Sem câmera? Digite esta chave no aplicativo: <code data-segredo-2fa className="font-mono">{inicio.segredo}</code>
      </p>
      <CampoCodigo id="codigo-ativacao" />
      <Button type="submit" className="w-fit" disabled={pendente}>
        {pendente ? "Confirmando..." : "Confirmar e ativar"}
      </Button>
    </form>
  );
}

export function Desativar() {
  const [estado, acao, pendente] = useActionState<{ erro?: string }, FormData>(desativar, {});
  return (
    <form action={acao} className="flex flex-col gap-3">
      {estado.erro && <Alert variant="destructive">{estado.erro}</Alert>}
      <CampoCodigo id="codigo-desativacao" />
      <Button type="submit" variant="outline" className="w-fit" disabled={pendente}>
        {pendente ? "Desativando..." : "Desativar verificação em duas etapas"}
      </Button>
    </form>
  );
}
