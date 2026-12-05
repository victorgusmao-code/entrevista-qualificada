import { NextResponse, type NextRequest } from "next/server";
import { criarClienteServidor } from "@/lib/supabase/server";
import { obterUsuarioAtual } from "@/lib/auth/sessao";

// PDF do Termo de CPT: URL assinada de curta duração, com registro em auditoria.
export async function GET(request: NextRequest, ctx: RouteContext<"/beneficiarios/[id]/termo/[termo]">) {
  const { id, termo } = await ctx.params;
  const usuario = await obterUsuarioAtual();
  if (!usuario || !["entrevistador", "gestao"].includes(usuario.perfil)) {
    return new NextResponse("Não encontrado", { status: 404 });
  }
  const supabase = await criarClienteServidor();
  const { data: t } = await supabase.from("termo_cpt").select("id, pdf_path").eq("id", termo).eq("beneficiario_id", id).maybeSingle();
  if (!t?.pdf_path) return new NextResponse("Não encontrado", { status: 404 });
  const { data, error } = await supabase.storage.from("documentos").createSignedUrl(t.pdf_path, 120);
  if (error || !data) return new NextResponse("Não encontrado", { status: 404 });
  await supabase.rpc("registrar_auditoria", {
    p_acao: "download",
    p_entidade: "termo_cpt",
    p_registro_id: t.id,
    p_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
  });
  return NextResponse.redirect(data.signedUrl);
}
