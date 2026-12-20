/** Identificadores y códigos aleatorios con fuente criptográfica (Web Crypto). */
export function uuid(): string {
  return globalThis.crypto.randomUUID();
}

/** Alfabeto sin caracteres ambiguos (0/O, 1/I), idéntico al de la base de datos. */
export const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function pairingCode(length = 8): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => PAIRING_ALPHABET[b % 32]).join('');
}

/** "ABCD-EFGH" para mostrar en pantalla. */
export function formatPairingCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function normalizePairingCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidPairingCode(code: string): boolean {
  return new RegExp(`^[${PAIRING_ALPHABET}]{8}$`).test(code);
}
