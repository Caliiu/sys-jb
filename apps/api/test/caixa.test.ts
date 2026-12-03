import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  type AdminCaixaOverview,
  type AdminTicketDetail,
  type CaixaContestsResponse,
  type CaixaGame,
  type CaixaResultsResponse,
  type LoginResponse,
  type PlaceLotteryTicketsResponse,
  CAIXA_GAMES,
  CAIXA_GAME_INFO,
  caixaSizes,
  defaultQuotes,
  drawDateOf,
} from '@sysjb/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaixaSyncService } from '../src/caixa-results/caixa-sync.service.js';
import { PrizeSettlementService } from '../src/prizes/prize-settlement.service.js';
import {
  KEYS,
  SYNTHETIC_PASSWORD,
  api,
  asTenant,
  createUser,
  defaultQuoteTablePath,
  loginOperator,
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

const NOW = () => new Date().toISOString();
const TOMORROW = drawDateOf(NOW(), 1);
const YESTERDAY = drawDateOf(NOW(), -1);
const CONTEST = 7000;
/** Volante de 12 dezenas da Quininha com 05 12 33 47 71 (o resultado premiado dos testes). */
const PICK = ['01', '05', '12', '20', '33', '40', '47', '50', '60', '66', '70', '71'];
const DRAWN = ['05', '12', '33', '47', '71'];
const QUI12 = 1_000_000;
const QUI13 = 600_000;

/** Próximo concurso de um jogo, como a sincronização grava. */
async function schedule(game: CaixaGame, contest: number, date: string) {
  await migratorPool.query(
    `INSERT INTO caixa_schedules (game, next_contest, next_date) VALUES ($1, $2, $3)
     ON CONFLICT (game) DO UPDATE SET next_contest = EXCLUDED.next_contest, next_date = EXCLUDED.next_date`,
    [game, contest, date],
  );
}

/** Resultado oficial pela função do banco (como a sincronização), com a role de runtime. */
async function official(game: CaixaGame, contest: number, numbers: string[], date = YESTERDAY) {
  const { rows } = await runtimePool.query<{ status: string }>(
    `SELECT status FROM caixa_result_store($1, $2, $3::date, $4::text[], 'CAIXA')`,
    [game, contest, date, numbers],
  );
  return rows[0]!.status;
}

async function player(funds = 10_000, extra: Record<string, unknown> = {}, bonus = 0) {
  const person = await createUser(app, 'aurora', extra);
  if (funds || bonus) {
    await asTenant(migratorPool, auroraId, (c) =>
      c.query("SELECT wallet_manual_adjust($1, $2, 0, $3, 'fundos de teste')", [person.id, funds, bonus]),
    );
  }
  const login = await api(app, 'aurora').post('/v1/auth/login', {
    document: person.document,
    password: SYNTHETIC_PASSWORD,
  });
  return { person, http: api(app, 'aurora', KEYS.aurora, { 'X-Session-Token': (login.body as LoginResponse).token }) };
}

const purchase = (extra: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  game: 'quininha',
  contest: CONTEST,
  items: [{ numbers: PICK, amountCents: 250, quoteCents: QUI12 }],
  ...extra,
});

const walletOf = (userId: string) =>
  asTenant(migratorPool, auroraId, async (c) => {
    const { rows } = await c.query('SELECT balance_jb, bonus_jb, prizes_jb FROM wallets WHERE user_id = $1', [userId]);
    return { balance: Number(rows[0].balance_jb), bonus: Number(rows[0].bonus_jb), prizes: Number(rows[0].prizes_jb) };
  });

const sweep = () => app.get(PrizeSettlementService).sweep(new Date(Date.now() + 31 * 60_000));

/** Leva os pules dos concursos para ontem (como se o sorteio tivesse corrido): a consulta de prêmios é até hoje. */
const backdate = () =>
  asTenant(migratorPool, auroraId, (c) =>
    c.query(
      `UPDATE lottery_tickets SET draw_date = $1::date,
         closes_at = ($1::date + time '20:30') AT TIME ZONE 'America/Sao_Paulo'
       WHERE contest IS NOT NULL`,
      [YESTERDAY],
    ),
  );
const TODAY = drawDateOf(NOW(), 0);

describe('catálogo do banco = @sysjb/contracts', () => {
  it('quantidades, dezenas sorteadas e faixa de cada jogo', async () => {
    for (const game of CAIXA_GAMES) {
      const { rows } = await migratorPool.query(
        'SELECT caixa_sizes($1) AS sizes, caixa_drawn($1) AS drawn, caixa_max_number($1) AS max',
        [game],
      );
      expect(rows[0]).toEqual({
        sizes: caixaSizes(game),
        drawn: CAIXA_GAME_INFO[game].drawn,
        max: CAIXA_GAME_INFO[game].maxNumber,
      });
    }
  });
});

describe('GET /v1/lotteries/caixa/contests', () => {
  it('sem sincronização: fechado; com o próximo concurso: aberto com o horário limite; atrasado: fechado', async () => {
    const { http } = await player(0);
    let body = (await http.get('/v1/lotteries/caixa/contests')).body as CaixaContestsResponse;
    expect(body.contests.map((c) => c.closedReason)).toEqual(['UNAVAILABLE', 'UNAVAILABLE', 'UNAVAILABLE']);

    await schedule('quininha', CONTEST, TOMORROW);
    await schedule('seninha', 2900, YESTERDAY); // a data passou sem resultado
    await schedule('super15', 3500, TOMORROW);
    await official('super15', 3500, [
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
      '07',
      '08',
      '09',
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
    ]);
    body = (await http.get('/v1/lotteries/caixa/contests')).body as CaixaContestsResponse;
    const quininha = body.contests.find((c) => c.game === 'quininha')!;
    expect(quininha.sale).toMatchObject({ contest: CONTEST, drawDate: TOMORROW, provisional: false });
    // Venda até 30 min antes do sorteio (21h; 11h no domingo), em Brasília.
    const sunday = new Date(`${TOMORROW}T12:00:00Z`).getUTCDay() === 0;
    expect(quininha.sale!.closesAt).toBe(new Date(`${TOMORROW}T${sunday ? '10' : '20'}:30:00-03:00`).toISOString());
    expect(body.contests.find((c) => c.game === 'seninha')).toMatchObject({ sale: null, closedReason: 'STALE' });
    // Resultado do "próximo" já chegou sem o seguinte: fechado também.
    expect(body.contests.find((c) => c.game === 'super15')).toMatchObject({
      sale: null,
      closedReason: 'STALE',
      lastResult: { contest: 3500 },
    });
  });
});

describe('POST /v1/lotteries/caixa/tickets', () => {
  beforeEach(() => schedule('quininha', CONTEST, TOMORROW));

  it('compra várias datas de uma vez, reenvia sem novo débito e recusa um lote sem saldo', async () => {
    const { person, http } = await player(750);
    const draws = await http.get('/v1/lotteries/caixa/contests');
    const quininha = (draws.body as CaixaContestsResponse).contests.find(({ game }) => game === 'quininha');
    const selections = (quininha?.sales ?? []).slice(0, 2).map(({ contest, drawDate }) => ({ contest, drawDate }));
    expect(selections).toHaveLength(2);
    const payload = purchase({ selections });
    const response = await http.post('/v1/lotteries/caixa/tickets', payload);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const body = response.body as PlaceLotteryTicketsResponse;
    expect(body.totalCents).toBe(500);
    expect(body.tickets.map(({ contest, drawDate }) => ({ contest, drawDate }))).toEqual(selections);
    expect((await walletOf(person.id)).balance).toBe(250);

    const replay = await http.post('/v1/lotteries/caixa/tickets', { ...payload, selections: [...selections].reverse() });
    expect(replay.status).toBe(201);
    expect(replay.body.tickets).toEqual(body.tickets);
    const insufficient = await http.post('/v1/lotteries/caixa/tickets', purchase({ selections }));
    expect(insufficient.status).toBe(409);
    expect(insufficient.body.code).toBe('INSUFFICIENT_FUNDS');
    expect((await walletOf(person.id)).balance).toBe(250);
    const { rows } = await asTenant(migratorPool, auroraId, (c) =>
      c.query('SELECT contest FROM lottery_tickets WHERE user_id = $1 ORDER BY contest', [person.id]),
    );
    expect(rows).toEqual(selections.map(({ contest }) => ({ contest })));
  });

  it('apura pelo concurso quando a data oficial é diferente da data do pule', async () => {
    const { person, http } = await player();
    const response = await http.post('/v1/lotteries/caixa/tickets', purchase({ drawDate: TOMORROW }));
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    await official('quininha', CONTEST, DRAWN, TODAY);
    await sweep();
    expect((await walletOf(person.id)).prizes).toBe(2_500_000);
  });

  it('um pule no concurso, cotação gravada, débito só de Saldo/Prêmios (o bônus fica)', async () => {
    const { person, http } = await player(1_000, {}, 5_000);
    const res = await http.post('/v1/lotteries/caixa/tickets', purchase());
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const body = res.body as PlaceLotteryTicketsResponse;
    expect(body.tickets).toHaveLength(1);
    expect(body.tickets[0]).toMatchObject({
      game: 'quininha',
      contest: CONTEST,
      drawDate: TOMORROW,
      lottery: 'QUININHA',
      totalCents: 250,
      items: [
        {
          modality: 'quininha_12',
          modalityLabel: 'QUININHA 12D',
          placement: 'concurso',
          guesses: PICK,
          amountCents: 250,
          quoteCents: QUI12,
          possiblePrizeCents: 2_500_000,
          isGift: false,
        },
      ],
    });
    expect(await walletOf(person.id)).toEqual({ balance: 750, bonus: 5_000, prizes: 0 });
    const { rows } = await asTenant(migratorPool, auroraId, (c) =>
      c.query("SELECT draw_code, contest FROM lottery_tickets WHERE game = 'quininha'"),
    );
    expect(rows).toEqual([{ draw_code: `QUI${CONTEST}`, contest: CONTEST }]);
  });

  it('bônus não paga: só com bônus é saldo insuficiente', async () => {
    const { http } = await player(0, {}, 5_000);
    const res = await http.post('/v1/lotteries/caixa/tickets', purchase());
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INSUFFICIENT_FUNDS');
  });

  it('repetir a chave devolve o mesmo pule; outra compra com a chave é conflito', async () => {
    const { person, http } = await player();
    const payload = purchase();
    const first = await http.post('/v1/lotteries/caixa/tickets', payload);
    const again = await http.post('/v1/lotteries/caixa/tickets', payload);
    expect(again.status).toBe(201);
    expect(again.body.tickets[0].puleNumber).toBe(first.body.tickets[0].puleNumber);
    expect((await walletOf(person.id)).balance).toBe(10_000 - 250);
    const other = await http.post('/v1/lotteries/caixa/tickets', {
      ...payload,
      items: [{ ...payload.items[0], amountCents: 300 }],
    });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe('CONFLICT');
  });

  it('compras simultâneas com a mesma chave debitam uma vez e rejeitam outro jogo', async () => {
    const { person, http } = await player();
    const payload = purchase();
    const results = await Promise.all([
      http.post('/v1/lotteries/caixa/tickets', payload),
      http.post('/v1/lotteries/caixa/tickets', payload),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0]!.body.tickets[0].puleNumber).toBe(results[1]!.body.tickets[0].puleNumber);
    expect((await walletOf(person.id)).balance).toBe(9_750);

    await schedule('seninha', CONTEST, TOMORROW);
    const key = randomUUID();
    const competing = await Promise.all([
      http.post('/v1/lotteries/caixa/tickets', { ...payload, idempotencyKey: key }),
      http.post('/v1/lotteries/caixa/tickets', {
        ...payload,
        idempotencyKey: key,
        game: 'seninha',
        items: [
          {
            numbers: Array.from({ length: 13 }, (_, i) => String(i + 1).padStart(2, '0')),
            amountCents: 250,
            quoteCents: 1_000_000,
          },
        ],
      }),
    ]);
    expect(competing.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(competing.find((r) => r.status === 409)!.body.code).toBe('CONFLICT');
    expect((await walletOf(person.id)).balance).toBe(9_500);
  });

  it('recusa volante inválido, quantidade desligada, cotação diferente e concurso que não é o da venda', async () => {
    const { http } = await player();
    const post = (items: unknown[], extra: Record<string, unknown> = {}) =>
      http.post('/v1/lotteries/caixa/tickets', purchase({ items, ...extra }));
    // Fora de ordem, 11 dezenas (não existe), dezena 81.
    expect((await post([{ numbers: [...PICK].reverse(), amountCents: 100, quoteCents: QUI12 }])).status).toBe(400);
    expect((await post([{ numbers: PICK.slice(1), amountCents: 100, quoteCents: QUI12 }])).status).toBe(400);
    expect((await post([{ numbers: [...PICK.slice(0, 11), '81'], amountCents: 100, quoteCents: QUI12 }])).status).toBe(
      400,
    );
    const changed = await post([{ numbers: PICK, amountCents: 100, quoteCents: QUI12 + 1 }]);
    expect(changed.status).toBe(409);
    expect(changed.body.code).toBe('QUOTE_CHANGED');
    const closed = await post([{ numbers: PICK, amountCents: 100, quoteCents: QUI12 }], { contest: CONTEST + 1 });
    expect(closed.status).toBe(409);
    expect(closed.body.code).toBe('DRAW_CLOSED');
    // Cotação 0 na tabela = não vende.
    const manager = await loginOperator(app, 'aurora');
    const path = await defaultQuoteTablePath(auroraId);
    expect((await manager.http.put(`${path}/caixa`, { quotes: [{ code: 'QUI13', prizeCents: 0 }] })).status).toBe(200);
    const thirteen = [...PICK, '80'];
    const off = await post([{ numbers: thirteen, amountCents: 100, quoteCents: QUI13 }]);
    expect(off.status).toBe(400);
    expect(JSON.stringify(off.body)).toContain('não disponível');
  });

  it('o banco recusa concurso fora da sincronização e volante fora da regra (segunda linha de defesa)', async () => {
    const { person } = await player();
    const insertTicket = (contest: number) =>
      asTenant(runtimePool, auroraId, (c) =>
        c.query(
          `INSERT INTO lottery_tickets (tenant_id, user_id, purchase_key, draw_date, lottery, draw_hour, closes_at,
                                        total_cents, quote_table, game, contest)
           VALUES ($1, $2, gen_random_uuid(), $3, 'QUININHA', 21, ($3::date + time '20:30') AT TIME ZONE 'America/Sao_Paulo',
                   100, '800/1/8000', 'quininha', $4) RETURNING id`,
          [auroraId, person.id, TOMORROW, contest],
        ),
      );
    await expect(insertTicket(CONTEST + 2)).rejects.toMatchObject({ code: 'SJ002' });
    await expect(
      asTenant(runtimePool, auroraId, async (c) => {
        const { rows } = await c.query(
          `INSERT INTO lottery_tickets (tenant_id, user_id, purchase_key, draw_date, lottery, draw_hour, closes_at,
                                        total_cents, quote_table, game, contest)
           VALUES ($1, $2, gen_random_uuid(), $3, 'X', 21, ($3::date + time '20:30') AT TIME ZONE 'America/Sao_Paulo',
                   100, '800/1/8000', 'quininha', $4) RETURNING id`,
          [auroraId, person.id, TOMORROW, CONTEST],
        );
        // Dezenas fora de ordem: recusado.
        await c.query(
          `INSERT INTO lottery_ticket_items (tenant_id, ticket_id, position, modality, placement, guesses, amount_cents,
                                             split, total_cents, quote_cents, possible_prize_cents)
           VALUES ($1, $2, 1, 'quininha_12', 'concurso', $3, 100, 'total', 100, $4, $5)`,
          [auroraId, rows[0].id, [...PICK].reverse(), QUI12, QUI12],
        );
      }),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('fora do limite diário da unidade, sem Milhar Brinde e com comissão (unidade e quem indicou)', async () => {
    const referrer = await createUser(app, 'aurora');
    const { person, http } = await player(10_000, { inviteCode: referrer.inviteCode });
    await asTenant(migratorPool, auroraId, async (c) => {
      await c.query(
        `UPDATE users SET daily_limit_enabled = true, daily_limit_cents = 100, unit_commission_bps = 1000,
                          gift_milhar_enabled = true WHERE id = $1`,
        [person.id],
      );
      await c.query(
        `INSERT INTO tenant_settings (tenant_id, referral_commission_bps, gift_milhar_enabled, gift_milhar_min_pule_cents)
         VALUES ($1, 500, true, 1)
         ON CONFLICT (tenant_id) DO UPDATE SET referral_commission_bps = 500, gift_milhar_enabled = true,
                                               gift_milhar_min_pule_cents = 1`,
        [auroraId],
      );
    });
    const res = await http.post(
      '/v1/lotteries/caixa/tickets',
      purchase({ items: [{ numbers: PICK, amountCents: 1_000, quoteCents: QUI12 }] }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.tickets[0].items).toHaveLength(1); // sem brinde
    const commissions = await asTenant(
      migratorPool,
      auroraId,
      async (c) =>
        (
          await c.query(
            'SELECT beneficiary, wagered_cents, unit_cents, referral_cents FROM bet_commissions ORDER BY beneficiary',
          )
        ).rows,
    );
    expect(commissions).toEqual([
      { beneficiary: 'REFERRER', wagered_cents: '1000', unit_cents: '0', referral_cents: '50' },
      { beneficiary: 'UNIT', wagered_cents: '1000', unit_cents: '100', referral_cents: '0' },
    ]);
    const spent = await asTenant(runtimePool, auroraId, async (c) =>
      Number((await c.query('SELECT unit_today_spent($1) AS n', [person.id])).rows[0].n),
    );
    expect(spent).toBe(0);
  });

  it('o jogador cancela nos primeiros minutos (aposta devolvida)', async () => {
    const { person, http } = await player();
    const res = await http.post('/v1/lotteries/caixa/tickets', purchase());
    const cancel = await http.post(`/v1/me/pules/${res.body.tickets[0].puleNumber}/cancel`, {});
    expect(cancel.status, JSON.stringify(cancel.body)).toBe(200);
    expect((await walletOf(person.id)).balance).toBe(10_000);
  });
});

describe('apuração pelo resultado do concurso', () => {
  beforeEach(() => schedule('quininha', CONTEST, TOMORROW));

  it('publicação oficial em andamento bloqueia a venda e impede débito após o resultado', async () => {
    const { person, http } = await player();
    const publisher = await runtimePool.connect();
    let sale: PromiseLike<{ status: number; body: any }> | undefined;
    try {
      await publisher.query('BEGIN');
      await publisher.query("SELECT * FROM caixa_result_store($1, $2, $3::date, $4::text[], 'CAIXA')", [
        'quininha',
        CONTEST,
        YESTERDAY,
        DRAWN,
      ]);
      sale = http.post('/v1/lotteries/caixa/tickets', purchase()).then((r) => r);
      // Prova a sobreposição: a venda chegou à trava global, com o resultado ainda sem commit.
      let waiting = false;
      const deadline = Date.now() + 4_000;
      while (Date.now() < deadline) {
        const { rows } = await migratorPool.query(
          "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND classid = 7203 AND NOT granted) AS waiting",
        );
        if (rows[0].waiting) {
          waiting = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(true);
      await publisher.query('COMMIT');
      const response = await sale;
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('DRAW_CLOSED');
      expect(await walletOf(person.id)).toEqual({ balance: 10_000, bonus: 0, prizes: 0 });
    } finally {
      await publisher.query('ROLLBACK');
      publisher.release();
      if (sale) await sale;
    }
  });

  it('paga só o volante com TODAS as dezenas, pela cotação gravada na venda; comissão paga na apuração', async () => {
    const { person, http } = await player(10_000);
    // Comissão da unidade (10%): pendente na venda, paga no Saldo na apuração.
    await asTenant(migratorPool, auroraId, (c) =>
      c.query('UPDATE users SET unit_commission_bps = 1000 WHERE id = $1', [person.id]),
    );
    const losing = PICK.map((n) => (n === '71' ? '72' : n));
    const res = await http.post(
      '/v1/lotteries/caixa/tickets',
      purchase({
        items: [
          { numbers: PICK, amountCents: 250, quoteCents: QUI12 },
          { numbers: losing, amountCents: 100, quoteCents: QUI12 },
        ],
      }),
    );
    expect(res.status).toBe(201);
    // A banca muda a cotação depois da venda: o pule paga pela gravada.
    const manager = await loginOperator(app, 'aurora');
    const path = await defaultQuoteTablePath(auroraId);
    await manager.http.put(`${path}/caixa`, { quotes: [{ code: 'QUI12', prizeCents: 1 }] });

    expect(await official('quininha', CONTEST, DRAWN)).toBe('created');
    await backdate();
    const summary = await sweep();
    expect(summary).toMatchObject({ settled: 1, awarded: 1, prizeCents: 2_500_000 });
    expect(await walletOf(person.id)).toEqual({ balance: 10_000 - 350 + 35, bonus: 0, prizes: 2_500_000 });
    const commission = await asTenant(
      migratorPool,
      auroraId,
      async (c) =>
        (
          await c.query(
            "SELECT unit_cents, credited_at IS NOT NULL AS paid FROM bet_commissions WHERE beneficiary = 'UNIT'",
          )
        ).rows,
    );
    expect(commission).toEqual([{ unit_cents: '35', paid: true }]);

    const detail = await manager.http.get(`/v1/admin/tickets/lotteries/${res.body.tickets[0].puleNumber}`);
    const ticket = detail.body as AdminTicketDetail;
    expect(ticket).toMatchObject({ status: 'WON', lotteryGame: 'quininha', contest: CONTEST, prizeCents: 2_500_000 });
    expect(ticket.result?.prizes).toEqual(DRAWN);
    expect(ticket.items.map((i) => [i.modalityLabel, i.guesses[0], i.status])).toEqual([
      ['QUININHA 12D', PICK.join('-'), 'WON'],
      ['QUININHA 12D', losing.join('-'), 'LOST'],
    ]);
    const prizes = await manager.http.get(`/v1/admin/prizes?from=${YESTERDAY}&to=${TODAY}`);
    expect(prizes.body.items).toMatchObject([
      { status: 'PAID', modalityLabel: 'QUININHA 12D', guess: PICK.join('-'), prizeCents: 2_500_000 },
    ]);
  });

  it('resultado manual da banca (só dela); o oficial diferente depois vira aviso, sem mexer no pago', async () => {
    const { http } = await player(10_000);
    await http.post('/v1/lotteries/caixa/tickets', purchase());
    // A data do concurso passou e as APIs falharam: o Gerente lança.
    await schedule('quininha', CONTEST, YESTERDAY);
    const manager = await loginOperator(app, 'aurora');
    const support = await loginOperator(app, 'aurora', { role: 'FINANCE' });
    const payload = {
      game: 'quininha',
      contest: CONTEST,
      drawDate: YESTERDAY,
      numbers: ['71', '05', '33', '12', '47'],
    };
    expect((await support.http.post('/v1/admin/caixa/results', payload)).status).toBe(403);
    expect((await manager.http.post('/v1/admin/caixa/results', { ...payload, contest: CONTEST + 1 })).status).toBe(400);
    const saved = await manager.http.post('/v1/admin/caixa/results', payload);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const overview = saved.body as AdminCaixaOverview;
    expect(overview.games[0]!.results[0]).toMatchObject({ contest: CONTEST, source: 'MANUAL', numbers: DRAWN });

    // Outra banca não vê o resultado manual.
    const boreal = await createUser(app, 'boreal');
    const login = await api(app, 'boreal').post('/v1/auth/login', {
      document: boreal.document,
      password: SYNTHETIC_PASSWORD,
    });
    const borealResults = await api(app, 'boreal', KEYS.boreal, { 'X-Session-Token': login.body.token }).get(
      '/v1/results/caixa',
    );
    expect((borealResults.body as CaixaResultsResponse).results).toEqual([]);

    await backdate();
    expect(await sweep()).toMatchObject({ settled: 1, awarded: 1 });

    // O oficial chega com outras dezenas: substitui o manual; o pago não muda, vira aviso.
    expect(await official('quininha', CONTEST, ['01', '02', '03', '04', '05'])).toBe('created');
    expect((await manager.http.post('/v1/admin/caixa/results', payload)).status).toBe(409);
    expect(await sweep()).toMatchObject({ checked: 1, reviews: 1 });
    const prizes = await manager.http.get(`/v1/admin/prizes?from=${YESTERDAY}&to=${TODAY}`);
    expect(prizes.body.reviews).toMatchObject([{ paidCents: 2_500_000, correctedCents: 0 }]);
  });

  it('adiamento além de 31 dias aguarda resultado e liquida uma única vez', async () => {
    const { person, http } = await player();
    expect((await http.post('/v1/lotteries/caixa/tickets', purchase())).status).toBe(201);
    await asTenant(migratorPool, auroraId, (c) =>
      c.query(
        `UPDATE lottery_tickets SET draw_date = $1::date,
          closes_at = ($1::date + time '20:30') AT TIME ZONE 'America/Sao_Paulo'
         WHERE contest IS NOT NULL`,
        [drawDateOf(NOW(), -60)],
      ),
    );
    expect(await sweep()).toMatchObject({ settled: 0 });
    expect((await walletOf(person.id)).balance).toBe(9_750);
    await official('quininha', CONTEST, DRAWN);
    expect(await sweep()).toMatchObject({ settled: 1, awarded: 1, prizeCents: 2_500_000 });
    expect(await sweep()).toMatchObject({ settled: 0 });
    expect((await walletOf(person.id)).prizes).toBe(2_500_000);
  });

  it('liquidações concorrentes do mesmo pule creditam o prêmio uma única vez', async () => {
    const { person, http } = await player();
    expect((await http.post('/v1/lotteries/caixa/tickets', purchase())).status).toBe(201);
    await official('quininha', CONTEST, DRAWN);
    const { rows } = await asTenant(runtimePool, auroraId, (c) =>
      c.query(
        `SELECT t.id AS ticket_id, r.id AS result_id, r.revision
         FROM lottery_tickets t JOIN caixa_results r ON r.game = t.game AND r.contest = t.contest
         WHERE t.user_id = $1 AND r.tenant_id IS NULL`,
        [person.id],
      ),
    );
    const row = rows[0]!;
    const settle = () =>
      asTenant(runtimePool, auroraId, (c) =>
        c.query('SELECT caixa_settle($1::uuid, $2::uuid, $3::integer, $4::bigint) AS settled', [
          row.ticket_id,
          row.result_id,
          row.revision,
          2_500_000,
        ]),
      );
    const outcomes = await Promise.all([settle(), settle()]);
    expect(outcomes.map((r) => r.rows[0].settled).sort()).toEqual([false, true]);
    expect((await walletOf(person.id)).prizes).toBe(2_500_000);
    expect(await sweep()).toMatchObject({ settled: 0 });
  });

  it('pule vendido depois de o resultado chegar não é apurado', async () => {
    const { http } = await player(10_000);
    await http.post('/v1/lotteries/caixa/tickets', purchase());
    await official('quininha', CONTEST, DRAWN);
    // Como se a venda tivesse acontecido depois do resultado (o banco não deixaria pela API).
    await asTenant(migratorPool, auroraId, (c) =>
      c.query("UPDATE lottery_tickets SET created_at = now() + interval '1 hour' WHERE game = 'quininha'"),
    );
    expect(await sweep()).toMatchObject({ settled: 0 });
  });
});

describe('concurso cancelado (painel)', () => {
  beforeEach(() => schedule('quininha', CONTEST, TOMORROW));

  it('cancelamentos concorrentes com venda estornam cada débito uma vez', async () => {
    const { person, http } = await player();
    expect((await http.post('/v1/lotteries/caixa/tickets', purchase())).status).toBe(201);
    const manager = await loginOperator(app, 'aurora');
    const payload = { game: 'quininha', contest: CONTEST, reason: 'Cancelamento definitivo confirmado' };
    const [first, second, sale] = await Promise.all([
      manager.http.post('/v1/admin/caixa/cancel', payload),
      manager.http.post('/v1/admin/caixa/cancel', payload),
      http.post('/v1/lotteries/caixa/tickets', purchase()),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect([201, 409]).toContain(sale.status);
    const canceled = first.status === 200 ? first : second;
    expect(canceled.body.refundedCount).toBe(sale.status === 201 ? 2 : 1);
    expect(canceled.body.refundedCents).toBe(canceled.body.refundedCount * 250);
    expect(await walletOf(person.id)).toEqual({ balance: 10_000, bonus: 0, prizes: 0 });
    const remaining = await asTenant(runtimePool, auroraId, (c) =>
      c.query('SELECT count(*)::int AS n FROM lottery_tickets WHERE user_id = $1 AND canceled_at IS NULL', [person.id]),
    );
    expect(remaining.rows[0].n).toBe(0);
    expect(await sweep()).toMatchObject({ settled: 0, awarded: 0 });
  });

  it('devolve as apostas, anula as comissões e fecha a venda; recusado com resultado e sem permissão', async () => {
    const referrer = await createUser(app, 'aurora');
    const { person, http } = await player(10_000, { inviteCode: referrer.inviteCode });
    await asTenant(migratorPool, auroraId, (c) =>
      c.query(
        `INSERT INTO tenant_settings (tenant_id, referral_commission_bps) VALUES ($1, 500)
         ON CONFLICT (tenant_id) DO UPDATE SET referral_commission_bps = 500`,
        [auroraId],
      ),
    );
    await http.post('/v1/lotteries/caixa/tickets', purchase());
    await http.post(
      '/v1/lotteries/caixa/tickets',
      purchase({ items: [{ numbers: PICK, amountCents: 100, quoteCents: QUI12 }] }),
    );
    expect((await walletOf(person.id)).balance).toBe(10_000 - 350);

    const finance = await loginOperator(app, 'aurora', { role: 'FINANCE' });
    const cancelBody = { game: 'quininha', contest: CONTEST, reason: 'Concurso cancelado pela Caixa' };
    expect((await finance.http.post('/v1/admin/caixa/cancel', cancelBody)).status).toBe(403);

    const manager = await loginOperator(app, 'aurora');
    const res = await manager.http.post('/v1/admin/caixa/cancel', cancelBody);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ refundedCount: 2, refundedCents: 350 });
    expect((await walletOf(person.id)).balance).toBe(10_000);
    const reversed = await asTenant(migratorPool, auroraId, async (c) =>
      Number((await c.query('SELECT count(*) AS n FROM bet_commissions WHERE reversed_at IS NOT NULL')).rows[0].n),
    );
    expect(reversed).toBe(2);
    expect((await manager.http.post('/v1/admin/caixa/cancel', cancelBody)).status).toBe(409);

    const closed = await http.post('/v1/lotteries/caixa/tickets', purchase());
    expect(closed.body.code).toBe('DRAW_CLOSED');
    const audit = await manager.http.get('/v1/admin/audit?action=caixa.cancel');
    expect(audit.body.items).toHaveLength(1);

    await schedule('seninha', 2900, TOMORROW);
    await official('seninha', 2900, ['01', '02', '03', '04', '05', '06']);
    const withResult = await manager.http.post('/v1/admin/caixa/cancel', {
      ...cancelBody,
      game: 'seninha',
      contest: 2900,
    });
    expect(withResult.status).toBe(409);
  });
});

describe('sincronização com a Caixa (fetch falso)', () => {
  it('grava o resultado e o próximo concurso; busca os concursos pulados; reserva quando a Caixa falha', async () => {
    const sync = app.get(CaixaSyncService);
    // Ligada só neste teste (os testes rodam sem busca automática).
    const config = (sync as unknown as { config: { caixa: { sync: unknown } } }).config;
    config.caixa.sync = {
      primaryUrl: new URL('https://caixa.test/api/'),
      fallbackUrl: new URL('https://reserva.test/api/'),
      pollMinutes: 5,
      syncMinutes: 60,
    };
    try {
      const body = (contest: number, numbers: string[]) => ({
        numero: contest,
        dataApuracao: '18/10/2026',
        listaDezenas: numbers,
        numeroConcursoProximo: contest + 1,
        dataProximoConcurso: '19/10/2026',
      });
      const quina = ['05', '12', '33', '47', '71'];
      const fetchImpl = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url === 'https://caixa.test/api/quina') return Response.json(body(6890, quina));
        if (url === 'https://caixa.test/api/quina/6889')
          return Response.json(body(6889, ['01', '02', '03', '04', '05']));
        if (url === 'https://caixa.test/api/megasena') return new Response('', { status: 503 });
        if (url === 'https://reserva.test/api/megasena/latest') {
          return Response.json({
            concurso: 2900,
            data: '18/10/2026',
            dezenas: ['01', '10', '20', '30', '40', '60'],
            proximoConcurso: 2901,
            dataProximoConcurso: '21/10/2026',
          });
        }
        return new Response('', { status: 500 });
      });
      sync.clientOptions = { fetchImpl, sleep: () => Promise.resolve() };
      await schedule('quininha', 6889, '2026-10-17');

      const summary = await sync.sync(new Date(), { force: true });
      expect(summary).toMatchObject({ checked: 3, created: 3, failed: 1 });
      const { rows } = await migratorPool.query(
        'SELECT game, contest, source, numbers FROM caixa_results ORDER BY game, contest',
      );
      expect(rows).toEqual([
        { game: 'quininha', contest: 6889, source: 'CAIXA', numbers: ['01', '02', '03', '04', '05'] },
        { game: 'quininha', contest: 6890, source: 'CAIXA', numbers: quina },
        { game: 'seninha', contest: 2900, source: 'RESERVA', numbers: ['01', '10', '20', '30', '40', '60'] },
      ]);
      const schedules = await migratorPool.query(
        "SELECT game, next_contest, to_char(next_date, 'YYYY-MM-DD') AS next_date FROM caixa_schedules ORDER BY game",
      );
      expect(schedules.rows).toEqual([
        { game: 'quininha', next_contest: 6891, next_date: '2026-10-19' },
        { game: 'seninha', next_contest: 2901, next_date: '2026-10-21' },
      ]);
      // Repetido: nada muda; pedido de novo em menos de um minuto: não consulta.
      const calls = fetchImpl.mock.calls.length;
      expect(await sync.sync(new Date(), { force: true })).toMatchObject({ checked: 0 });
      expect(fetchImpl.mock.calls.length).toBe(calls);
    } finally {
      config.caixa.sync = null;
      sync.clientOptions = {};
    }
  });
});

describe('recuperação de resultados antigos', () => {
  it('recupera aposta além da janela de dez concursos sem regredir a agenda', async () => {
    await schedule('quininha', CONTEST, TOMORROW);
    const { http } = await player();
    expect((await http.post('/v1/lotteries/caixa/tickets', purchase())).status).toBe(201);
    const sync = app.get(CaixaSyncService);
    const config = (sync as unknown as { config: { caixa: { sync: unknown } } }).config;
    config.caixa.sync = {
      primaryUrl: new URL('https://caixa.test/api/'),
      fallbackUrl: null,
      pollMinutes: 5,
      syncMinutes: 60,
    };
    const latest = CONTEST + 30;
    const body = (contest: number) => ({
      numero: contest,
      dataApuracao: '18/10/2026',
      listaDezenas: DRAWN,
      numeroConcursoProximo: contest + 1,
      dataProximoConcurso: '19/10/2026',
    });
    let available = false;
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/quina')) return Response.json(body(latest));
      if (available && url.endsWith(`/quina/${CONTEST}`)) return Response.json(body(CONTEST));
      return new Response('', { status: 500 });
    });
    sync.clientOptions = { fetchImpl, retries: 0 };
    try {
      const now = new Date();
      await sync.sync(now, { force: true });
      available = true;
      await sync.sync(new Date(now.getTime() + 61_000), { force: true });
      const result = await migratorPool.query(
        'SELECT contest FROM caixa_results WHERE game = $1 AND contest = $2 AND tenant_id IS NULL',
        ['quininha', CONTEST],
      );
      expect(result.rows).toEqual([{ contest: CONTEST }]);
      const next = await migratorPool.query("SELECT next_contest FROM caixa_schedules WHERE game = 'quininha'");
      expect(next.rows[0].next_contest).toBe(latest + 1);
    } finally {
      config.caixa.sync = null;
      sync.clientOptions = {};
    }
  });
});

describe('cotações (painel)', () => {
  it('padrão da planilha em toda tabela; editar grava só o alterado, auditado; nova tabela copia', async () => {
    const manager = await loginOperator(app, 'aurora');
    const path = await defaultQuoteTablePath(auroraId);
    const before = await manager.http.get(path);
    expect(before.body.caixa).toEqual(defaultQuotes().caixa);
    const res = await manager.http.put(`${path}/caixa`, { quotes: [{ code: 'SUP17', prizeCents: 450_000 }] });
    expect(res.status).toBe(200);
    expect(res.body.caixa.find((q: { code: string }) => q.code === 'SUP17').prizeCents).toBe(450_000);
    expect((await manager.http.put(`${path}/caixa`, { quotes: [{ code: 'SUP16', prizeCents: 1 }] })).status).toBe(400);
    const copy = await manager.http.post('/v1/admin/quote-tables', { name: 'Cópia', copyFromId: before.body.id });
    expect(copy.body.caixa.find((q: { code: string }) => q.code === 'SUP17').prizeCents).toBe(450_000);
    const { http } = await player(0);
    const quotes = await http.get('/v1/quotes');
    expect(quotes.body.caixa.find((q: { code: string }) => q.code === 'SUP17').prizeCents).toBe(450_000);
  });
});
