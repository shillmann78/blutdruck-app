// Verschlüsselter Datentresor im lokalen Speicher des Browsers.
// Auf dem Gerät liegt nur Chiffretext; der Schlüssel existiert nur im Arbeitsspeicher,
// solange die App entsperrt ist.

import { deriveKey, encryptJSON, decryptJSON, randomBytes, toB64, fromB64 } from './crypto.js';

const KEY = 'bp.vault.v1';

export const EMPTY_DATA = () => ({
  readings: [],
  settings: { target: { sys: 135, dia: 85 }, autoLockSeconds: 60, lastBackup: null },
});

export function hasVault() {
  return !!localStorage.getItem(KEY);
}

export class Vault {
  constructor(key, salt) {
    this.key = key;
    this.salt = salt;
  }

  static async create(pin, data = EMPTY_DATA()) {
    const salt = randomBytes(16);
    const vault = new Vault(await deriveKey(pin, salt), salt);
    await vault.save(data);
    return vault;
  }

  // Liefert { vault, data } oder wirft bei falscher PIN.
  static async open(pin) {
    const raw = JSON.parse(localStorage.getItem(KEY));
    const salt = fromB64(raw.salt);
    const key = await deriveKey(pin, salt);
    const data = await decryptJSON(key, raw);
    return { vault: new Vault(key, salt), data };
  }

  async save(data) {
    const box = await encryptJSON(this.key, data);
    localStorage.setItem(KEY, JSON.stringify({ v: 1, salt: toB64(this.salt), ...box }));
  }

  async changePin(newPin, data) {
    this.salt = randomBytes(16);
    this.key = await deriveKey(newPin, this.salt);
    await this.save(data);
  }
}

export function wipe() {
  localStorage.removeItem(KEY);
}

export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (_) { /* nicht unterstützt */ }
  return false;
}
