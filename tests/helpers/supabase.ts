import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const SENHA_DEV = "Senha@Dev2026";

export const USUARIOS = {
  entrevistador: { id: "11111111-1111-1111-1111-111111111111", email: "entrevistador@exemplo.local" },
  comercial: { id: "22222222-2222-2222-2222-222222222222", email: "comercial@exemplo.local" },
  gestao: { id: "33333333-3333-3333-3333-333333333333", email: "gestao@exemplo.local" },
  admin: { id: "44444444-4444-4444-4444-444444444444", email: "admin@exemplo.local" },
  entrevistador2: { id: "55555555-5555-5555-5555-555555555555", email: "entrevistador2@exemplo.local" },
} as const;

export type NomeUsuario = keyof typeof USUARIOS;

// IDs do seed
export const SEED = {
  operadora: "aaaaaaaa-0000-0000-0000-000000000001",
  modeloDeclaracao: "aaaaaaaa-0000-0000-0000-000000000011",
  benefMaria: "cccccccc-0000-0000-0000-000000000001", // Equipe A (Ana)
  benefJoao: "cccccccc-0000-0000-0000-000000000002", // sem entrevistador
  benefPedro: "cccccccc-0000-0000-0000-000000000003", // Equipe B (Bruno)
  declMaria: "dddddddd-0000-0000-0000-000000000001",
  declPedro: "dddddddd-0000-0000-0000-000000000003",
};

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = () => process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

const cache = new Map<string, SupabaseClient>();

export async function clienteComo(nome: NomeUsuario): Promise<SupabaseClient> {
  const existente = cache.get(nome);
  if (existente) return existente;
  const cliente = createClient(url(), anon(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await cliente.auth.signInWithPassword({
    email: USUARIOS[nome].email,
    password: SENHA_DEV,
  });
  if (error) throw new Error(`Falha no login de ${nome}: ${error.message}`);
  cache.set(nome, cliente);
  return cliente;
}

export function clienteAnonimo(): SupabaseClient {
  return createClient(url(), anon(), { auth: { persistSession: false } });
}

export function clienteServico(): SupabaseClient {
  return createClient(url(), process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

export const TABELAS_SAUDE = [
  "declaracao",
  "alteracao_declaracao",
  "dlp",
  "entrevista",
  "tentativa_contato",
  "dispensa",
  "termo_cpt",
  "assinatura",
  "historico_status",
] as const;

export const TABELAS_CADASTRO = ["proposta", "beneficiario", "lote_importacao"] as const;
