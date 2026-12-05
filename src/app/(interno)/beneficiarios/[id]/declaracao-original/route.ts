import { NextResponse, type NextRequest } from "next/server";
import { criarClienteServidor } from "@/lib/supabase/server";
import { obterUsuarioAtual } from "@/lib/auth/sessao";

// Abre o PDF da declaração original por URL assinada de curta duração, com registro em auditoria.
export async function GET(request: NextRequest, ctx: RouteContext<"/beneficiarios/[id]/declaracao-original">) {
  const { id } = await ctx.params;
  const usuario = await obterUsuarioAtual();
  if (!usuario || !["entrevistador", "gestao"].includes(usuario.perfil)) {
    return new NextResponse("Não encontrado", { status: 404 });
  }
  const supabase = await criarClienteServidor();
  const { data: decl } = await supabase
    .from("declaracao")
    .select("id, anexo_path")
    .eq("beneficiario_id", id)
    .eq("numero_versao", 1)
    .maybeSingle();
  if (!decl?.anexo_path) return new NextResponse("Não encontrado", { status: 404 });
  const { data, error } = await supabase.storage.from("documentos").createSignedUrl(decl.anexo_path, 120);
  if (error || !data) return new NextResponse("Arquivo indisponível. Ele pode ter sido descartado pela política de retenção.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  await supabase.rpc("registrar_auditoria", {
    p_acao: "download",
    p_entidade: "declaracao",
    p_registro_id: decl.id,
    p_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
  });
  return NextResponse.redirect(data.signedUrl);
}
