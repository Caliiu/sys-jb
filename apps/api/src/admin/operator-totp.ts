// TypeScript, operator-totp.ts, Node.js 20+: RFC 6238 and authenticated encryption for operator MFA.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_PERIOD_SECONDS = 30;

export function encodeTotpSecret(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let encoded = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      encoded += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) encoded += ALPHABET[(value << (5 - bits)) & 31];
  return encoded;
}

function decodeSecret(secret: string): Buffer {
  if (!/^[A-Z2-7]{32}$/.test(secret)) throw new Error('Invalid TOTP secret');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of secret) {
    value = (value << 5) | ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function newTotpSecret(): string {
  return encodeTotpSecret(randomBytes(20));
}

export function totpAtStep(secret: string, step: number): string {
  if (!Number.isSafeInteger(step) || step < 0) throw new Error('Invalid TOTP step');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', decodeSecret(secret)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  const number = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}

/** Returns the newest matching step; the database atomically rejects already consumed steps. */
export function matchingTotpStep(secret: string, otp: string | undefined, nowMs = Date.now()): number | null {
  if (!otp || !/^\d{6}$/.test(otp)) return null;
  const current = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  let matched: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    if (step >= 0 && timingSafeEqual(Buffer.from(totpAtStep(secret, step)), Buffer.from(otp))) matched = step;
  }
  return matched;
}

function encryptionKey(authSecret: string): Buffer {
  if (authSecret.length < 32) throw new Error('AUTH_SECRET must contain at least 32 characters');
  return Buffer.from(hkdfSync('sha256', authSecret, 'sysjb/operator-mfa/v1', 'totp-secret', 32));
}

/** Binding the ciphertext to its operator prevents swapping secrets between accounts. */
export function encryptTotpSecret(secret: string, authSecret: string, operatorId: string): string {
  decodeSecret(secret);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(authSecret), nonce);
  cipher.setAAD(Buffer.from(`sysjb/operator-mfa/v1:${operatorId}`));
  const ciphertext = Buffer.concat([cipher.update(secret, 'ascii'), cipher.final()]);
  return [
    'v1',
    nonce.toString('base64url'),
    ciphertext.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
  ].join('.');
}

export function decryptTotpSecret(encrypted: string, authSecret: string, operatorId: string): string {
  const [version, nonce, ciphertext, tag, extra] = encrypted.split('.');
  if (version !== 'v1' || !nonce || !ciphertext || !tag || extra !== undefined)
    throw new Error('Invalid MFA ciphertext');
  const iv = Buffer.from(nonce, 'base64url');
  const authTag = Buffer.from(tag, 'base64url');
  if (iv.length !== 12 || authTag.length !== 16) throw new Error('Invalid MFA ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(authSecret), iv);
  decipher.setAAD(Buffer.from(`sysjb/operator-mfa/v1:${operatorId}`));
  decipher.setAuthTag(authTag);
  const secret = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString(
    'ascii',
  );
  decodeSecret(secret);
  return secret;
}

export function totpEnrollmentUri(secret: string, email: string): string {
  decodeSecret(secret);
  const query = new URLSearchParams({ secret, issuer: 'SYSJB', algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${encodeURIComponent(`SYSJB:${email}`)}?${query}`;
}
