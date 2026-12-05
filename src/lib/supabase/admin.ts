import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Cliente com service_role: IGNORA o RLS. Usar só no servidor e só para o que o usuário
 * não pode fazer pelo próprio cliente (controle de login, página pública de assinatura,
 * criação de usuários no Auth). Toda ação deve registrar auditoria.
 */
export function criarClienteAdmin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
