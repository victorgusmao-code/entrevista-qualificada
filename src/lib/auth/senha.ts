/** Política de senha forte (espelha supabase/config.jsonc: mínimo 10, maiúscula, minúscula e número). */
export function problemasDaSenha(senha: string): string[] {
  const problemas: string[] = [];
  if (senha.length < 10) problemas.push("ter pelo menos 10 caracteres");
  if (!/[a-z]/.test(senha)) problemas.push("ter uma letra minúscula");
  if (!/[A-Z]/.test(senha)) problemas.push("ter uma letra maiúscula");
  if (!/[0-9]/.test(senha)) problemas.push("ter um número");
  return problemas;
}
