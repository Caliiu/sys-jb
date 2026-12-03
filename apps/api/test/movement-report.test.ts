import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  type AdminMovementReport,
  type LoginResponse,
  type OperatorRole,
  defaultQuotes,
  drawDateOf,
  fazendinhaPrizeFrom,
  findLotteryModality,
  lotteryQuoteCents,
} from '@sysjb/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  api,
  asTenant,
  consoleApi,
  createUser,
  KEYS,
  loginOperator,
  migratorPool,
  resetUsers,
  runtimePool,
  settleAll,
  startApp,
  SYNTHETIC_PASSWORD,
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

const NOW = new Date().toISOString();
const day = (offset: number) => drawDateOf(NOW, offset);
const TODAY = day(0);
const TOMORROW = day(1);
const today = `from=${TODAY}&to=${TODAY}`;
const PATH = '/v1/admin/reports/movement';

type Session = Awaited<ReturnType<typeof loginOperator>>;

async function report(session: Session, query: string): Promise<AdminMovementReport> {
  const res = await session.http.get(`${PATH}?${query}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as AdminMovementReport;
}

async function player(session: Session, name: string, region: string | null, extra: Record<string, unknown> = {}) {
  const person = await createUser(app, 'aurora', { name, ...extra });
  if (region) {
    const res = await session.http.patch(`/v1/admin/users/${person.id}/settings`, { region });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  const login = await api(app, 'aurora').post('/v1/auth/login', {
    document: person.document,
    password: SYNTHETIC_PASSWORD,
  });
  return { person, http: api(app, 'aurora', KEYS.aurora, { 'X-Session-Token': (login.body as LoginResponse).token }) };
}
type Player = Awaited<ReturnType<typeof player>>;

const credit = (session: Session, userId: string, bucket: 'balance' | 'bonus' | 'games', amountCents: number) =>
  session.http.post(`/v1/admin/users/${userId}/wallet/credits`, {
    idempotencyKey: randomUUID(),
    bucket,
    amountCents,
    note: 'Crédito de teste',
  });

async function debit(session: Session, userId: string, bucket: 'balance' | 'prizes' | 'games', amountCents: number) {
  const res = await session.http.post(`/v1/admin/users/${userId}/wallet/debits`, {
    idempotencyKey: randomUUID(),
    bucket,
    amountCents,
    note: 'Débito de teste',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

/** Ajuste manual (sem painel): só pela função do banco. */
const adjust = (userId: string, balanceCents: number) =>
  asTenant(migratorPool, auroraId, (c) =>
    c.query("SELECT wallet_manual_adjust($1, $2, 0, 0, 'ajuste de teste')", [userId, balanceCents]),
  );

async function buyLottery({ http }: Player, amountCents: number) {
  const res = await http.post('/v1/lotteries/tickets', {
    idempotencyKey: randomUUID(),
    drawDate: TOMORROW,
    draws: [{ name: 'LT PT RIO 14HS', hour: 14 }],
    items: [
      {
        modality: 'milhar',
        placement: 'p1',
        guesses: ['3452'],
        amountCents,
        split: 'total',
        quoteCents: lotteryQuoteCents(findLotteryModality('milhar')!, defaultQuotes()),
      },
    ],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

async function buyFazendinha({ http }: Player, group = 7) {
  const res = await http.post('/v1/fazendinha/bets', {
    idempotencyKey: randomUUID(),
    drawDate: TOMORROW,
    lottery: 'LT PT RIO 14HS',
    hour: 14,
    mode: 'grupo',
    stakeCents: 100,
    prizeCents: fazendinhaPrizeFrom(defaultQuotes(), 'grupo', 100),
    numbers: [group],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

let nextPule = 1;
const prize = (userId: string, prizeCents: number) =>
  asTenant(migratorPool, auroraId, (c) =>
    c.query(
      `INSERT INTO pule_prizes (tenant_id, user_id, game, pule_number, draw_date, lottery, draw_hour, stake_cents,
         prize_cents)
       VALUES ($1, $2, 'lotteries', $3, CURRENT_DATE, 'LT PT RIO 14HS', 14, 100, $4)`,
      [auroraId, userId, nextPule++, prizeCents],
    ),
  );

const ZERO = { salesCents: 0, commissionCents: 0, debitsCents: 0, creditsCents: 0, prizesCents: 0, totalCents: 0 };

/** Cenário com quatro regiões: SP (Ana, Bia), RJ (Caio), sem região (Duda) e MG (Eva, só bônus: não aparece). */
async function scenario(session: Session) {
  const ana = await player(session, 'Ana Paulista', 'SP');
  const bia = await player(session, 'Bia Paulista', 'SP');
  const caio = await player(session, 'Caio Carioca', 'RJ');
  const duda = await player(session, 'Duda Sem Região', null);
  const eva = await player(session, 'Eva Mineira', 'MG');

  // Ana: créditos 10.000 + 2.000 (o bônus de 500 não conta); vendas 300 + 100; prêmio 1.000; débito 1.500.
  await credit(session, ana.person.id, 'balance', 10_000);
  await credit(session, ana.person.id, 'bonus', 500);
  await credit(session, ana.person.id, 'games', 2_000);
  await buyLottery(ana, 300);
  await buyFazendinha(ana);
  await prize(ana.person.id, 1_000);
  await debit(session, ana.person.id, 'balance', 1_500);
  // Bia: crédito 3.000 + ajuste +200 (crédito) e −100 (débito); vendas 900.
  await credit(session, bia.person.id, 'balance', 3_000);
  await adjust(bia.person.id, 200);
  await adjust(bia.person.id, -100);
  await buyLottery(bia, 900);
  // Caio: só crédito.
  await credit(session, caio.person.id, 'balance', 1_000);
  // Duda: games 700, débito de 200 em games.
  await credit(session, duda.person.id, 'games', 700);
  await debit(session, duda.person.id, 'games', 200);
  // Eva: só bônus (não é dinheiro): linha zerada, fica de fora.
  await credit(session, eva.person.id, 'bonus', 900);
  return { ana, bia, caio, duda, eva };
}

const ANA = { salesCents: 400, commissionCents: 0, debitsCents: 1_500, creditsCents: 12_000, prizesCents: 1_000 };
const BIA = { salesCents: 900, commissionCents: 0, debitsCents: 100, creditsCents: 3_200, prizesCents: 0 };
const total = (row: Omit<typeof ZERO, 'totalCents'>) => ({
  ...row,
  totalCents: row.salesCents - row.commissionCents + row.debitsCents - row.creditsCents - row.prizesCents,
});

describe('GET /v1/admin/reports/movement', () => {
  it('inclui os saldos de Loterias iguais aos do extrato quando solicitado no modo analítico', async () => {
    const manager = await loginOperator(app, 'aurora');
    const { person } = await player(manager, 'Unidade com saldo', null);
    expect((await credit(manager, person.id, 'balance', 1500)).status).toBe(201);
    expect((await credit(manager, person.id, 'bonus', 200)).status).toBe(201);
    expect((await credit(manager, person.id, 'games', 400)).status).toBe(201);
    await debit(manager, person.id, 'balance', 500);

    const statement = await manager.http.get(`/v1/admin/users/${person.id}/statement?${today}`);
    expect(statement.status, JSON.stringify(statement.body)).toBe(200);
    const selected = `${today}&mode=analytic&userId=${person.id}`;
    const finances = await report(manager, `${selected}&includeBalances=true`);
    expect(finances.items).toHaveLength(1);
    expect(finances.items[0]).toMatchObject({
      openingBalanceCents: statement.body.openingCents,
      closingBalanceCents: 1200,
    });
    expect(statement.body.closingCents).toBe(1200);
    expect((await report(manager, selected)).items[0]).not.toHaveProperty('closingBalanceCents');
  });

  it('exige operador com operation.read: Gerente e Financeiro veem; Suporte não', async () => {
    expect((await consoleApi(app).get(`${PATH}?${today}`)).status).toBe(401);
    const allowed: Record<OperatorRole, number> = { MANAGER: 200, FINANCE: 200, SUPPORT: 403 };
    for (const [role, status] of Object.entries(allowed) as Array<[OperatorRole, number]>) {
      const session = await loginOperator(app, 'aurora', { role });
      const res = await session.http.get(`${PATH}?${today}`);
      expect(res.status, role).toBe(status);
      if (status === 200) {
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toEqual({
          from: TODAY,
          to: TODAY,
          mode: 'synthetic',
          region: null,
          items: [],
          page: 1,
          pageSize: 10,
          total: 0,
          totalPages: 1,
          totals: ZERO,
          regions: [],
        });
      }
    }
  });

  it.each([
    ['sem período', ''],
    ['fim no futuro', `from=${TODAY}&to=${TOMORROW}`],
    ['mais de 366 dias', `from=${day(-366)}&to=${TODAY}`],
    ['início depois do fim', `from=${TODAY}&to=${day(-1)}`],
    ['região vazia', `${today}&region=%20`],
    ['região muito longa', `${today}&region=${'a'.repeat(81)}`],
    ['modo inválido', `${today}&mode=detalhado`],
    ['ordenação desconhecida', `${today}&sort=name`],
    ['direção inválida', `${today}&dir=up`],
    ['página grande demais', `${today}&pageSize=101`],
    ['parâmetro desconhecido', `${today}&x=1`],
  ])('recusa %s (400)', async (_label, query) => {
    const session = await loginOperator(app, 'aurora');
    expect((await session.http.get(`${PATH}?${query}`)).status).toBe(400);
  });

  it('filtra movimento por nome de região e mantém as UFs cadastradas', async () => {
    const session = await loginOperator(app, 'aurora');
    const { person: named } = await player(session, 'Pessoa Rolândia', '  Rolândia  ');
    const { person: legacy } = await player(session, 'Pessoa Paraná', 'PR');
    expect((await credit(session, named.id, 'balance', 500)).status).toBe(201);
    expect((await credit(session, legacy.id, 'balance', 700)).status).toBe(201);

    const result = await report(session, `${today}&mode=analytic&region=${encodeURIComponent('Rolândia')}`);
    expect(result.regions).toEqual(expect.arrayContaining(['PR', 'Rolândia']));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ region: 'Rolândia', unit: { id: named.id }, creditsCents: 500 });
    const options = await session.http.get('/v1/admin/users/region-options');
    expect(options.status).toBe(200);
    expect(options.body).toEqual(['PR', 'Rolândia']);
    const units = await session.http.get(`/v1/admin/users?region=Rol%C3%A2ndia&userId=${named.id}`);
    expect(units.status).toBe(200);
    expect(units.body.items).toMatchObject([{ id: named.id, region: 'Rolândia' }]);
    expect((await report(session, `${today}&mode=analytic&region=PR&userId=${named.id}`)).items).toEqual([]);
  });

  it('sintético: uma linha por região (sem região por último), créditos sem bônus, débitos e o total', async () => {
    const session = await loginOperator(app, 'aurora');
    await scenario(session);

    const body = await report(session, today);
    const sp = total({
      salesCents: ANA.salesCents + BIA.salesCents,
      commissionCents: 0,
      debitsCents: ANA.debitsCents + BIA.debitsCents,
      creditsCents: ANA.creditsCents + BIA.creditsCents,
      prizesCents: ANA.prizesCents,
    });
    const rj = total({ salesCents: 0, commissionCents: 0, debitsCents: 0, creditsCents: 1_000, prizesCents: 0 });
    const none = total({ salesCents: 0, commissionCents: 0, debitsCents: 200, creditsCents: 700, prizesCents: 0 });
    expect(body.items).toEqual([
      { region: 'RJ', unit: null, ...rj },
      { region: 'SP', unit: null, ...sp },
      { region: null, unit: null, ...none },
    ]);
    expect(sp.totalCents).toBe(1_300 - 0 + 1_600 - 15_200 - 1_000);
    expect(body.totals).toEqual(
      total({
        salesCents: 1_300,
        commissionCents: 0,
        debitsCents: 1_800,
        creditsCents: 16_900,
        prizesCents: 1_000,
      }),
    );
    // MG só teve bônus: nem linha nem opção de região.
    expect(body.regions).toEqual(['RJ', 'SP', null]);
    expect([body.total, body.totalPages, body.mode]).toEqual([3, 1, 'synthetic']);

    // Ordenação por coluna de valor; o total da página não muda os totais.
    const byCredits = await report(session, `${today}&sort=credits&dir=asc`);
    expect(byCredits.items.map((row) => row.region)).toEqual([null, 'RJ', 'SP']);
    const paged = await report(session, `${today}&pageSize=1&page=2&sort=credits`);
    expect(paged.items.map((row) => row.region)).toEqual(['RJ']);
    expect([paged.total, paged.totalPages]).toEqual([3, 3]);
    expect(paged.totals).toEqual(body.totals);
    // Página depois da última: vazia, com os totais.
    const after = await report(session, `${today}&pageSize=10&page=5`);
    expect([after.items, after.total, after.totals]).toEqual([[], 3, body.totals]);
    // Ontem não teve nada.
    expect((await report(session, `from=${day(-1)}&to=${day(-1)}`)).total).toBe(0);
  });

  it('analítico: uma linha por unidade com a região; filtro de região e "sem região"', async () => {
    const session = await loginOperator(app, 'aurora');
    const { ana, bia, duda } = await scenario(session);

    const all = await report(session, `${today}&mode=analytic`);
    expect(all.items.map((row) => row.unit?.name)).toEqual([
      'Caio Carioca',
      'Ana Paulista',
      'Bia Paulista',
      'Duda Sem Região',
    ]);
    expect(all.items[1]).toEqual({
      availableDailyLimitCents: null,
      retainedPrizesCents: 0,
      region: 'SP',
      unit: { id: ana.person.id, displayId: ana.person.displayId, name: 'Ana Paulista' },
      ...total(ANA),
    });
    expect(all.items[2]).toEqual({
      availableDailyLimitCents: null,
      retainedPrizesCents: 0,
      region: 'SP',
      unit: { id: bia.person.id, displayId: bia.person.displayId, name: 'Bia Paulista' },
      ...total(BIA),
    });

    const sp = await report(session, `${today}&mode=analytic&region=SP`);
    expect([sp.region, sp.items.map((row) => row.unit?.id)]).toEqual(['SP', [ana.person.id, bia.person.id]]);
    expect(sp.totals).toEqual(
      total({
        salesCents: 1_300,
        commissionCents: 0,
        debitsCents: 1_600,
        creditsCents: 15_200,
        prizesCents: 1_000,
      }),
    );
    // O filtro não muda as regiões do seletor.
    expect(sp.regions).toEqual(['RJ', 'SP', null]);

    const none = await report(session, `${today}&mode=analytic&region=none`);
    expect(none.items).toEqual([
      {
        availableDailyLimitCents: null,
        retainedPrizesCents: 0,
        region: null,
        unit: { id: duda.person.id, displayId: duda.person.displayId, name: 'Duda Sem Região' },
        ...total({ salesCents: 0, commissionCents: 0, debitsCents: 200, creditsCents: 700, prizesCents: 0 }),
      },
    ]);
    expect((await report(session, `${today}&region=MG`)).items).toEqual([]);

    const byDebits = await report(session, `${today}&mode=analytic&sort=debits&pageSize=2`);
    expect(byDebits.items.map((row) => row.unit?.name)).toEqual(['Ana Paulista', 'Duda Sem Região']);
    expect([byDebits.total, byDebits.totalPages]).toEqual([4, 2]);
    expect(byDebits.totals).toEqual(all.totals);
  });

  it('comissão: indique e ganhe + promotor + unidade, para quem recebeu', async () => {
    const session = await loginOperator(app, 'aurora');
    await session.http.put('/v1/admin/commissions/settings', { referralCommissionBps: 300 });
    const promoter = await createUser(app, 'aurora', { name: 'Paula Promotora' });
    await session.http.patch(`/v1/admin/users/${promoter.id}/settings`, { region: 'PR' });
    await session.http.put(`/v1/admin/promoters/${promoter.id}`, { commissionBps: 700 });
    const referred = await player(session, 'Rita Indicada', 'SC', { inviteCode: promoter.inviteCode });
    await credit(session, referred.person.id, 'balance', 4_000);
    await credit(session, referred.person.id, 'games', 1_000);
    await session.http.patch(`/v1/admin/users/${referred.person.id}/settings`, { unitCommissionBps: 500 });
    for (let group = 1; group <= 10; group += 1) await buyFazendinha(referred, group);
    // Apuração: R$ 10,00 × (3% + 7%) para a promotora e 5% para a própria unidade.
    await settleAll(app, 'aurora');

    const body = await report(session, `${today}&mode=analytic`);
    const paula = body.items.find((row) => row.unit?.id === promoter.id)!;
    const filtered = await report(
      session,
      `${today}&mode=analytic&region=SC&promoterId=${promoter.id}&userId=${referred.person.id}`,
    );
    expect(filtered.items.map((row) => row.unit?.id)).toEqual([referred.person.id]);
    expect(paula).toMatchObject({ region: 'PR', commissionCents: 100, salesCents: 0, totalCents: -100 });
    const rita = body.items.find((row) => row.unit?.id === referred.person.id)!;
    expect(rita).toMatchObject({ region: 'SC', salesCents: 1_000, commissionCents: 50, creditsCents: 5_000 });
    expect(rita.totalCents).toBe(1_000 - 50 - 5_000 - rita.prizesCents);

    const synthetic = await report(session, today);
    expect(synthetic.totals.commissionCents).toBe(150);
    expect(synthetic.items.find((row) => row.region === 'PR')).toMatchObject({ commissionCents: 100 });
  });

  it('outra banca não aparece', async () => {
    const session = await loginOperator(app, 'aurora');
    const other = await createUser(app, 'boreal');
    const boreal = await loginOperator(app, 'boreal');
    await credit(boreal, other.id, 'balance', 1_000);
    expect((await report(session, today)).total).toBe(0);
    const theirs = await report(boreal, today);
    expect([theirs.total, theirs.totals.creditsCents, theirs.regions]).toEqual([1, 1_000, [null]]);
  });
});
