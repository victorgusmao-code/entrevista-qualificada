import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { criarClienteServidor } from "@/lib/supabase/server";
import { sair } from "../actions";
import { FormularioVerificacao } from "./formulario";

async function Conteudo() {
  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: nivel } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (nivel?.currentLevel === "aal2" || nivel?.nextLevel !== "aal2") redirect("/");
  return (
    <>
      <FormularioVerificacao />
      <form action={sair} className="mt-3">
        <Button type="submit" variant="ghost" size="sm" className="w-full">
          Entrar com outro usuário
        </Button>
      </form>
    </>
  );
}

export default function PaginaVerificacao() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Verificação em duas etapas</CardTitle>
        <CardDescription>Abra o aplicativo autenticador do celular e digite o código de 6 dígitos.</CardDescription>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
          <Conteudo />
        </Suspense>
      </CardContent>
    </Card>
  );
}
