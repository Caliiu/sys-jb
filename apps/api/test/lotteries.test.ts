import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  type LoginResponse,
  type PlaceLotteryTicketsResponse,
  type PublicUser,
  defaultQuotes,
  drawDateOf,
  findLotteryModality,
  lotteryQuoteCents,
} from '@sysjb/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  api,
  asTenant,
  createUser,
  KEYS,
  loginOperator,
  migratorPool,
  resetUsers,
  runtimePool,
  startApp,
  SYNTHETIC_PASSWORD,
  tenantId,
  settleAll,
  defaultQuoteTableId,
  defaultQuoteTablePath,
  setDefaultTraditionalQuote,
  saleDateWhere,
  saleDayWhere,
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

const TOMORROW = drawDateOf(new Date().toISOString(), 1);

const quote = (modality: string) => lotteryQuoteCents(findLotteryModality(modality)!, defaultQuotes());

async function player(funds: number, extra: Record<string, unknown> = {}) {
  const person = await createUser(app, 'aurora', extra);
  if (funds) {
    await asTenant(migratorPool, auroraId, (c) =>
      c.query("SELECT wallet_manual_adjust($1, $2, 0, 0, 'fundos de teste')", [person.id, funds]),
    );
  }
  const login = await api(app, 'aurora').post('/v1/auth/login', {
    document: person.document,
    password: SYNTHETIC_PASSWORD,
  });
  return { person, http: api(app, 'aurora', KEYS.aurora, { 'X-Session-Token': (login.body as LoginResponse).token }) };
}

const item = (extra: Record<string, unknown> = {}) => {
  const payload: Record<string, unknown> = {
    modality: 'milhar',
    placement: 'p1',
    guesses: ['3452'],
    amountCents: 100,
    split: 'total',
    ...extra,
  };
  payload.quoteCents ??= quote(payload.modality as string) || 1;
  return payload;
};

const purchase = (extra: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  drawDate: TOMORROW,
  draws: [{ name: 'LT PT RIO 14HS', hour: 14 }],
  items: [item()],
  ...extra,
});

const multiDatePurchase = () => ({
  idempotencyKey: randomUUID(),
  selections: [
    { drawDate: saleDayWhere((weekday) => weekday !== 0, 3), draws: [{ name: 'LT PT RIO 14HS', hour: 14 }] },
    { drawDate: saleDayWhere((weekday) => weekday !== 0), draws: [{ name: 'LT PT RIO 14HS', hour: 14 }] },
  ],
  items: [item()],
});

const count = (sql: string) =>
  asTenant(migratorPool, auroraId, async (c) => Number((await c.query<{ n: string }>(sql)).rows[0]!.n));

describe('POST /v1/lotteries/tickets', () => {
  it('aceita o 7º prêmio de Unidade no Tradicional 1/7', async () => {
    const { http } = await player(1_000);
    const payload = purchase({
      drawDate: saleDayWhere((weekday) => weekday !== 0),
      items: [item({ modality: 'unidade', placement: 'p7', guesses: ['8'] })],
    });
    const sale = await http.post('/v1/lotteries/tickets', payload);
    expect(sale.status, JSON.stringify(sale.body)).toBe(201);
    expect(sale.body.tickets[0].items[0]).toMatchObject({ placement: 'p7', guesses: ['8'] });
    const milhar = await http.post('/v1/lotteries/tickets', {
      ...payload,
      idempotencyKey: randomUUID(),
      items: [item({ placement: 'p7' })],
    });
    expect(milhar.status).toBe(400);
  });

  it('recusa mais de 10 extrações em uma nova compra', async () => {
    const { http } = await player(1_000);
    const draws = Array.from({ length: 11 }, (_, hour) => ({ name: `Extração ${hour}`, hour }));
    const result = await http.post('/v1/lotteries/tickets', purchase({ draws }));
    expect(result.status).toBe(400);
    expect(result.body.details).toContainEqual({ field: 'draws', message: 'No máximo 10 loterias por compra.' });
  });
  it('Palpitão grava vinte dezenas e credita o prêmio da quadra', async () => {
    const { http } = await player(1_000);
    const guess = Array.from({ length: 20 }, (_, i) => String(i).padStart(2, '0')).join('');
    const bet = item({ modality: 'palpitao', placement: 'p1_5', guesses: [guess] });
    const payload = purchase({ drawDate: saleDayWhere((weekday) => weekday !== 0), items: [bet] });
    const duplicate = await http.post('/v1/lotteries/tickets', {
      ...payload,
      items: [{ ...bet, guesses: ['00'.repeat(20)] }],
    });
    expect(duplicate.status).toBe(400);
    const sale = await http.post('/v1/lotteries/tickets', payload);
    expect(sale.status, JSON.stringify(sale.body)).toBe(201);
    expect(sale.body.tickets[0].items[0].possiblePrizeCents).toBe(80_000);
    await settleAll(app, 'aurora', ['1000', '1001', '1002', '1003', '9999']);
    expect((await http.get('/v1/me')).body.wallet.prizesJb).toBe(8_000);
  });
  it('Centena 3X cobra três partes iguais e grava os vínculos no recibo', async () => {
    const { http } = await player(1_000);
    const principal = item({ modality: 'centena', placement: 'p1', guesses: ['640'], amountCents: 167 });
    const inverted = item({ ...principal, modality: 'centena_invertida', parentPosition: 1 });
    const range = item({ ...principal, placement: 'p1_5', parentPosition: 1 });
    const payload = purchase({ items: [principal, inverted, range] });
    const invalid = await http.post('/v1/lotteries/tickets', { ...payload, items: [principal, inverted] });
    expect(invalid.status).toBe(400);
    const response = await http.post('/v1/lotteries/tickets', payload);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect(response.body.totalCents).toBe(501);
    expect(response.body.tickets[0].items.map((line: { parentPosition?: number }) => line.parentPosition)).toEqual([
      undefined,
      1,
      1,
    ]);
  });

  it.each([
    { modality: 'unidade', guesses: ['3', '6'] },
    { modality: 'dezena', guesses: ['83', '06'] },
    { modality: 'centena', guesses: ['640', '006'] },
    { modality: 'milhar', guesses: ['6330', '0006'] },
    { modality: 'grupo', guesses: ['25', '06'] },
    { modality: 'grupo_esq', guesses: ['25', '06'] },
    { modality: 'grupo_meio', guesses: ['25', '06'] },
    { modality: 'dezena_esq', guesses: ['83', '06'] },
    { modality: 'dezena_meio', guesses: ['83', '06'] },
    { modality: 'centena_esquerda', guesses: ['640', '006'] },
    { modality: 'centena_invertida', guesses: ['640', '006'] },
    { modality: 'centena_inv_esq', guesses: ['640', '006'] },
  ])(
    'cobra Valendo $modality na mesma pule e preserva o vínculo em reenvio e repetição',
    async ({ modality, guesses }) => {
      const { http } = await player(1_000);
      const drawDate = saleDayWhere((weekday) => weekday !== 0);
      const draws = [{ name: 'LT PT RIO 14HS', hour: 14 }];
      const principal = item({ modality, guesses });
      const payload = purchase({
        drawDate,
        draws,
        items: [principal, { ...principal, parentPosition: 1, amountCents: 50, split: 'each' }],
      });
      const result = await http.post('/v1/lotteries/tickets', payload);
      expect(result.status, JSON.stringify(result.body)).toBe(201);
      const original = result.body as PlaceLotteryTicketsResponse;
      expect(original.totalCents).toBe(200);
      expect(original.wallet.balanceJb).toBe(800);
      expect(original.tickets[0]!.items[0]).not.toHaveProperty('parentPosition');
      expect(original.tickets[0]!.items[1]).toMatchObject({ parentPosition: 1, guesses, totalCents: 100 });

      const replay = await http.post('/v1/lotteries/tickets', payload);
      expect(replay.status).toBe(201);
      expect(replay.body).toEqual(result.body);
      const conflict = await http.post('/v1/lotteries/tickets', {
        ...payload,
        items: [principal, { ...principal, amountCents: 50, split: 'each' }],
      });
      expect(conflict.status).toBe(409);
      expect(conflict.body.code).toBe('CONFLICT');

      const repeat = await http.post('/v1/lotteries/tickets/repeat', {
        idempotencyKey: randomUUID(),
        puleNumber: original.tickets[0]!.puleNumber,
        drawDate,
        draws,
      });
      expect(repeat.status, JSON.stringify(repeat.body)).toBe(201);
      const repeated = repeat.body as PlaceLotteryTicketsResponse;
      expect(repeated.totalCents).toBe(200);
      expect(repeated.wallet.balanceJb).toBe(600);
      expect(repeated.tickets[0]!.items).toEqual(original.tickets[0]!.items);
    },
  );

  it('recusa Valendo com palpites ou modalidade diferentes, referência futura ou filho como pai', async () => {
    const { http } = await player(1_000);
    const unidade = item({ modality: 'unidade', guesses: ['3', '6'] });
    const valendo = { ...unidade, parentPosition: 1 };
    const cases = [
      { items: [unidade, { ...valendo, guesses: ['6', '3'] }], field: 'items.1.guesses' },
      { items: [item(), valendo], field: 'items.1.modality' },
      { items: [{ ...valendo, parentPosition: 2 }, unidade], field: 'items.0.parentPosition' },
      { items: [unidade, valendo, { ...valendo, parentPosition: 2 }], field: 'items.2.parentPosition' },
    ];
    for (const { items, field } of cases) {
      const res = await http.post('/v1/lotteries/tickets', purchase({ items }));
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual(expect.arrayContaining([expect.objectContaining({ field })]));
    }
    expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(0);
  });

  it('compra a mesma extração em duas datas e reenvia os pules na ordem solicitada sem novo débito', async () => {
    const { http } = await player(1_000);
    const payload = multiDatePurchase();
    const results = await Promise.all([payload, payload].map((body) => http.post('/v1/lotteries/tickets', body)));
    for (const res of results) {
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const body = res.body as PlaceLotteryTicketsResponse;
      expect(body.tickets.map((ticket) => ticket.drawDate)).toEqual(payload.selections.map(({ drawDate }) => drawDate));
      expect(body.totalCents).toBe(200);
      expect(body.wallet.balanceJb).toBe(800);
    }

    const pules = (results[0]!.body as PlaceLotteryTicketsResponse).tickets.map((ticket) => ticket.puleNumber);
    expect((results[1]!.body as PlaceLotteryTicketsResponse).tickets.map((ticket) => ticket.puleNumber)).toEqual(pules);
    const replay = await http.post('/v1/lotteries/tickets', {
      ...payload,
      selections: [...payload.selections].reverse(),
    });
    expect(replay.status).toBe(201);
    expect((replay.body as PlaceLotteryTicketsResponse).tickets.map((ticket) => ticket.puleNumber)).toEqual(
      pules.reverse(),
    );
    const conflict = await http.post('/v1/lotteries/tickets', {
      ...payload,
      selections: payload.selections.slice(0, 1),
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('CONFLICT');
    expect(await count("SELECT count(*) AS n FROM wallet_entries WHERE kind = 'LOTTERY_BET'")).toBe(2);
  });

  it('reverte pules e débitos de todas as datas se o saldo cobrir apenas uma', async () => {
    const { http } = await player(150);
    const res = await http.post('/v1/lotteries/tickets', multiDatePurchase());
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INSUFFICIENT_FUNDS');
    expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(0);
    expect(await count("SELECT count(*) AS n FROM wallet_entries WHERE kind = 'LOTTERY_BET'")).toBe(0);
  });

  it('rejeita data repetida ou formatos de seleção misturados', async () => {
    const { http } = await player(1_000);
    const payload = multiDatePurchase();
    const duplicate = await http.post('/v1/lotteries/tickets', {
      ...payload,
      selections: [payload.selections[0], payload.selections[0]],
    });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'selections.1.drawDate' })]),
    );
    const mixed = await http.post('/v1/lotteries/tickets', { ...payload, ...payload.selections[0] });
    expect(mixed.status).toBe(400);
    expect(mixed.body.details).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'selections' })]));
    expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(0);
  });

  it('um pule por extração, todos com os itens; débito do total e prêmios possíveis', async () => {
    const { person, http } = await player(10_000);
    const res = await http.post(
      '/v1/lotteries/tickets',
      purchase({
        draws: [
          { name: 'LT PT RIO 14HS', hour: 14 },
          { name: 'LT BAHIA 15HS', hour: 15 },
        ],
        items: [
          item(),
          item({ modality: 'dezena', placement: 'p1_5', guesses: ['12', '34'], amountCents: 200, split: 'total' }),
          item({ modality: 'grupo', placement: 'p1', guesses: ['05', '25'], amountCents: 100, split: 'each' }),
        ],
      }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const body = res.body as PlaceLotteryTicketsResponse;
    expect(body.tickets).toHaveLength(2);
    expect(body.totalCents).toBe(2 * (100 + 200 + 200));
    expect(body.wallet.balanceJb).toBe(10_000 - 1_000);

    const [rio] = body.tickets;
    expect(rio).toMatchObject({
      drawDate: TOMORROW,
      lottery: 'LT PT RIO 14HS',
      hour: 14,
      totalCents: 500,
      quoteTable: '800/1/8000',
      sellerId: person.displayId,
    });
    expect(rio!.puleNumber).toBeGreaterThanOrEqual(300_000_000);
    expect(rio!.items.map((i) => [i.modalityLabel, i.placementLabel, i.totalCents, i.possiblePrizeCents])).toEqual([
      ['MILHAR', '1 PRÊMIO', 100, 800_000],
      // R$ 2 ÷ 2 palpites = R$ 1 cada × 80 ÷ 5 posições = R$ 16.
      ['DEZENA', '1/5 PRÊMIO', 200, 1_600],
      // "Cada": R$ 1 por palpite × 20.
      ['GRUPO', '1 PRÊMIO', 200, 2_000],
    ]);
    expect(await count("SELECT count(*) AS n FROM wallet_entries WHERE kind = 'LOTTERY_BET'")).toBe(2);
  });

  it('faixas de colocação (1/6 … 5/6) dividem o prêmio pelas posições da faixa', async () => {
    const { http } = await player(10_000);
    const res = await http.post(
      '/v1/lotteries/tickets',
      purchase({
        items: [
          item({ placement: 'p1_6', guesses: ['3452'], amountCents: 600 }),
          item({ placement: 'p2_5', guesses: ['3452'], amountCents: 400 }),
          item({ placement: 'p5_6', guesses: ['3452'], amountCents: 200 }),
        ],
      }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(
      res.body.tickets[0].items.map((i: { placementLabel: string; possiblePrizeCents: number }) => [
        i.placementLabel,
        i.possiblePrizeCents,
      ]),
    ).toEqual([
      // R$ 6 × 8000 ÷ 6 posições.
      ['1/6 PRÊMIO', 800_000],
      // R$ 4 × 8000 ÷ 4 posições (2º ao 5º).
      ['2/5 PRÊMIO', 800_000],
      ['5/6 PRÊMIO', 800_000],
    ]);
    // Colocação inexistente continua recusada.
    const bad = await http.post('/v1/lotteries/tickets', purchase({ items: [item({ placement: 'p6_7' })] }));
    expect(bad.status).toBe(400);
  });

  it('invertida divide pelas permutações; Milhar e Centena paga as duas metades', async () => {
    const { http } = await player(100_000);
    // MILHAR E CENTENA vem desligada no padrão; ligada, paga pelas cotações da milhar e da centena.
    await setDefaultTraditionalQuote(auroraId, 'milhar_centena', 100);
    const res = await http.post(
      '/v1/lotteries/tickets',
      purchase({
        items: [
          item({ modality: 'milhar_invertida', guesses: ['1234'], amountCents: 2400 }),
          item({
            modality: 'milhar_centena',
            guesses: ['1234'],
            amountCents: 200,
            quoteCents: quote('milhar') + quote('centena'),
          }),
          item({ modality: 'duque_gp', placement: 'p1_5', guesses: ['0512'], amountCents: 100 }),
        ],
      }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.tickets[0].items.map((i: { possiblePrizeCents: number }) => i.possiblePrizeCents)).toEqual([
      // R$ 24 × 8000 ÷ 24 permutações.
      800_000,
      // R$ 1 na milhar (8000) + R$ 1 na centena (800).
      880_000,
      // Duque GP R$ 1 × 180.
      18_000,
    ]);
  });

  it('derivadas têm cotação própria: gravada no item, sem seguir a da base; 0 = não vende', async () => {
    const { http } = await player(100_000);
    // Padrão: MILHAR E CENTENA desligada (tabela oficial).
    expect(quote('milhar_centena')).toBe(0);
    const off = await http.post(
      '/v1/lotteries/tickets',
      purchase({ items: [item({ modality: 'milhar_centena', guesses: ['1234'], quoteCents: 880_000 })] }),
    );
    expect(off.status).toBe(400);
    expect(off.body.details).toEqual([{ field: 'items.0.modality', message: 'Modalidade não disponível.' }]);

    const session = await loginOperator(app, 'aurora');
    const saved = await session.http.put(`${await defaultQuoteTablePath(auroraId)}/tradicional`, {
      quotes: [
        { modality: 'centena', prizeCents: 70_000 },
        { modality: 'centena_invertida', prizeCents: 90_000 },
        { modality: 'dezena_meio', prizeCents: 0 },
      ],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);

    // CENTENA INVERTIDA paga pela cotação dela (900), não pela da CENTENA (700).
    const res = await http.post(
      '/v1/lotteries/tickets',
      purchase({
        items: [
          item({ modality: 'centena_invertida', guesses: ['123'], amountCents: 600, quoteCents: 90_000 }),
          item({ modality: 'centena_esquerda', guesses: ['123'], quoteCents: 80_000 }),
        ],
      }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    // R$ 6 × 900 ÷ 6 permutações; CENTENA ESQUERDA no padrão (800).
    expect(res.body.tickets[0].items.map((i: { possiblePrizeCents: number }) => i.possiblePrizeCents)).toEqual([
      90_000, 80_000,
    ]);
    expect(
      await asTenant(migratorPool, auroraId, async (c) =>
        (await c.query('SELECT quote_cents FROM lottery_ticket_items ORDER BY position')).rows.map(
          (r) => r.quote_cents,
        ),
      ),
    ).toEqual([90_000, 80_000]);

    const disabled = await http.post(
      '/v1/lotteries/tickets',
      purchase({ items: [item({ modality: 'dezena_meio', guesses: ['12'], quoteCents: 8_000 })] }),
    );
    expect(disabled.status).toBe(400);
    expect(disabled.body.details).toEqual([{ field: 'items.0.modality', message: 'Modalidade não disponível.' }]);
  });

  it('mais números e ESQ/MEIO: cotação própria gravada, limites do palpite e apuração por combinação', async () => {
    const { http } = await player(100_000);
    const session = await loginOperator(app, 'aurora');
    const saved = await session.http.put(`${await defaultQuoteTablePath(auroraId)}/tradicional`, {
      quotes: [
        { modality: 'duque_dez_5', prizeCents: 25_000 },
        { modality: 'centena_invertida_8', prizeCents: 0 },
      ],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);

    const cases: Array<[Record<string, unknown>, string]> = [
      [item({ modality: 'duque_dez_5', placement: 'p1_5', guesses: ['34781112'], quoteCents: 25_000 }), 'guesses'],
      [item({ modality: 'duque_dez_5', placement: 'p1_5', guesses: ['3434111213'], quoteCents: 25_000 }), 'guesses'],
      [item({ modality: 'centena_invertida_6', guesses: ['12345'] }), 'guesses'],
      [item({ modality: 'centena_invertida_9', guesses: ['123456789'], quoteCents: 80_000 }), 'modality'],
      [item({ modality: 'centena_invertida_8', guesses: ['12345678'], quoteCents: 80_000 }), 'modality'],
      [item({ modality: 'grupo_esq', guesses: ['26'] }), 'guesses'],
      [item({ modality: 'terno_gp_esq_4', placement: 'p1', guesses: ['03142325'] }), 'placement'],
    ];
    for (const [bad, field] of cases) {
      const res = await http.post('/v1/lotteries/tickets', purchase({ items: [bad] }));
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.body.details?.[0]?.field, JSON.stringify(bad)).toBe(`items.0.${field}`);
    }
    // A cotação da base não muda a da derivada (e vice-versa).
    const stale = await http.post(
      '/v1/lotteries/tickets',
      purchase({ items: [item({ modality: 'duque_dez_5', placement: 'p1_5', guesses: ['3478111213'] })] }),
    );
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('QUOTE_CHANGED');

    const res = await http.post(
      '/v1/lotteries/tickets',
      purchase({
        items: [
          item({
            modality: 'duque_dez_5',
            placement: 'p1_5',
            guesses: ['3478111213'],
            amountCents: 1000,
            quoteCents: 25_000,
          }),
          // Algarismo repetido: 122345 tem 72 arranjos de 3.
          item({ modality: 'centena_invertida_6', guesses: ['122345'], amountCents: 7200 }),
          item({ modality: 'grupo_meio', guesses: ['06'] }),
          item({ modality: 'terno_gp_esq_4', placement: 'p1_5', guesses: ['03142325'], amountCents: 400 }),
        ],
      }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const items = res.body.tickets[0].items as Array<Record<string, unknown>>;
    expect(items.map((i) => [i.modalityLabel, i.quoteCents, i.possiblePrizeCents])).toEqual([
      // R$ 10 em 10 duques (R$ 1 cada × 250); no máximo os 10 saem juntos.
      ['DUQUE DEZ 5D', 25_000, 250_000],
      // R$ 72 em 72 arranjos (R$ 1 cada × 800).
      ['CENTENA INVERTIDA 6D', 80_000, 80_000],
      ['GRUPO MEIO', 2_000, 2_000],
      // R$ 4 em 4 ternos (R$ 1 cada × 1.800); no máximo os 4 saem juntos.
      ['TERNO GP ESQ 4D', 180_000, 720_000],
    ]);

    // 1234, 5678, 9012, 3456, 7890: dezenas 34, 78, 12, 56, 90; centena 234; MEIO do 1º = 23 (grupo 6); ESQ do 1º ao
    // 5º = 12, 56, 90, 34, 78 (grupos 3, 14, 23, 9, 20).
    await settleAll(app, 'aurora', ['1234', '5678', '9012', '3456', '7890']);
    expect(await count('SELECT prize_cents::int AS n FROM pule_settlements')).toBe(
      // 3 duques premiados (34-78, 34-12, 78-12) de R$ 250 + o arranjo 234 + o grupo + 1 terno (03-14-23).
      75_000 + 80_000 + 2_000 + 180_000,
    );
  });

  it('saldo insuficiente: 409 e nada é gravado', async () => {
    const { http } = await player(150);
    const res = await http.post(
      '/v1/lotteries/tickets',
      purchase({
        draws: [
          { name: 'LT PT RIO 14HS', hour: 14 },
          { name: 'LT BAHIA 15HS', hour: 15 },
        ],
      }),
    );
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INSUFFICIENT_FUNDS');
    expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(0);
    expect(await count('SELECT count(*) AS n FROM lottery_ticket_items')).toBe(0);
  });

  it('mesma chave repete os pules sem cobrar de novo (inclusive em cliques simultâneos)', async () => {
    const { http } = await player(10_000);
    const payload = purchase();
    const results = await Promise.all([1, 2, 3].map(() => http.post('/v1/lotteries/tickets', payload)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.tickets[0].puleNumber)).size).toBe(1);
    expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(1);
    const other = await http.post('/v1/lotteries/tickets', {
      ...payload,
      items: [item({ guesses: ['9999'] })],
      draws: [{ name: 'LT BAHIA 15HS', hour: 15 }],
    });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe('CONFLICT');
    // Mesma chave, mesmas loterias e mesmo total, mas outros palpites: também é outra compra.
    const sameTotal = await http.post('/v1/lotteries/tickets', { ...payload, items: [item({ guesses: ['9999'] })] });
    expect(sameTotal.status).toBe(409);
    expect(sameTotal.body.code).toBe('CONFLICT');
  });

  it('cotação salva no meio da compra: a compra espera o salvamento e recusa com a cotação nova', async () => {
    const { http } = await player(10_000);
    const tableId = await defaultQuoteTableId(auroraId);
    const manager = await runtimePool.connect();
    try {
      // Gerente salvando a cotação (mesma trava do QuotesService), ainda sem COMMIT.
      await manager.query('BEGIN');
      await manager.query("SELECT set_config('app.tenant_id', $1, true)", [auroraId]);
      await manager.query('SELECT pg_advisory_xact_lock(7201, hashtext($1))', [auroraId]);
      await manager.query(
        `INSERT INTO traditional_quotes (tenant_id, quote_table_id, modality, prize_cents, updated_at)
         VALUES ($1, $2, 'milhar', 700000, now())
         ON CONFLICT (tenant_id, quote_table_id, modality) DO UPDATE SET prize_cents = EXCLUDED.prize_cents, updated_at = now()`,
        [auroraId, tableId],
      );
      // O jogador viu 8000 e confirma agora: a compra espera o salvamento terminar.
      // .then() dispara a requisição já (o supertest só envia quando alguém espera por ela).
      const buying = http.post('/v1/lotteries/tickets', purchase()).then((res) => res);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await manager.query('COMMIT');
      const res = await buying;
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.code).toBe('QUOTE_CHANGED');
      expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(0);
    } finally {
      manager.release();
    }
  });

  it('compra em andamento: salvar a cotação espera ela terminar', async () => {
    const { http } = await player(10_000);
    const session = await loginOperator(app, 'aurora');
    const buyer = await runtimePool.connect();
    try {
      // Compra em andamento (mesma trava compartilhada da venda), ainda sem COMMIT.
      await buyer.query('BEGIN');
      await buyer.query('SELECT pg_advisory_xact_lock_shared(7201, hashtext($1))', [auroraId]);
      let saved = false;
      const saving = session.http
        .put(`${await defaultQuoteTablePath(auroraId)}/tradicional`, {
          quotes: [{ modality: 'milhar', prizeCents: 700_000 }],
        })
        .then((res) => {
          saved = true;
          return res;
        });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(saved).toBe(false);
      await buyer.query('COMMIT');
      expect((await saving).status).toBe(200);
      const after = await http.post('/v1/lotteries/tickets', purchase());
      expect(after.body.code).toBe('QUOTE_CHANGED');
    } finally {
      buyer.release();
    }
  });

  it('reenvio de compra já feita devolve o recibo mesmo se a cotação mudou depois', async () => {
    const { http } = await player(10_000);
    const payload = purchase();
    const first = await http.post('/v1/lotteries/tickets', payload);
    expect(first.status).toBe(201);
    const session = await loginOperator(app, 'aurora');
    await session.http.put(`${await defaultQuoteTablePath(auroraId)}/tradicional`, {
      quotes: [{ modality: 'milhar', prizeCents: 700_000 }],
    });

    // Ex.: a resposta se perdeu na rede e a tela reenviou: a compra já foi feita e debitada.
    const retry = await http.post('/v1/lotteries/tickets', payload);
    expect(retry.status, JSON.stringify(retry.body)).toBe(201);
    expect(retry.body.tickets[0].puleNumber).toBe(first.body.tickets[0].puleNumber);
    expect(retry.body.tickets[0].items[0].possiblePrizeCents).toBe(800_000);
    expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(1);
  });

  it('valida catálogo, colocação, palpites e valores', async () => {
    const { http } = await player(100_000);
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ items: [item({ modality: 'inexistente', quoteCents: 1 })] }, 'items.0.modality'],
      [{ items: [item({ modality: 'duque_gp', placement: 'p1', guesses: ['0512'] })] }, 'items.0.placement'],
      [{ items: [item({ guesses: ['123'] })] }, 'items.0.guesses'],
      [{ items: [item({ modality: 'grupo', guesses: ['26'] })] }, 'items.0.guesses'],
      [{ items: [item({ modality: 'duque_dez', placement: 'p1_5', guesses: ['1212'] })] }, 'items.0.guesses'],
      [{ items: [item({ guesses: ['1111', '1111'] })] }, 'items.0.guesses'],
      [{ items: [item({ guesses: ['1111', '2222', '3333'], amountCents: 2 })] }, 'items.0.amountCents'],
      [{ draws: [{ name: 'INEXISTENTE', hour: 9 }] }, 'draws.0'],
      [
        {
          draws: [
            { name: 'LT PT RIO 14HS', hour: 14 },
            { name: 'LT PT RIO 14HS', hour: 14 },
          ],
        },
        'draws.1',
      ],
      [{ drawDate: '2026-02-30' }, 'drawDate'],
      // A Federal só corre às quartas.
      [{ drawDate: saleDayWhere((w) => w !== 3), draws: [{ name: 'LT FEDERAL', hour: 20 }] }, 'draws.0'],
      // Hora diferente da do cadastro.
      [{ draws: [{ name: 'LT PT RIO 14HS', hour: 15 }] }, 'draws.0'],
      [{ items: [] }, 'items'],
    ];
    for (const [patch, field] of cases) {
      const res = await http.post('/v1/lotteries/tickets', purchase(patch));
      expect(res.status, JSON.stringify(patch)).toBe(400);
      expect(res.body.details?.[0]?.field, JSON.stringify(patch)).toBe(field);
    }
    for (const drawDate of [drawDateOf(new Date().toISOString(), -1), drawDateOf(new Date().toISOString(), 7)]) {
      const res = await http.post('/v1/lotteries/tickets', purchase({ drawDate }));
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DRAW_CLOSED');
    }
    expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(0);

    // Quarta da janela (hoje, se a Federal ainda não fechou). Quarta à noite não há outra na janela: não confere.
    const federalDate = saleDateWhere((w) => w === 3, { from: 0, openUntil: '19:50' });
    if (federalDate) {
      const federal = await http.post(
        '/v1/lotteries/tickets',
        purchase({ drawDate: federalDate, draws: [{ name: 'LT FEDERAL', hour: 20 }] }),
      );
      expect(federal.status, JSON.stringify(federal.body)).toBe(201);
    }
  });

  it('cotação alterada ou modalidade desligada: não vende', async () => {
    const session = await loginOperator(app, 'aurora');
    await session.http.put(`${await defaultQuoteTablePath(auroraId)}/tradicional`, {
      quotes: [
        { modality: 'milhar', prizeCents: 900_000 },
        { modality: 'unidade', prizeCents: 0 },
      ],
    });
    const { http } = await player(10_000);
    const stale = await http.post('/v1/lotteries/tickets', purchase());
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('QUOTE_CHANGED');
    const off = await http.post(
      '/v1/lotteries/tickets',
      purchase({ items: [item({ modality: 'unidade', guesses: ['7'], quoteCents: 800 })] }),
    );
    expect(off.status).toBe(400);
    const ok = await http.post('/v1/lotteries/tickets', purchase({ items: [item({ quoteCents: 900_000 })] }));
    expect(ok.status).toBe(201);
    expect(ok.body.tickets[0].items[0].possiblePrizeCents).toBe(900_000);
  });

  it('exige sessão', async () => {
    expect((await api(app, 'aurora').post('/v1/lotteries/tickets', purchase())).status).toBe(401);
  });
});

describe('travas do banco e comissões', () => {
  it('não cria pule sem débito, não altera pule e grava o horário limite do cadastro', async () => {
    const { person } = await player(10_000);
    const insert = (closesAt: string) =>
      asTenant(runtimePool, auroraId, async (c) => {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO lottery_tickets (tenant_id, user_id, purchase_key, draw_date, lottery, draw_hour, closes_at,
             total_cents, quote_table)
           VALUES ($1, $2, gen_random_uuid(), $3, 'LT PT RIO 14HS', 14, $4, 100, '800/1/8000') RETURNING id`,
          [auroraId, person.id, TOMORROW, closesAt],
        );
        await c.query(
          `INSERT INTO lottery_ticket_items (tenant_id, ticket_id, position, modality, placement, guesses, amount_cents,
             split, total_cents, quote_cents, possible_prize_cents)
           VALUES ($1, $2, 1, 'milhar', 'p1', '{3452}', 100, 'total', 100, 800000, 800000)`,
          [auroraId, rows[0]!.id],
        );
      });
    await expect(insert(`${TOMORROW}T14:18:00-03:00`)).rejects.toMatchObject({ code: '23514' });
    // O horário limite enviado é trocado pelo do cadastro (14:18 do dia do sorteio).
    const client = await runtimePool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [auroraId]);
      const { rows } = await client.query<{ closes_at: Date }>(
        `INSERT INTO lottery_tickets (tenant_id, user_id, purchase_key, draw_date, lottery, draw_hour, closes_at,
           total_cents, quote_table)
         VALUES ($1, $2, gen_random_uuid(), $3, 'LT PT RIO 14HS', 14, $4, 100, '800/1/8000') RETURNING closes_at`,
        [auroraId, person.id, TOMORROW, `${drawDateOf(new Date().toISOString(), 2)}T23:59:00-03:00`],
      );
      expect(rows[0]!.closes_at.toISOString()).toBe(new Date(`${TOMORROW}T14:18:00-03:00`).toISOString());
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    await expect(
      asTenant(runtimePool, auroraId, (c) => c.query('UPDATE lottery_tickets SET total_cents = 1')),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await count('SELECT count(*) AS n FROM lottery_tickets')).toBe(0);
  });

  it('o valor apostado nas loterias gera a comissão de quem indicou, paga na apuração', async () => {
    const session = await loginOperator(app, 'aurora');
    await session.http.put('/v1/admin/commissions/settings', { referralCommissionBps: 1000 });
    const referrer: PublicUser = await createUser(app, 'aurora');
    const { http } = await player(10_000, { inviteCode: referrer.inviteCode });
    expect((await http.post('/v1/lotteries/tickets', purchase({ items: [item({ amountCents: 500 })] }))).status).toBe(
      201,
    );

    // Pendente até o resultado: nada no Saldo de quem indicou.
    expect((await session.http.get(`/v1/admin/users/${referrer.id}`)).body.wallet.balanceJb).toBe(0);
    // Apurado: 10% de R$ 5,00 no Saldo de quem indicou.
    await settleAll(app, 'aurora');
    expect((await session.http.get(`/v1/admin/users/${referrer.id}`)).body.wallet.balanceJb).toBe(50);
  });
});
