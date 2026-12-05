import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { hashToken, tokenComFormatoValido } from "./segredos";

export type EnvioAberto = {
  valida: true;
  id: string;
  beneficiario_id: string;
  declaracao_id: string;
  termo_cpt_id: string | null;
  nome: string;
  documentos: { nome: string; caminho: string }[];
  codigo_confirmado: boolean;
  codigo_enviado: boolean;
  expira_em: string;
};

/** Abre o envio pelo token do link. Qualquer problema vira "indisponível", sem detalhe (seção 8, item 7). */
export async function abrirEnvio(token: string): Promise<EnvioAberto | null> {
  if (!tokenComFormatoValido(token)) return null;
  const { data, error } = await criarClienteAdmin().rpc("assinatura_abrir", { p_token_hash: hashToken(token) });
  if (error || !data?.valida) return null;
  return data as EnvioAberto;
}
