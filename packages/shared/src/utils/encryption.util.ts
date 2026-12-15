// packages/shared/src/utils/encryption.util.ts
//
// Cifrado de PII at-rest con AES-256-GCM (AEAD) e IV aleatorio por operación.
// Formato: `ivHex:authTagHex:ciphertextHex` (autocontenido, solo requiere la llave).
//
// Como el IV es aleatorio, el mismo valor cifra distinto cada vez: para buscar por
// igualdad se guarda además un hash HMAC determinístico (ver hash.util.ts).
//
// Generar AES_KEY: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

import crypto from 'node:crypto';
import env from '../config/env';

const { crypto: cryptoConfig } = env;

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // recomendado para GCM
const KEY_BYTES = 32;
const PARTS = 3;

let cachedKey: Buffer | null = null;

const getKey = (): Buffer => {
  if (!cachedKey) {
    if (!cryptoConfig.aesKey) {
      throw new Error('AES_KEY no configurada: este servicio no puede cifrar/descifrar PII');
    }
    cachedKey = Buffer.from(cryptoConfig.aesKey, 'hex');
    if (cachedKey.length !== KEY_BYTES) {
      throw new Error('AES_KEY debe tener 32 bytes (64 caracteres hex)');
    }
  }
  return cachedKey;
};

class EncryptionUtil {
  /** Texto plano → `iv:authTag:ciphertext` en hex. `null`/`undefined` pasan tal cual. */
  static encrypt(data: string): string;
  static encrypt(data: string | null | undefined): string | null | undefined;
  static encrypt(data: string | null | undefined): string | null | undefined {
    if (data === null || data === undefined) {
      return data;
    }
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(String(data), 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`;
  }

  /**
   * `iv:authTag:ciphertext` → texto plano.
   * @throws si el formato es inválido o el authTag no valida (dato alterado)
   */
  static decrypt(encrypted: string): string;
  static decrypt(encrypted: string | null | undefined): string | null | undefined;
  static decrypt(encrypted: string | null | undefined): string | null | undefined {
    if (!encrypted) {
      return encrypted;
    }
    const parts = encrypted.split(':');
    if (parts.length !== PARTS) {
      throw new Error('Formato de dato cifrado inválido');
    }
    const [ivHex = '', tagHex = '', dataHex = ''] = parts;
    const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  }

  /** Igual que decrypt pero retorna null en vez de lanzar (para DTOs). */
  static safeDecrypt(encrypted: string | null | undefined): string | null {
    try {
      return EncryptionUtil.decrypt(encrypted) ?? null;
    } catch {
      return null;
    }
  }
}

export = EncryptionUtil;
