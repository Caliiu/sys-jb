import { describe, expect, it } from 'vitest';
import {
  decryptTotpSecret,
  encodeTotpSecret,
  encryptTotpSecret,
  matchingTotpStep,
  newTotpSecret,
  totpAtStep,
  totpEnrollmentUri,
} from './operator-totp.js';

const secret = encodeTotpSecret(Buffer.from('12345678901234567890'));
const authSecret = 'a'.repeat(48);
const operator = 'operator-a';

describe('operator TOTP', () => {
  it('matches RFC 6238 SHA1 vectors truncated to six digits', () => {
    for (const [seconds, expected] of [
      [59, '287082'],
      [1111111109, '081804'],
      [1111111111, '050471'],
      [1234567890, '005924'],
      [2000000000, '279037'],
      [20000000000, '353130'],
    ] as const) {
      expect(totpAtStep(secret, Math.floor(seconds / 30))).toBe(expected);
    }
  });
  it('accepts only six digits in the adjacent windows', () => {
    const now = 3000_000;
    for (const step of [99, 100, 101]) expect(matchingTotpStep(secret, totpAtStep(secret, step), now)).toBe(step);
    expect(matchingTotpStep(secret, totpAtStep(secret, 98), now)).toBeNull();
    for (const code of [undefined, '', '12345', '1234567', 'abcdef', ' 287082'])
      expect(matchingTotpStep(secret, code, now)).toBeNull();
  });
  it('generates 160-bit secrets and a standard enrollment URI', () => {
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    const uri = new URL(totpEnrollmentUri(secret, 'a@example.test'));
    expect(uri.protocol).toBe('otpauth:');
    expect(uri.searchParams.get('secret')).toBe(secret);
    expect(uri.searchParams.get('period')).toBe('30');
  });
  it('authenticates ciphertext, owner and key, with a unique nonce', () => {
    const encrypted = encryptTotpSecret(secret, authSecret, operator);
    expect(encrypted).not.toContain(secret);
    expect(encryptTotpSecret(secret, authSecret, operator)).not.toBe(encrypted);
    expect(decryptTotpSecret(encrypted, authSecret, operator)).toBe(secret);
    expect(() => decryptTotpSecret(encrypted, authSecret, 'operator-b')).toThrow();
    expect(() => decryptTotpSecret(encrypted, 'b'.repeat(48), operator)).toThrow();
    const parts = encrypted.split('.');
    parts[2] = Buffer.alloc(32).toString('base64url');
    expect(() => decryptTotpSecret(parts.join('.'), authSecret, operator)).toThrow();
  });
});
