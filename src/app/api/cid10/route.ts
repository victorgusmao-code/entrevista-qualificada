import { NextResponse, type NextRequest } from "next/server";
import { obterUsuarioAtual } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

// Busca na tabela CID-10 (código ou descrição, sem acento). Só entrevistador e Gestão.
export async function GET(request: NextRequest) {
  const usuario = await obterUsuarioAtual();
  if (!usuario || !["entrevistador", "gestao"].includes(usuario.perfil)) {
    return NextResponse.json({ erro: "Sem acesso" }, { status: 403 });
  }
  const termo = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  if (termo.length < 2) return NextResponse.json([]);
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("buscar_cid10", { termo, limite: 15 });
  if (error) return NextResponse.json({ erro: "Falha na busca" }, { status: 500 });
  return NextResponse.json((data ?? []).map((c: { codigo: string; descricao: string }) => ({ codigo: c.codigo, descricao: c.descricao })));
}
