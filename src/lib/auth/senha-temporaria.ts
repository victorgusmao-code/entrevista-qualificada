import { randomInt } from "node:crypto";

const GRUPOS = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "@#%&*!?"];

/** Senha temporária forte (14 caracteres, todos os grupos), mostrada uma vez para quem criou o usuário. */
export function gerarSenhaTemporaria(): string {
  const todos = GRUPOS.join("");
  const chars = GRUPOS.map((g) => g[randomInt(g.length)]);
  while (chars.length < 14) chars.push(todos[randomInt(todos.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
