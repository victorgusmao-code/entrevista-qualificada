"use client";

import { startTransition, useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { NOME_PERFIL, type Perfil } from "@/lib/auth/perfis";
import { alternarAtivo, criarUsuario, editarUsuario, type EstadoUsuario } from "./actions";

function useAcao(acao: (e: EstadoUsuario, fd: FormData) => Promise<EstadoUsuario>) {
  const [estado, executar, pendente] = useActionState<EstadoUsuario, FormData>(acao, {});
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => executar(fd));
  };
  return { estado, pendente, onSubmit };
}

function Mensagens({ estado }: { estado: EstadoUsuario }) {
  return (
    <>
      {estado.erro && <Alert variant="destructive">{estado.erro}</Alert>}
      {estado.ok && (
        <Alert>
          {estado.ok}
          {estado.senha && (
            <div className="mt-2">
              Senha temporária: <code className="rounded bg-muted px-1.5 py-0.5 font-mono" data-senha-temporaria>{estado.senha}</code>
            </div>
          )}
        </Alert>
      )}
    </>
  );
}

const opcoesPerfil = (quem: Perfil) => (Object.keys(NOME_PERFIL) as Perfil[]).filter((p) => quem === "admin" || p !== "admin");

export function FormNovoUsuario({ quem }: { quem: Perfil }) {
  const { estado, pendente, onSubmit } = useAcao(criarUsuario);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <Mensagens estado={estado} />
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_11rem_10rem_auto] md:items-end">
        <div className="flex flex-col gap-1.5"><Label htmlFor="nu-nome">Nome</Label><Input id="nu-nome" name="nome" required /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="nu-email">E-mail</Label><Input id="nu-email" name="email" type="email" required /></div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="nu-perfil">Perfil</Label>
          <Select id="nu-perfil" name="perfil" defaultValue="entrevistador">
            {opcoesPerfil(quem).map((p) => <option key={p} value={p}>{NOME_PERFIL[p]}</option>)}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="nu-equipe">Equipe</Label><Input id="nu-equipe" name="equipe" placeholder="ex.: Equipe A" /></div>
        <Button type="submit" disabled={pendente}>{pendente ? "Criando..." : "Criar usuário"}</Button>
      </div>
    </form>
  );
}

type Linha = { id: string; nome: string; email: string; perfil: Perfil; equipe: string | null; ativo: boolean };

export function LinhaUsuario({ u, quem, eu }: { u: Linha; quem: Perfil; eu: boolean }) {
  const [editando, setEditando] = useState(false);
  const edicao = useAcao(editarUsuario);
  const ativacao = useAcao(alternarAtivo);
  const podeMexer = (quem === "admin" || u.perfil !== "admin") && !eu;
  return (
    <li className="flex flex-col gap-2 py-3" data-usuario={u.email}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className={u.ativo ? "font-medium" : "font-medium text-muted-foreground line-through"}>{u.nome}</div>
          <div className="text-xs text-muted-foreground">
            {u.email} · {NOME_PERFIL[u.perfil]}{u.equipe ? ` · ${u.equipe}` : ""}{u.ativo ? "" : " · inativo"}{eu ? " · você" : ""}
          </div>
        </div>
        {podeMexer && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" type="button" onClick={() => setEditando((v) => !v)}>{editando ? "Fechar" : "Editar"}</Button>
            <form onSubmit={ativacao.onSubmit}>
              <input type="hidden" name="id" value={u.id} />
              <input type="hidden" name="ativo" value={String(!u.ativo)} />
              <Button size="sm" variant={u.ativo ? "ghost" : "outline"} type="submit" disabled={ativacao.pendente}>{u.ativo ? "Desativar" : "Reativar"}</Button>
            </form>
          </div>
        )}
      </div>
      <Mensagens estado={ativacao.estado} />
      {editando && (
        <form onSubmit={edicao.onSubmit} className="flex flex-col gap-2 rounded-md border p-3">
          <Mensagens estado={edicao.estado} />
          <input type="hidden" name="id" value={u.id} />
          <div className="grid gap-2 md:grid-cols-[1fr_11rem_10rem_auto] md:items-end">
            <div className="flex flex-col gap-1.5"><Label htmlFor={`nome-${u.id}`}>Nome</Label><Input id={`nome-${u.id}`} name="nome" defaultValue={u.nome} required /></div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`perfil-${u.id}`}>Perfil</Label>
              <Select id={`perfil-${u.id}`} name="perfil" defaultValue={u.perfil}>
                {opcoesPerfil(quem).map((p) => <option key={p} value={p}>{NOME_PERFIL[p]}</option>)}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5"><Label htmlFor={`equipe-${u.id}`}>Equipe</Label><Input id={`equipe-${u.id}`} name="equipe" defaultValue={u.equipe ?? ""} /></div>
            <Button type="submit" size="sm" disabled={edicao.pendente}>Salvar</Button>
          </div>
        </form>
      )}
    </li>
  );
}
