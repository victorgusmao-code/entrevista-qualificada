import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import { criarClienteServidor } from "@/lib/supabase/server";
import { problemasDaSenha } from "@/lib/auth/senha";

async function redefinir(formData: FormData) {
  "use server";
  const senha = String(formData.get("senha") ?? "");
  const confirmacao = String(formData.get("confirmacao") ?? "");
  if (senha !== confirmacao) redirect("/redefinir-senha?erro=diferentes");
  if (problemasDaSenha(senha).length) redirect("/redefinir-senha?erro=fraca");
  const supabase = await criarClienteServidor();
  const { error } = await supabase.auth.updateUser({ password: senha });
  if (error) redirect("/redefinir-senha?erro=falhou");
  await supabase.rpc("registrar_auditoria", { p_acao: "senha_redefinida", p_entidade: "sessao" });
  await supabase.auth.signOut();
  redirect("/login?motivo=senha_redefinida");
}

const ERROS: Record<string, string> = {
  diferentes: "As senhas não conferem.",
  fraca: "A senha precisa ter pelo menos 10 caracteres, com letra maiúscula, minúscula e número.",
  falhou: "Não foi possível alterar a senha. Solicite um novo link.",
};

export default async function PaginaRedefinirSenha({ searchParams }: PageProps<"/redefinir-senha">) {
  const { erro } = await searchParams;
  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/recuperar-senha");
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Nova senha</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={redefinir} className="flex flex-col gap-4">
          {typeof erro === "string" && ERROS[erro] && <Alert variant="destructive">{ERROS[erro]}</Alert>}
          <div className="flex flex-col gap-2">
            <Label htmlFor="senha">Nova senha</Label>
            <Input id="senha" name="senha" type="password" autoComplete="new-password" required minLength={10} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="confirmacao">Confirme a nova senha</Label>
            <Input id="confirmacao" name="confirmacao" type="password" autoComplete="new-password" required />
          </div>
          <p className="text-xs text-muted-foreground">Mínimo de 10 caracteres, com letra maiúscula, minúscula e número.</p>
          <Button type="submit">Salvar</Button>
        </form>
      </CardContent>
    </Card>
  );
}
