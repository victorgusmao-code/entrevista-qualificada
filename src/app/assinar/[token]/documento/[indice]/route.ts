import { NextResponse } from "next/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { abrirEnvio } from "@/lib/assinatura/publico";

// Documento do envio para o beneficiário ler; só depois de confirmar o código.
export async function GET(_: Request, ctx: RouteContext<"/assinar/[token]/documento/[indice]">) {
  const { token, indice } = await ctx.params;
  const envio = await abrirEnvio(token);
  const doc = envio?.codigo_confirmado ? envio.documentos[Number(indice)] : undefined;
  if (!envio || !doc) return new NextResponse("Documento indisponível", { status: 404 });
  const { data, error } = await criarClienteAdmin().storage.from("documentos").download(doc.caminho);
  if (error || !data) return new NextResponse("Documento indisponível", { status: 404 });
  return new NextResponse(data, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="documento-${Number(indice) + 1}.pdf"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
