const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const randomToken = (): string => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/**
 * Plain SHA-256 is enough here because everything hashed with it is random and
 * long. It would not be for a password someone made up.
 */
export async function hash(value: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

// Crockford base32: no I, L, O or U, so a code survives being read aloud.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** `length` characters of 5 random bits each, grouped for reading. */
export function randomCode(length: number, group: number): string {
  let code = '';
  for (const byte of crypto.getRandomValues(new Uint8Array(length))) code += ALPHABET[byte & 31];
  return code.match(new RegExp(`.{1,${group}}`, 'g'))!.join('-');
}

/** Undoes what people do when they retype a code. */
export const normalizeCode = (code: string): string =>
  code.toUpperCase().replace(/[^0-9A-Z]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');
