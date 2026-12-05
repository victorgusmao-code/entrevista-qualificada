import Link from "next/link";

export default function SemAcesso() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-xl font-semibold">Acesso não permitido</h1>
      <p className="text-muted-foreground">Seu perfil não tem permissão para abrir esta tela.</p>
      <Link href="/" className="text-primary hover:underline">
        Voltar ao início
      </Link>
    </main>
  );
}
