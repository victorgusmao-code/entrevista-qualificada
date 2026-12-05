export function EmConstrucao({ titulo, fase, descricao }: { titulo: string; fase: number; descricao: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold">{titulo}</h1>
      <p className="text-muted-foreground">{descricao}</p>
      <p className="mt-4 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        Tela prevista para a Fase {fase}.
      </p>
    </div>
  );
}
