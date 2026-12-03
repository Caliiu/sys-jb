import {
  CAIXA_DRAW_CLOCK_DEFAULTS,
  CAIXA_QUOTE_CODES,
  caixaClosesAt,
  caixaDrawAt,
  caixaPrizeCents,
  caixaSaleWindow,
  caixaSaleWindows,
  caixaSizes,
  isValidCaixaDraw,
  isValidCaixaPick,
  parseCaixaModality,
  randomCaixaPick,
  settleCaixaTicket,
} from '@sysjb/contracts';
import { describe, expect, it, vi } from 'vitest';
import { fetchCaixaResult } from '../src/caixa-results/caixa-client.js';
import { normalizeCaixaFallback, normalizeCaixaPrimary } from '../src/caixa-results/caixa-normalizer.js';
import { type CaixaSyncConfig, loadCaixaConfig } from '../src/caixa-results/caixa.config.js';

const QUINA = ['05', '12', '33', '47', '71'];

describe('grade semanal de concursos', () => {
  const now = '2026-12-03T14:00:00.000Z';
  const clock = CAIXA_DRAW_CLOCK_DEFAULTS;

  it('pula sábado na Quininha e mantém os concursos consecutivos', () => {
    const sales = caixaSaleWindows(now, { contest: 7177, date: '2026-12-03' }, 'quininha', clock);
    expect(sales.map(({ contest, drawDate }) => [contest, drawDate])).toEqual([
      [7177, '2026-12-03'], [7178, '2026-12-04'], [7179, '2026-12-06'],
      [7180, '2026-12-07'], [7181, '2026-12-08'], [7182, '2026-12-09'],
    ]);
    expect(sales.map(({ provisional }) => provisional)).toEqual([false, true, true, true, true, true]);
  });

  it('aplica a grade de cada jogo a partir do concurso oficial', () => {
    expect(caixaSaleWindows(now, { contest: 3094, date: '2026-12-03' }, 'seninha', clock)
      .map(({ drawDate }) => drawDate)).toEqual(['2026-12-03', '2026-12-06', '2026-12-08']);
    expect(caixaSaleWindows(now, { contest: 3845, date: '2026-12-03' }, 'super15', clock)
      .map(({ drawDate }) => drawDate)).toEqual(['2026-12-03', '2026-12-04', '2026-12-07', '2026-12-09']);
  });
});

/** Resposta da API da Caixa (só os campos que usamos e alguns a mais, como vem de verdade). */
const primary = (extra: Record<string, unknown> = {}) => ({
  tipoJogo: 'QUINA',
  numero: 6890,
  dataApuracao: '18/10/2026',
  listaDezenas: ['71', '05', '33', '12', '47'],
  dezenasSorteadasOrdemSorteio: ['71', '05', '33', '12', '47'],
  numeroConcursoProximo: 6891,
  dataProximoConcurso: '19/10/2026',
  acumulado: false,
  ...extra,
});

/** Resposta da API reserva (loteriascaixa-api). */
const reserve = (extra: Record<string, unknown> = {}) => ({
  loteria: 'quina',
  concurso: 6890,
  data: '18/10/2026',
  dezenas: ['05', '12', '33', '47', '71'],
  proximoConcurso: 6891,
  dataProximoConcurso: '19/10/2026',
  ...extra,
});

describe('tabela de pagamentos dos jogos da Caixa', () => {
  it('códigos, descrições e valores exatos da planilha', () => {
    const sheet = Object.fromEntries(CAIXA_QUOTE_CODES.map((q) => [q.code, [q.label, q.defaultPrizeCents / 100]]));
    expect(sheet).toEqual({
      QUI12: ['QUININHA 12D', 10000],
      QUI13: ['QUININHA 13D', 6000],
      QUI14: ['QUININHA 14D', 4000],
      QUI15: ['QUININHA 15D', 3000],
      QUI16: ['QUININHA 16D', 2300],
      QUI17: ['QUININHA 17D', 1700],
      QUI18: ['QUININHA 18D', 1250],
      QUI19: ['QUININHA 19D', 960],
      QUI20: ['QUININHA 20D', 750],
      QUI25: ['QUININHA 25D', 230],
      QUI30: ['QUININHA 30D', 90],
      QUI35: ['QUININHA 35D', 40],
      QUI40: ['QUININHA 40D', 22],
      QUI45: ['QUININHA 45D', 13],
      SEN13: ['SENINHA 13D', 10000],
      SEN14: ['SENINHA 14D', 6000],
      SEN15: ['SENINHA 15D', 4000],
      SEN16: ['SENINHA 16D', 2600],
      SEN17: ['SENINHA 17D', 1600],
      SEN18: ['SENINHA 18D', 1300],
      SEN19: ['SENINHA 19D', 900],
      SEN20: ['SENINHA 20D', 650],
      SEN25: ['SENINHA 25D', 150],
      SEN30: ['SENINHA 30D', 48],
      SEN35: ['SENINHA 35D', 18],
      SEN40: ['SENINHA 40D', 9],
      SUP17: ['SUPER15 17D', 5000],
      SUP18: ['SUPER15 18D', 1000],
      SUP19: ['SUPER15 19D', 250],
      SUP20: ['SUPER15 20D', 80],
      SUP21: ['SUPER15 21D', 25],
      SUP22: ['SUPER15 22D', 8],
      SUP23: ['SUPER15 23D', 3],
    });
  });

  it('volante: quantidade da tabela, faixa do jogo, sem repetir e em ordem crescente', () => {
    const twelve = randomCaixaPick('quininha', 12, () => 0.5);
    expect(twelve).toHaveLength(12);
    expect(isValidCaixaPick('quininha', twelve)).toBe(true);
    expect(isValidCaixaPick('quininha', twelve.slice(0, 11))).toBe(false); // 11 dezenas não existe
    expect(isValidCaixaPick('quininha', [...twelve].reverse())).toBe(false); // fora de ordem
    expect(isValidCaixaPick('super15', randomCaixaPick('super15', 17))).toBe(true);
    expect(isValidCaixaPick('super15', [...randomCaixaPick('super15', 17).slice(0, 16), '26'])).toBe(false); // 26 > 25
    expect(isValidCaixaPick('seninha', ['00', ...randomCaixaPick('seninha', 13).slice(1)])).toBe(false);
    expect(caixaSizes('seninha')).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 25, 30, 35, 40]);
    expect(parseCaixaModality('quininha_12')).toEqual({ game: 'quininha', size: 12 });
    expect(parseCaixaModality('quininha_11')).toBeNull();
    expect(isValidCaixaDraw('quininha', QUINA)).toBe(true);
    expect(isValidCaixaDraw('quininha', [...QUINA, '80'])).toBe(false);
  });

  it('apuração: ganha só com TODAS as dezenas sorteadas; prêmio = valor × cotação, para baixo', () => {
    const pick = ['01', '05', '12', '20', '33', '40', '47', '50', '60', '66', '70', '71'];
    const items = [
      { position: 1, modality: 'quininha_12', guesses: pick, amountCents: 250, quoteCents: 1_000_000 },
      {
        position: 2,
        modality: 'quininha_12',
        guesses: pick.map((n) => (n === '71' ? '72' : n)).sort(),
        amountCents: 100,
        quoteCents: 1_000_000,
      },
    ];
    const outcome = settleCaixaTicket('quininha', items, QUINA);
    expect(outcome).toEqual({
      status: 'settled',
      prizeCents: 2_500_000,
      items: [{ position: 1, guesses: pick, prizeCents: 2_500_000 }],
    });
    // Quatro de cinco: nada (sem prêmio para menos acertos).
    expect(settleCaixaTicket('quininha', items.slice(1), QUINA)).toEqual({
      status: 'settled',
      prizeCents: 0,
      items: [],
    });
    expect(settleCaixaTicket('quininha', items, QUINA.slice(0, 4))).toEqual({ status: 'incomplete' });
    expect(caixaPrizeCents(3, 1_300)).toBe(39);
    expect(caixaPrizeCents(1, 1_250)).toBe(12); // R$ 0,01 × 12,50 = R$ 0,125 -> R$ 0,12
  });
});

describe('concurso à venda (America/Sao_Paulo)', () => {
  const clock = CAIXA_DRAW_CLOCK_DEFAULTS;
  const next = { contest: 6891, date: '2026-10-19' }; // segunda-feira

  it('horário do sorteio: 21h de segunda a sábado e 11h no domingo; venda até 30 min antes', () => {
    expect(caixaDrawAt('2026-10-19', clock)).toBe('2026-10-20T00:00:00.000Z');
    expect(caixaClosesAt('2026-10-19', clock)).toBe('2026-10-19T23:30:00.000Z');
    expect(caixaDrawAt('2026-10-18', clock)).toBe('2026-10-18T14:00:00.000Z'); // domingo
    expect(caixaClosesAt('2026-10-18', { ...clock, cutoffMinutes: 45 })).toBe('2026-10-18T13:15:00.000Z');
  });

  it('antes do corte vale o próximo; depois, o seguinte (data prevista); data passada ou já sorteado: fechado', () => {
    // 20:29 em Brasília: ainda o próximo.
    expect(caixaSaleWindow('2026-10-19T23:29:59.000Z', next, false, clock)).toMatchObject({
      open: true,
      contest: 6891,
      drawDate: '2026-10-19',
      closesAt: '2026-10-19T23:30:00.000Z',
      provisional: false,
    });
    // 20:30: o seguinte, com a data mínima (dia seguinte, terça 21h).
    expect(caixaSaleWindow('2026-10-19T23:30:00.000Z', next, false, clock)).toMatchObject({
      open: true,
      contest: 6892,
      drawDate: '2026-10-20',
      closesAt: '2026-10-20T23:30:00.000Z',
      provisional: true,
    });
    // 23:59 de segunda (02:59 UTC de terça): ainda no dia do concurso.
    expect(caixaSaleWindow('2026-10-20T02:59:00.000Z', next, false, clock)).toMatchObject({ contest: 6892 });
    // Terça 00:00 sem resultado da segunda: sincronização atrasada, venda fechada (não chuta o concurso).
    expect(caixaSaleWindow('2026-10-20T03:00:00.000Z', next, false, clock)).toEqual({ open: false, reason: 'STALE' });
    expect(caixaSaleWindow('2026-10-19T12:00:00.000Z', next, true, clock)).toEqual({ open: false, reason: 'STALE' });
    expect(caixaSaleWindow('2026-10-19T12:00:00.000Z', null, false, clock)).toEqual({
      open: false,
      reason: 'UNAVAILABLE',
    });
  });
});

describe('normalização das respostas', () => {
  it('API da Caixa: dezenas em ordem crescente, data ISO e o próximo concurso', () => {
    expect(normalizeCaixaPrimary('quininha', primary())).toEqual({
      ok: true,
      result: { contest: 6890, date: '2026-10-18', numbers: QUINA, next: { contest: 6891, date: '2026-10-19' } },
    });
    // Dezenas como número também valem.
    const numeric = normalizeCaixaPrimary('quininha', primary({ listaDezenas: [5, 12, 33, 47, 71] }));
    expect(numeric.ok && numeric.result.numbers).toEqual(QUINA);
  });

  it('API reserva: mesmo resultado', () => {
    expect(normalizeCaixaFallback('quininha', reserve())).toEqual(normalizeCaixaPrimary('quininha', primary()));
  });

  it('recusa o que não bate: tamanho, faixa, repetida, data, formato', () => {
    expect(normalizeCaixaPrimary('quininha', primary({ listaDezenas: ['05', '12', '33', '47'] })).ok).toBe(false);
    expect(normalizeCaixaPrimary('quininha', primary({ listaDezenas: ['05', '12', '33', '47', '81'] })).ok).toBe(false);
    expect(normalizeCaixaPrimary('quininha', primary({ listaDezenas: ['05', '05', '33', '47', '71'] })).ok).toBe(false);
    expect(normalizeCaixaPrimary('seninha', primary()).ok).toBe(false); // 5 dezenas não é Mega-Sena
    expect(normalizeCaixaPrimary('quininha', primary({ dataApuracao: '31/02/2026' })).ok).toBe(false);
    expect(normalizeCaixaPrimary('quininha', primary({ numero: -1 })).ok).toBe(false);
    expect(normalizeCaixaPrimary('quininha', '<html>').ok).toBe(false);
    expect(normalizeCaixaFallback('quininha', reserve({ dezenas: 'x' })).ok).toBe(false);
    // Próximo incoerente (número menor): o resultado vale, o próximo não.
    const odd = normalizeCaixaPrimary('quininha', primary({ numeroConcursoProximo: 6889 }));
    expect(odd.ok && odd.result.next).toBeNull();
  });
});

describe('cliente das APIs (fetch falso)', () => {
  const config: CaixaSyncConfig = {
    primaryUrl: new URL('https://caixa.test/api/'),
    fallbackUrl: new URL('https://reserva.test/api/'),
    pollMinutes: 5,
    syncMinutes: 60,
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const options = (fetchImpl: typeof fetch) => ({ fetchImpl, sleep: () => Promise.resolve(), retries: 1 });

  it('API da Caixa responde: usa ela, na rota do jogo', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json(primary()));
    const outcome = await fetchCaixaResult(config, 'quininha', null, options(fetchImpl));
    expect(outcome).toMatchObject({ status: 'ok', source: 'CAIXA', result: { contest: 6890 } });
    expect(String(fetchImpl.mock.calls[0]![0])).toBe('https://caixa.test/api/quina');
  });

  it('HTTP 500 no concurso pedido = não sorteado (a reserva também não tem)', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (url) =>
      String(url).startsWith('https://caixa.test') ? new Response('erro', { status: 500 }) : json({}, 404),
    );
    expect(await fetchCaixaResult(config, 'seninha', 2900, options(fetchImpl))).toEqual({ status: 'not_drawn' });
    expect(fetchImpl.mock.calls.map(([url]) => String(url))).toEqual([
      'https://caixa.test/api/megasena/2900',
      'https://reserva.test/api/megasena/2900',
    ]);
  });

  it('Caixa fora do ar ou com formato errado: usa a reserva (com nova tentativa antes)', async () => {
    const down = vi.fn<typeof fetch>(async (url) =>
      String(url).startsWith('https://caixa.test') ? new Response('', { status: 503 }) : json(reserve()),
    );
    expect(await fetchCaixaResult(config, 'quininha', null, options(down))).toMatchObject({
      status: 'ok',
      source: 'RESERVA',
    });
    expect(down.mock.calls.map(([url]) => String(url))).toEqual([
      'https://caixa.test/api/quina',
      'https://caixa.test/api/quina',
      'https://reserva.test/api/quina/latest',
    ]);

    const garbled = vi.fn<typeof fetch>(async (url) =>
      String(url).startsWith('https://caixa.test') ? json({ numero: 'x' }) : json(reserve()),
    );
    expect(await fetchCaixaResult(config, 'quininha', 6890, options(garbled))).toMatchObject({ source: 'RESERVA' });
  });

  it('concurso diferente do pedido é recusado; as duas falhando: erro', async () => {
    const wrong = vi.fn<typeof fetch>(async () => json(primary({ numero: 6889 })));
    await expect(fetchCaixaResult({ ...config, fallbackUrl: null }, 'quininha', 6890, options(wrong))).rejects.toThrow(
      /concurso 6889/,
    );
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(fetchCaixaResult(config, 'quininha', null, options(offline))).rejects.toThrow(/Caixa: .*reserva:/);
  });

  it('resposta grande demais é recusada', async () => {
    const huge = vi.fn<typeof fetch>(async () => new Response('x'.repeat(300_000), { status: 200 }));
    await expect(fetchCaixaResult({ ...config, fallbackUrl: null }, 'quininha', null, options(huge))).rejects.toThrow(
      /grande demais/,
    );
  });
});

describe('configuração', () => {
  it('padrões; desligável; corte precisa ser no mesmo dia', () => {
    expect(loadCaixaConfig({})).toMatchObject({
      clock: { weekdayHour: 21, sundayHour: 11, cutoffMinutes: 30 },
      sync: { pollMinutes: 5, syncMinutes: 60 },
    });
    expect(loadCaixaConfig({ CAIXA_RESULTS_ENABLED: 'false' }).sync).toBeNull();
    expect(loadCaixaConfig({ CAIXA_FALLBACK_API_URL: 'off' }).sync?.fallbackUrl).toBeNull();
    expect(() => loadCaixaConfig({ CAIXA_DRAW_HOUR_SUNDAY: '5', CAIXA_SALES_CUTOFF_MINUTES: '300' })).toThrow(
      /30 a 30/,
    );
    expect(() => loadCaixaConfig({ CAIXA_SALES_CUTOFF_MINUTES: '0' })).toThrow(/30 a 30/);
    expect(() => loadCaixaConfig({ CAIXA_SALES_CUTOFF_MINUTES: '31' })).toThrow(/30 a 30/);
    expect(() => loadCaixaConfig({ CAIXA_API_URL: 'http://caixa.gov.br/' })).toThrow(/HTTPS/);
  });
});
