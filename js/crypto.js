// Verschlüsselung mit der Web Crypto API: Schlüssel aus PIN bzw. Passwort
// per PBKDF2 (SHA-256), Daten mit AES-GCM (256 Bit).

const ITERATIONS = 310000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const toB64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
export const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

export async function deriveKey(secret, salt, iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptJSON(key, obj) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: toB64(iv), ct: toB64(ct) };
}

// Wirft einen Fehler, wenn der Schlüssel falsch ist (AES-GCM prüft die Integrität).
export async function decryptJSON(key, { iv, ct }) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ct));
  return JSON.parse(dec.decode(pt));
}

// Eigenständiges Paket, z. B. für die Backup-Datei.
export async function sealWithPassword(password, obj, meta = {}) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  const box = await encryptJSON(key, obj);
  return { ...meta, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: toB64(salt), ...box };
}

export async function openWithPassword(password, sealed) {
  const key = await deriveKey(password, fromB64(sealed.salt), sealed.iterations || ITERATIONS);
  return decryptJSON(key, sealed);
}
