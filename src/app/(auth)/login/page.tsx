import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormularioLogin } from "./formulario";

const AVISOS: Record<string, string> = {
  inatividade: "Sua sessão expirou por inatividade. Entre novamente.",
  senha_redefinida: "Senha alterada. Entre com a nova senha.",
};

export default async function PaginaLogin({ searchParams }: PageProps<"/login">) {
  const { motivo } = await searchParams;
  const aviso = typeof motivo === "string" ? AVISOS[motivo] : undefined;
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Entrevista Qualificada</CardTitle>
        <CardDescription>Acesso restrito. Use seu e-mail e senha individuais.</CardDescription>
      </CardHeader>
      <CardContent>
        <FormularioLogin aviso={aviso} />
      </CardContent>
    </Card>
  );
}
