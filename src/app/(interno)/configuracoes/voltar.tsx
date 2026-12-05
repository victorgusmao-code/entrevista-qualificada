import Link from "next/link";

export function Cabecalho({ titulo, descricao, voltar = "/configuracoes", rotuloVoltar = "Configurações" }: { titulo: string; descricao?: string; voltar?: string; rotuloVoltar?: string }) {
  return (
    <div>
      <Link href={voltar} className="text-sm text-primary hover:underline">← {rotuloVoltar}</Link>
      <h1 className="text-2xl font-semibold">{titulo}</h1>
      {descricao && <p className="text-muted-foreground">{descricao}</p>}
    </div>
  );
}
