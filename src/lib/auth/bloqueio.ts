export type Tentativa = { sucesso: boolean; data_hora: string };

/**
 * Está bloqueado se as últimas `limite` tentativas (mais recentes primeiro) foram todas falhas,
 * e a mais recente delas aconteceu há menos de `minutosBloqueio`.
 */
export function loginBloqueado(
  tentativasRecentes: Tentativa[],
  limite: number,
  minutosBloqueio: number,
  agora: Date = new Date(),
): { bloqueado: boolean; liberaEm?: Date } {
  const ultimas = tentativasRecentes.slice(0, limite);
  if (ultimas.length < limite || ultimas.some((t) => t.sucesso)) return { bloqueado: false };
  const liberaEm = new Date(new Date(ultimas[0].data_hora).getTime() + minutosBloqueio * 60_000);
  return liberaEm > agora ? { bloqueado: true, liberaEm } : { bloqueado: false };
}
