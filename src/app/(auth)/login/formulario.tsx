"use client";

import { useActionState } from "react";
import Link from "next/link";
import { entrar, type EstadoLogin } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";

export function FormularioLogin({ aviso }: { aviso?: string }) {
  const [estado, acao, pendente] = useActionState<EstadoLogin, FormData>(entrar, {});
  return (
    <form action={acao} className="flex flex-col gap-4">
      {aviso && <Alert>{aviso}</Alert>}
      {estado.erro && <Alert variant="destructive">{estado.erro}</Alert>}
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">E-mail</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="senha">Senha</Label>
        <Input id="senha" name="senha" type="password" autoComplete="current-password" required />
      </div>
      <Button type="submit" disabled={pendente}>
        {pendente ? "Entrando..." : "Entrar"}
      </Button>
      <Link href="/recuperar-senha" className="text-center text-sm text-primary hover:underline">
        Esqueci minha senha
      </Link>
    </form>
  );
}
