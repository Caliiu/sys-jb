import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import type { PasswordService } from '../auth/password.service.js';
import type { LoginThrottleService } from '../auth/login-throttle.service.js';
import type { AppConfig } from '../config/config.js';
import type { DatabaseService } from '../database/database.service.js';
import { OperatorAuthService } from './operator-auth.service.js';
import { encryptTotpSecret, newTotpSecret, totpAtStep } from './operator-totp.js';

function setup() {
  const config = { authSecret: 'a'.repeat(48) } as AppConfig;
  const secret = newTotpSecret();
  const account = {
    id: '00000000-0000-4000-8000-000000000001',
    tenantId: '00000000-0000-4000-8000-000000000002',
    name: 'Operator',
    email: 'a@example.test',
    role: 'MANAGER' as const,
    active: true,
    passwordHash: 'hash',
    tenant: { active: true },
    mfaEnrolledAt: new Date(),
    mfaSecretCiphertext: '' as string | null,
  };
  account.mfaSecretCiphertext = encryptTotpSecret(secret, config.authSecret, account.id);
  const tx = { $queryRaw: vi.fn().mockResolvedValue([{ consumed: true }]), operatorSession: { create: vi.fn() } };
  const failures = { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), create: vi.fn() };
  const db = {
    client: { operatorLoginFailure: failures, $transaction: vi.fn().mockResolvedValue([]) },
    withLookup: vi.fn().mockResolvedValue(account),
    withTenant: vi.fn(async (_id: string, fn: (transaction: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const passwords = { verify: vi.fn().mockResolvedValue(true), verifyDummy: vi.fn().mockResolvedValue(false) };
  const throttle = {
    identifierHash: vi.fn().mockReturnValue('identifier'),
    windowStart: vi.fn().mockReturnValue(new Date(0)),
    assertNotLocked: vi.fn(),
  };
  const service = new OperatorAuthService(
    db as unknown as DatabaseService,
    passwords as unknown as PasswordService,
    throttle as unknown as LoginThrottleService,
    config,
  );
  const input = {
    email: account.email,
    password: 'password',
    otp: totpAtStep(secret, Math.floor(Date.now() / 30_000)),
  };
  return { service, input, account, db, tx, passwords };
}

describe('mandatory operator MFA authentication', () => {
  it('rejects missing MFA, wrong password and missing enrollment without creating sessions', async () => {
    const missing = setup();
    await expect(missing.service.login({ ...missing.input, otp: undefined })).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(missing.tx.operatorSession.create).not.toHaveBeenCalled();
    const unconfigured = setup();
    unconfigured.account.mfaSecretCiphertext = null;
    await expect(unconfigured.service.login(unconfigured.input)).rejects.toMatchObject({ statusCode: 401 });
    const wrong = setup();
    wrong.passwords.verify.mockResolvedValue(false);
    await expect(wrong.service.login(wrong.input)).rejects.toMatchObject({ statusCode: 401 });
    expect(unconfigured.tx.operatorSession.create).not.toHaveBeenCalled();
    expect(wrong.tx.operatorSession.create).not.toHaveBeenCalled();
  });
  it('consumes OTP in the same transaction before creating an MFA-marked session', async () => {
    const { service, input, tx } = setup();
    const response = await service.login(input);
    expect(response.token).toHaveLength(43);
    expect(JSON.stringify(response)).not.toMatch(/mfaSecret|mfaEnrolled|passwordHash/);
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(tx.operatorSession.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ mfaVerifiedAt: expect.any(Date) }),
    });
  });
  it('rejects consumed codes without issuing a session', async () => {
    const { service, input, tx } = setup();
    tx.$queryRaw.mockResolvedValue([{ consumed: false }]);
    await expect(service.login(input)).rejects.toMatchObject({ statusCode: 401 });
    expect(tx.operatorSession.create).not.toHaveBeenCalled();
  });
  it('fails closed when encryption authentication fails', async () => {
    const { service, input, account, tx } = setup();
    account.mfaSecretCiphertext = 'invalid';
    await expect(service.login(input)).rejects.toMatchObject({ statusCode: 401 });
    expect(tx.operatorSession.create).not.toHaveBeenCalled();
  });
});
