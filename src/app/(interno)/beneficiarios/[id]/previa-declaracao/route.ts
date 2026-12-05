import { NextResponse } from "next/server";
import { obterUsuarioAtual } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { declaracaoAtual } from "@/lib/assinatura/dados";
import { gerarPdfDeclaracao } from "@/lib/assinatura/pdf-declaracao";

// Prévia do PDF da declaração que o beneficiário vai assinar (versão mais recente, sem comparativo)
export async function GET(_: Request, ctx: RouteContext<"/beneficiarios/[id]/previa-declaracao">) {
  const { id } = await ctx.params;
  const usuario = await obterUsuarioAtual();
  if (!usuario || !["entrevistador", "gestao"].includes(usuario.perfil)) return new NextResponse("Não encontrado", { status: 404 });
  const supabase = await criarClienteServidor();
  const atual = await declaracaoAtual(supabase, id);
  if (!atual) return new NextResponse("Não encontrado", { status: 404 });
  const pdf = await gerarPdfDeclaracao(atual.dados);
  await supabase.rpc("registrar_auditoria", { p_acao: "visualizar", p_entidade: "declaracao", p_registro_id: atual.declaracaoId, p_detalhes: { previa: true } });
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=previa-declaracao.pdf", "Cache-Control": "no-store" },
  });
}
