import "server-only";
import { cookies } from "next/headers";
import { io } from "next/cache";
import { createServerClient } from "@supabase/ssr";

/** Cliente com a sessão do usuário logado: todas as consultas passam pelo RLS. */
export async function criarClienteServidor() {
  const cookieStore = await cookies();
  // supabase-js lê Date.now(): sinaliza ao Next que é trabalho de requisição, não de prerender
  await io();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (lista) => {
        try {
          lista.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Chamado de Server Component: o proxy renova a sessão.
        }
      },
    },
  });
}
