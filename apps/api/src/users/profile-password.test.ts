import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import type { PasswordService } from '../auth/password.service.js';
import type { UsersRepository } from './users.repository.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import { ProfileService } from './profile.service.js';
import { changePasswordSchema } from './user.schemas.js';

vi.mock('../database/database.service.js', () => ({ DatabaseService: class {} }));
vi.mock('./user-conflicts.js', () => ({
  mapUniqueViolation: (error: unknown) => {
    throw error;
  },
}));

const tenant = { id: 'tenant' } as ResolvedTenant;
const session = { userId: 'user', sessionId: 'session' };
const newPassword = 'uma frase totalmente nova 2026';

function fixture({ valid = true, updated = 1 } = {}) {
  const tx = {
    user: {
      findFirst: vi.fn().mockResolvedValue({
        document: '52998224725',
        phone: '11912345678',
        birthDate: new Date('1990-05-17'),
        passwordHash: 'old-hash',
      }),
      updateMany: vi.fn().mockResolvedValue({ count: updated }),
    },
    session: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const db = { withTenant: vi.fn(async (_id: string, fn: (tx: unknown) => unknown) => fn(tx)) };
  const passwords = { verify: vi.fn().mockResolvedValue(valid), hash: vi.fn().mockResolvedValue('new-hash') };
  const service = new ProfileService(
    db as unknown as DatabaseService,
    {} as UsersRepository,
    passwords as unknown as PasswordService,
  );
  return { tx, passwords, service };
}

describe('troca de senha com reautenticação', () => {
  it('exige a senha atual no contrato', () => {
    expect(changePasswordSchema.safeParse({ password: newPassword }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ password: newPassword, currentPassword: '' }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ password: newPassword, currentPassword: 'anterior' }).success).toBe(true);
  });

  it('senha incorreta não grava hash nem revoga sessões', async () => {
    const { service, tx, passwords } = fixture({ valid: false });
    await expect(service.changePassword(tenant, session, 'errada', newPassword)).rejects.toMatchObject({
      statusCode: 400,
      details: [{ field: 'currentPassword', message: 'Senha atual incorreta.' }],
    });
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(tx.user.updateMany).not.toHaveBeenCalled();
    expect(tx.session.updateMany).not.toHaveBeenCalled();
  });

  it('troca concorrente impede gravar usando o hash anterior e não revoga sessões', async () => {
    const { service, tx } = fixture({ updated: 0 });
    await expect(service.changePassword(tenant, session, 'anterior', newPassword)).rejects.toMatchObject({
      statusCode: 400,
      details: [{ field: 'currentPassword', message: 'Senha atual incorreta.' }],
    });
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user', tenantId: 'tenant', status: 'ACTIVE', passwordHash: 'old-hash' },
      data: { passwordHash: 'new-hash' },
    });
    expect(tx.session.updateMany).not.toHaveBeenCalled();
  });

  it('senha correta atualiza o hash e revoga somente as outras sessões', async () => {
    const { service, tx, passwords } = fixture();
    await service.changePassword(tenant, session, 'anterior', newPassword);
    expect(passwords.verify).toHaveBeenCalledWith('old-hash', 'anterior');
    expect(tx.session.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant', userId: 'user', revokedAt: null, id: { not: 'session' } },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
