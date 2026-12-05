import Link from "next/link";
import { headers } from "next/headers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import { criarClienteServidor } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

async function enviar(formData: FormData) {
  "use server";
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (email) {
    const origem = process.env.NEXT_PUBLIC_APP_URL ?? (await headers()).get("origin") ?? "";
    const supabase = await criarClienteServidor();
    // Resposta sempre igual, exista ou não o e-mail (não revela cadastro)
    await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origem}/auth/callback?proximo=/redefinir-senha` });
  }
  redirect("/recuperar-senha?enviado=1");
}

export default async function PaginaRecuperarSenha({ searchParams }: PageProps<"/recuperar-senha">) {
  const { enviado } = await searchParams;
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Recuperar senha</CardTitle>
        <CardDescription>Enviaremos um link para criar uma nova senha.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {enviado ? (
          <Alert>Se o e-mail estiver cadastrado, você receberá o link em instantes.</Alert>
        ) : (
          <form action={enviar} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">E-mail</Label>
              <Input id="email" name="email" type="email" required />
            </div>
            <Button type="submit">Enviar link</Button>
          </form>
        )}
        <Link href="/login" className="text-center text-sm text-primary hover:underline">
          Voltar ao login
        </Link>
      </CardContent>
    </Card>
  );
}
