import { NextResponse, type NextRequest } from "next/server";
import { criarClienteServidor } from "@/lib/supabase/server";
import { obterUsuarioAtual } from "@/lib/auth/sessao";

// Gravação da entrevista: URL assinada de poucos minutos, com registro em auditoria.
export async function GET(request: NextRequest, ctx: RouteContext<"/beneficiarios/[id]/gravacao/[entrevista]">) {
  const { id, entrevista } = await ctx.params;
  const usuario = await obterUsuarioAtual();
  if (!usuario || !["entrevistador", "gestao"].includes(usuario.perfil)) {
    return new NextResponse("Não encontrado", { status: 404 });
  }
  const supabase = await criarClienteServidor();
  const { data: e } = await supabase
    .from("entrevista")
    .select("id, gravacao_path")
    .eq("id", entrevista)
    .eq("beneficiario_id", id)
    .maybeSingle();
  if (!e?.gravacao_path) return new NextResponse("Não encontrado", { status: 404 });
  const { data, error } = await supabase.storage.from("gravacoes").createSignedUrl(e.gravacao_path, 300);
  if (error || !data) return new NextResponse("Arquivo indisponível. Ele pode ter sido descartado pela política de retenção.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  await supabase.rpc("registrar_auditoria", {
    p_acao: "download",
    p_entidade: "entrevista",
    p_registro_id: e.id,
    p_detalhes: { gravacao: true },
    p_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
  });
  return NextResponse.redirect(data.signedUrl);
}
