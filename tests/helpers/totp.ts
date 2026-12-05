import { createHmac } from "node:crypto";

function base32(segredo: string): Buffer {
  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const limpo = segredo.replace(/=+$/, "").replace(/\s/g, "").toUpperCase();
  let bits = "";
  for (const c of limpo) bits += alfabeto.indexOf(c).toString(2).padStart(5, "0");
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** Código TOTP (RFC 6238: SHA-1, 30 s, 6 dígitos), para os testes de verificação em duas etapas. */
export function codigoTotp(segredo: string, quando = Date.now()): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(Math.floor(quando / 1000 / 30)));
  const hmac = createHmac("sha1", base32(segredo)).update(contador).digest();
  const desloc = hmac[hmac.length - 1] & 0xf;
  const n = (hmac.readUInt32BE(desloc) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, "0");
}
