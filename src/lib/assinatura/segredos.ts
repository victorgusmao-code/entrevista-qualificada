import { createHash, randomBytes, randomInt } from "node:crypto";

/** Token do link de assinatura: só o hash vai para o banco; o token em claro vai apenas no e-mail. */
export function gerarToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(`token:${token}`).digest("hex");
}

/** Código de 6 dígitos enviado por SMS/WhatsApp. */
export function gerarCodigo(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashCodigo(assinaturaId: string, codigo: string): string {
  return createHash("sha256").update(`codigo:${assinaturaId}:${codigo.trim()}`).digest("hex");
}

export function sha256(dados: Uint8Array): string {
  return createHash("sha256").update(dados).digest("hex");
}

export function tokenComFormatoValido(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** "11987654321" -> "(11) *****-4321" */
export function mascararTelefone(telefone: string): string {
  const d = telefone.replace(/\D/g, "");
  if (d.length < 4) return "****";
  const nacional = d.length > 11 ? d.slice(-11) : d;
  const ddd = nacional.length >= 10 ? `(${nacional.slice(0, 2)}) ` : "";
  return `${ddd}*****-${d.slice(-4)}`;
}
