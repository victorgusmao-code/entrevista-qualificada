import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { COOKIE_INATIVIDADE_MIN, COOKIE_ULTIMA_ATIVIDADE, INATIVIDADE_PADRAO_MIN } from "@/lib/auth/constantes";

const ROTAS_PUBLICAS = ["/login", "/recuperar-senha", "/redefinir-senha", "/auth/callback", "/assinar", "/api/rotinas"];

function ehPublica(caminho: string) {
  return ROTAS_PUBLICAS.some((r) => caminho === r || caminho.startsWith(r + "/"));
}

export async function proxy(request: NextRequest) {
  let resposta = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (lista) => {
          lista.forEach(({ name, value }) => request.cookies.set(name, value));
          resposta = NextResponse.next({ request });
          lista.forEach(({ name, value, options }) => resposta.cookies.set(name, value, options));
        },
      },
    },
  );

  // Renova a sessão (não colocar código entre createServerClient e getUser)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const caminho = request.nextUrl.pathname;

  if (!user) {
    if (ehPublica(caminho)) return resposta;
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Expiração por inatividade
  const agora = Date.now();
  const limiteMin = Number(request.cookies.get(COOKIE_INATIVIDADE_MIN)?.value) || INATIVIDADE_PADRAO_MIN;
  const ultima = Number(request.cookies.get(COOKIE_ULTIMA_ATIVIDADE)?.value);
  if (ultima && agora - ultima > limiteMin * 60_000) {
    await supabase.auth.signOut({ scope: "local" });
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "?motivo=inatividade";
    const redirecionamento = NextResponse.redirect(url);
    resposta.cookies.getAll().forEach((c) => redirecionamento.cookies.set(c));
    redirecionamento.cookies.delete(COOKIE_ULTIMA_ATIVIDADE);
    return redirecionamento;
  }

  // Verificação em duas etapas pendente: só a tela do código fica acessível.
  // (O banco também nega dados a sessões sem o 2FA; ver sessao_com_2fa_valida.)
  if (!ehPublica(caminho)) {
    const { data: nivel } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (nivel?.nextLevel === "aal2" && nivel.currentLevel !== "aal2") {
      const url = request.nextUrl.clone();
      url.pathname = "/login/verificacao";
      url.search = "";
      const redirecionamento = NextResponse.redirect(url);
      resposta.cookies.getAll().forEach((c) => redirecionamento.cookies.set(c));
      return redirecionamento;
    }
  }

  if (!ehPublica(caminho) || caminho === "/login") {
    resposta.cookies.set(COOKIE_ULTIMA_ATIVIDADE, String(agora), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
  }

  return resposta;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
