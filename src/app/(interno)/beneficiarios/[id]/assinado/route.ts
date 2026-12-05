import { NextResponse, type NextRequest } from "next/server";
import { criarClienteServidor } from "@/lib/supabase/server";
import { obterUsuarioAtual } from "@/lib/auth/sessao";

// PDF assinado (documentos + página de evidências): URL assinada curta, com auditoria.
export async function GET(request: NextRequest, ctx: RouteContext<"/beneficiarios/[id]/assinado">) {
  const { id } = await ctx.params;
  const usuario = await obterUsuarioAtual();
  if (!usuario || !["entrevistador", "gestao"].includes(usuario.perfil)) return new NextResponse("Não encontrado", { status: 404 });
  const supabase = await criarClienteServidor();
  const { data: a } = await supabase
    .from("assinatura")
    .select("id, pdf_assinado_path")
    .eq("beneficiario_id", id)
    .eq("status", "assinada")
    .maybeSingle();
  if (!a?.pdf_assinado_path) return new NextResponse("Não encontrado", { status: 404 });
  const { data, error } = await supabase.storage.from("documentos").createSignedUrl(a.pdf_assinado_path, 120);
  if (error || !data) return new NextResponse("Arquivo indisponível. Ele pode ter sido descartado pela política de retenção.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  await supabase.rpc("registrar_auditoria", {
    p_acao: "download",
    p_entidade: "assinatura",
    p_registro_id: a.id,
    p_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
  });
  return NextResponse.redirect(data.signedUrl);
}
