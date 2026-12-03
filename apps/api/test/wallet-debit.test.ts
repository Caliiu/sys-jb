import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { type AdminPlayerStatement, type AdminUserDetail, type BalanceReport, drawDateOf } from '@sysjb/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asTenant,
  createOperator,
  createUser,
  loginOperator,
  loginPlayer,
  migratorPool,
  resetUsers,
  runtimePool,
  startApp,
  tenantId,
} from './helpers.js';

let app: INestApplication;
let auroraId: string;

beforeAll(async () => {
  app = await startApp();
  auroraId = await tenantId('aurora');
});
afterAll(async () => {
  await app.close();
  await Promise.all([migratorPool.end(), runtimePool.end()]);
});
beforeEach(resetUsers);

type Session = Awaited<ReturnType<typeof loginOperator>>;

const TODAY = drawDateOf(new Date().toISOString(), 0);

const credit = (session: Session, userId: string, bucket: 'balance' | 'bonus' | 'games', amountCents: number) =>
  session.http.post(`/v1/admin/users/${userId}/wallet/credits`, {
    idempotencyKey: randomUUID(),
    bucket,
    amountCents,
    note: 'Crédito de teste',
  });

const debit = (session: Session, userId: string, extra: Record<string, unknown> = {}) =>
  session.http.post(`/v1/admin/users/${userId}/wallet/debits`, {
    idempotencyKey: randomUUID(),
    bucket: 'balance',
    amountCents: 400,
    note: 'Débito de teste',
    ...extra,
  });

/** Prêmio das Loterias direto na carteira (como a apuração faria), para ter saldo na bolsa de prêmios. */
const prizesOf = (userId: string, cents: number) =>
  asTenant(migratorPool, auroraId, async (c) => {
    const prize = await c.query<{ id: string }>(
      `INSERT INTO pule_prizes (tenant_id, user_id, game, pule_number, draw_date, lottery, draw_hour, stake_cents,
         prize_cents)
       VALUES ($1, $2, 'lotteries', 1, CURRENT_DATE, 'LT PT RIO 14HS', 14, 100, $3) RETURNING id`,
      [auroraId, userId, cents],
    );
    await c.query('UPDATE wallets SET prizes_jb = prizes_jb + $2 WHERE user_id = $1', [userId, cents]);
    await c.query(
      `INSERT INTO wallet_entries (tenant_id, user_id, kind, balance_jb_delta, prizes_jb_delta, pule_prize_id)
       VALUES ($1, $2, 'PRIZE', 0, $3, $4)`,
      [auroraId, userId, cents, prize.rows[0]!.id],
    );
  });

const entriesOf = (userId: string, kind = 'OPERATOR_DEBIT') =>
  asTenant(migratorPool, auroraId, async (c) => {
    const { rows } = await c.query(
      `SELECT kind, balance_jb_delta, prizes_jb_delta, bonus_jb_delta, balance_games_delta, note, operator_id
       FROM wallet_entries WHERE user_id = $1 AND kind = $2 ORDER BY created_at`,
      [userId, kind],
    );
    return rows;
  });

const auditOf = (userId: string) =>
  asTenant(migratorPool, auroraId, async (c) => {
    const { rows } = await c.query(
      "SELECT action, details FROM audit_logs WHERE target_id = $1 AND action = 'wallet.debit' ORDER BY created_at",
      [userId],
    );
    return rows;
  });

describe('POST /v1/admin/users/:id/wallet/debits', () => {
  it('debita só prêmios de Games, com registro único e limite do saldo disponível', async () => {
    const session = await loginOperator(app, 'aurora');
    const user = await createUser(app, 'aurora');
    await credit(session, user.id, 'games', 5_000);
    await asTenant(migratorPool, auroraId, async (c) => {
      await c.query('UPDATE wallets SET prizes_games = 104920 WHERE user_id = $1', [user.id]);
      await c.query(
        `INSERT INTO wallet_entries (tenant_id, user_id, kind, balance_jb_delta, prizes_jb_delta, prizes_games_delta)
         VALUES ($1, $2, 'OPENING_BALANCE', 0, 0, 104920)`,
        [auroraId, user.id],
      );
    });

    const request = { bucket: 'games_prizes', amountCents: 90_000, idempotencyKey: randomUUID() };
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await debit(session, user.id, request);
      expect(response.status).toBe(201);
      expect(response.body.wallet).toMatchObject({ balanceGames: 5_000, prizesGames: 14_920 });
    }
    const reused = await debit(session, user.id, { ...request, bucket: 'games' });
    expect(reused.status).toBe(409);
    expect(reused.body.code).toBe('CONFLICT');
    const insufficient = await debit(session, user.id, { bucket: 'games_prizes', amountCents: 14_921 });
    expect(insufficient.status).toBe(409);
    expect(insufficient.body.code).toBe('INSUFFICIENT_FUNDS');
    const rows = await asTenant(migratorPool, auroraId, async (c) => {
      const result = await c.query(
        `SELECT balance_games_delta, prizes_games_delta FROM wallet_entries
         WHERE user_id = $1 AND kind = 'OPERATOR_DEBIT'`,
        [user.id],
      );
      return result.rows;
    });
    expect(rows).toEqual([{ balance_games_delta: '0', prizes_games_delta: '-90000' }]);
    expect(await auditOf(user.id)).toEqual([
      { action: 'wallet.debit', details: { fields: ['prizesGames'], amount: 90_000 } },
    ]);
  });

  it('retira de saldo, prêmios e games, com registro e auditoria', async () => {
    const session = await loginOperator(app, 'aurora');
    const user = await createUser(app, 'aurora');
    await credit(session, user.id, 'balance', 1_000);
    await credit(session, user.id, 'games', 5_000);
    await prizesOf(user.id, 800);

    const a = await debit(session, user.id, { bucket: 'balance', amountCents: 400 });
    const b = await debit(session, user.id, { bucket: 'prizes', amountCents: 300 });
    const c = await debit(session, user.id, { bucket: 'games', amountCents: 5_000, note: '  Estorno de games  ' });
    expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
    expect(c.headers['cache-control']).toBe('no-store');
    expect((c.body as AdminUserDetail).wallet).toMatchObject({
      balanceJb: 600,
      prizesJb: 500,
      balanceGames: 0,
    });

    const op = session.operator.id;
    const row = (balance: string, prizes: string, games: string, note = 'Débito de teste') => ({
      kind: 'OPERATOR_DEBIT',
      balance_jb_delta: balance,
      prizes_jb_delta: prizes,
      bonus_jb_delta: '0',
      balance_games_delta: games,
      note,
      operator_id: op,
    });
    expect(await entriesOf(user.id)).toEqual([
      row('-400', '0', '0'),
      row('0', '-300', '0'),
      row('0', '0', '-5000', 'Estorno de games'),
    ]);
    expect(await auditOf(user.id)).toEqual([
      { action: 'wallet.debit', details: { fields: ['balanceJb'], amount: 400 } },
      { action: 'wallet.debit', details: { fields: ['prizesJb'], amount: 300 } },
      { action: 'wallet.debit', details: { fields: ['balanceGames'], amount: 5_000 } },
    ]);
    const log = await session.http.get(`/v1/admin/audit?userId=${user.id}&action=wallet.debit`);
    expect(log.status).toBe(200);
    expect(log.body.items).toHaveLength(3);
  });

  it('a bolsa nunca fica negativa: 409 INSUFFICIENT_FUNDS e nada muda (bônus não conta como saldo)', async () => {
    const session = await loginOperator(app, 'aurora');
    const user = await createUser(app, 'aurora');
    await credit(session, user.id, 'balance', 500);
    await credit(session, user.id, 'bonus', 5_000);

    for (const patch of [{ amountCents: 501 }, { bucket: 'prizes', amountCents: 1 }, { bucket: 'games' }]) {
      const res = await debit(session, user.id, patch);
      expect(res.status, JSON.stringify(patch)).toBe(409);
      expect(res.body.code).toBe('INSUFFICIENT_FUNDS');
    }
    expect(await entriesOf(user.id)).toEqual([]);
    expect(await auditOf(user.id)).toEqual([]);

    // O saldo inteiro pode sair: fica zero.
    const all = await debit(session, user.id, { amountCents: 500 });
    expect(all.status).toBe(201);
    expect(all.body.wallet).toMatchObject({ balanceJb: 0, bonusJb: 5_000 });
  });

  it('mesma chave não debita de novo (nem com o saldo já gasto); a chave em outro lançamento é recusada', async () => {
    const session = await loginOperator(app, 'aurora');
    const user = await createUser(app, 'aurora');
    await credit(session, user.id, 'balance', 400);
    const key = randomUUID();

    expect((await debit(session, user.id, { idempotencyKey: key })).status).toBe(201);
    const again = await debit(session, user.id, { idempotencyKey: key });
    expect(again.status).toBe(201);
    expect(again.body.wallet.balanceJb).toBe(0);

    expect((await debit(session, user.id, { idempotencyKey: key, amountCents: 1 })).status).toBe(409);
    // Chave de um débito usada num crédito (e vice-versa): conflito.
    const asCredit = await session.http.post(`/v1/admin/users/${user.id}/wallet/credits`, {
      idempotencyKey: key,
      bucket: 'balance',
      amountCents: 400,
      note: 'Crédito de teste',
    });
    expect([asCredit.status, asCredit.body.code]).toEqual([409, 'CONFLICT']);
    expect(await entriesOf(user.id)).toHaveLength(1);
    expect(await auditOf(user.id)).toHaveLength(1);
  });

  it('cliques simultâneos com a mesma chave: um débito só', async () => {
    const session = await loginOperator(app, 'aurora');
    const user = await createUser(app, 'aurora');
    await credit(session, user.id, 'balance', 1_000);
    const key = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => debit(session, user.id, { idempotencyKey: key })));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(await entriesOf(user.id)).toHaveLength(1);
    expect(await auditOf(user.id)).toHaveLength(1);
  });

  it('só o Gerente debita; valores, bolsa e motivo são validados; outra banca é 404', async () => {
    const user = await createUser(app, 'aurora');
    const session = await loginOperator(app, 'aurora');
    await credit(session, user.id, 'balance', 1_000);
    for (const role of ['SUPPORT', 'FINANCE'] as const) {
      expect((await debit(await loginOperator(app, 'aurora', { role }), user.id)).status, role).toBe(403);
    }

    const cases: Array<[Record<string, unknown>, string]> = [
      [{ amountCents: 0 }, 'amountCents'],
      [{ amountCents: 10_000_001 }, 'amountCents'],
      [{ amountCents: 10.5 }, 'amountCents'],
      [{ bucket: 'bonus' }, 'bucket'],
      [{ note: '  ' }, 'note'],
      [{ note: 'x'.repeat(201) }, 'note'],
      [{ idempotencyKey: 'x' }, 'idempotencyKey'],
      [{ extra: 1 }, 'extra'],
    ];
    for (const [patch, field] of cases) {
      const res = await debit(session, user.id, patch);
      expect(res.status, JSON.stringify(patch)).toBe(400);
      expect(res.body.details?.[0]?.field, JSON.stringify(patch)).toBe(field);
    }

    const foreign = await createUser(app, 'boreal');
    expect((await debit(session, foreign.id)).status).toBe(404);
    expect(await entriesOf(user.id)).toEqual([]);
  });

  it('extrato do painel mostra o débito com o operador; o jogador vê "Débito", nunca o motivo', async () => {
    const session = await loginOperator(app, 'aurora');
    const user = await createUser(app, 'aurora');
    await credit(session, user.id, 'balance', 1_000);
    await debit(session, user.id, { amountCents: 250, note: 'motivo interno' });

    const res = await session.http.get(`/v1/admin/users/${user.id}/statement?from=${TODAY}&to=${TODAY}`);
    expect(res.status).toBe(200);
    expect((res.body as AdminPlayerStatement).items[0]).toMatchObject({
      kind: 'OPERATOR_DEBIT',
      note: 'motivo interno',
      operatorName: expect.any(String),
      balanceCents: -250,
      totalCents: -250,
      balanceAfterCents: 750,
    });

    const { http } = await loginPlayer(app, 'aurora', user);
    const balance = (await http.get(`/v1/me/reports/balance?date=${TODAY}`)).body as BalanceReport;
    expect(balance.entries).toEqual([
      { label: 'Crédito', amountCents: 1_000 },
      { label: 'Débito', amountCents: -250 },
    ]);
    expect(balance.balanceCents).toBe(750);
    expect(JSON.stringify(balance)).not.toContain('motivo interno');
  });
});

describe('trava do banco no débito', () => {
  it('a função recusa operador sem perfil Gerente e bolsa de bônus, mesmo chamada direto', async () => {
    const session = await loginOperator(app, 'aurora');
    const user = await createUser(app, 'aurora');
    await credit(session, user.id, 'bonus', 1_000);
    const callAs = (operatorId: string, bucket = 'balance') =>
      asTenant(runtimePool, auroraId, (c) =>
        c.query("SELECT wallet_operator_debit($1, $2, $3, 100, 'teste direto', gen_random_uuid())", [
          user.id,
          operatorId,
          bucket,
        ]),
      );
    const support = await createOperator('aurora', { role: 'SUPPORT' });
    const supportId = await asTenant(migratorPool, auroraId, async (c) => {
      const { rows } = await c.query<{ id: string }>('SELECT id FROM operators WHERE email = $1', [support.email]);
      return rows[0]!.id;
    });
    await expect(callAs(supportId)).rejects.toMatchObject({ code: '42501' });
    await expect(callAs(session.operator.id, 'bonus')).rejects.toMatchObject({ code: '23514' });
    await expect(callAs(session.operator.id, 'balance')).rejects.toMatchObject({ code: 'SJ001' });
    expect(await entriesOf(user.id)).toEqual([]);
  });
});
