import { type AdminDraw, drawDateOf, weekdayOfDate } from '@sysjb/contracts';
import { describe, expect, it } from 'vitest';
import {
  closesAtFrom,
  drawExceptionBody,
  drawFormBody,
  drawFormOf,
  emptyDrawForm,
  filterDraws,
  minutesBefore,
  nextSortOrder,
  resultSourceFrom,
  weekdaysLabel,
} from './draws';

const NOW = '2026-10-13T15:00:00.000Z';

const DRAW: AdminDraw = {
  id: '11111111-1111-4111-8111-111111111111',
  group: 'RIO/FEDERAL',
  name: 'LT PT RIO 09HS',
  code: 'PT09',
  hour: 9,
  drawTime: '09:20',
  closesAt: '09:15',
  weekdays: [1, 2, 3, 4, 5, 6],
  games: ['lotteries', 'fazendinha'],
  result: { lottery: 'rj', extraction: 9 },
  active: true,
  sortOrder: 10,
  hasBets: false,
};

/** Próxima data (a partir de amanhã) no dia da semana pedido. */
const nextWeekday = (weekday: number) => {
  for (let offset = 1; offset <= 7; offset++) {
    const date = drawDateOf(NOW, offset);
    if (weekdayOfDate(date) === weekday) return date;
  }
  throw new Error('sem data');
};

describe('rótulos', () => {
  it('dias: todos, intervalos de 3+ dias e dias soltos (Seg…Dom)', () => {
    expect(weekdaysLabel([0, 1, 2, 3, 4, 5, 6])).toBe('Todos os dias');
    expect(weekdaysLabel([1, 2, 3, 4, 5, 6])).toBe('Seg–Sáb');
    expect(weekdaysLabel([3, 6])).toBe('Qua, Sáb');
    expect(weekdaysLabel([0, 3])).toBe('Qua, Dom');
    expect(weekdaysLabel([1, 2, 3, 5])).toBe('Seg–Qua, Sex');
  });
});

describe('limite em minutos <-> venda até', () => {
  it('converte nos dois sentidos, sem passar da meia-noite', () => {
    expect(minutesBefore('09:20', '09:15')).toBe(5);
    expect(minutesBefore('19:00', '18:30')).toBe(30);
    expect(closesAtFrom('09:20', 5)).toBe('09:15');
    expect(closesAtFrom('09:20', 0)).toBe('09:20');
    expect(closesAtFrom('00:10', 10)).toBe('00:00');
    expect(closesAtFrom('00:10', 11)).toBeNull();
    expect(closesAtFrom('9:20', 5)).toBeNull();
    expect(closesAtFrom('09:20', -1)).toBeNull();
    expect(drawFormOf(DRAW).limitMinutes).toBe('5');
  });

  it('o formulário vira o corpo da API (maiúsculas, dias e jogos em ordem)', () => {
    const result = drawFormBody({
      ...drawFormOf(DRAW),
      group: ' rio ',
      name: 'lt pt rio 09hs',
      limitMinutes: '20',
      weekdays: [6, 1],
      games: ['fazendinha', 'lotteries'],
    });
    expect(result).toEqual({
      ok: true,
      body: {
        group: 'RIO',
        name: 'LT PT RIO 09HS',
        code: 'PT09',
        drawTime: '09:20',
        closesAt: '09:00',
        weekdays: [1, 6],
        games: ['lotteries', 'fazendinha'],
        result: { lottery: 'rj', extraction: 9 },
        active: true,
        sortOrder: 10,
      },
    });
  });

  it('recusa campos vazios, limite inválido ou antes da meia-noite, código e ordem inválidos', () => {
    expect(drawFormBody({ ...emptyDrawForm(10), limitMinutes: '', weekdays: [], games: [] })).toEqual({
      ok: false,
      fieldErrors: {
        group: 'Informe a categoria.',
        name: 'Informe o nome da loteria.',
        drawTime: 'Informe o horário (HH:MM).',
        closesAt: 'Informe os minutos (0 ou mais).',
        weekdays: 'Escolha pelo menos um dia.',
        games: 'Escolha pelo menos um jogo.',
      },
    });
    const late = drawFormBody({ ...drawFormOf(DRAW), drawTime: '00:30', limitMinutes: '31' });
    expect(late).toMatchObject({ ok: false, fieldErrors: { closesAt: expect.stringContaining('meia-noite') } });
    expect(drawFormBody({ ...drawFormOf(DRAW), code: 'PT 09' })).toMatchObject({
      fieldErrors: { code: expect.any(String) },
    });
    expect(drawFormBody({ ...drawFormOf(DRAW), sortOrder: '100001' })).toMatchObject({
      fieldErrors: { sortOrder: expect.any(String) },
    });
  });

  it('com pules vendidas: nome e hora travados, minutos livres', () => {
    const locked = { name: DRAW.name, hour: 9 };
    expect(drawFormBody({ ...drawFormOf(DRAW), drawTime: '09:40' }, locked)).toMatchObject({ ok: true });
    expect(drawFormBody({ ...drawFormOf(DRAW), drawTime: '10:20' }, locked)).toMatchObject({
      fieldErrors: { drawTime: expect.stringContaining('09h') },
    });
    expect(drawFormBody({ ...drawFormOf(DRAW), name: 'OUTRO' }, locked)).toMatchObject({
      fieldErrors: { name: expect.any(String) },
    });
  });

  it('ordem sugerida e fonte do resultado', () => {
    expect(nextSortOrder([DRAW, { ...DRAW, sortOrder: 40 }])).toBe(50);
    expect(nextSortOrder([])).toBe(10);
    expect(resultSourceFrom('rj:9')).toEqual({ lottery: 'rj', extraction: 9 });
    expect(resultSourceFrom('xx:9')).toBeNull();
  });
});

describe('filtros', () => {
  const draws = [DRAW, { ...DRAW, id: '2', name: 'LT FEDERAL 19HS', code: 'FED19', group: 'FEDERAL', active: false }];
  it('categoria, situação e busca por nome ou código', () => {
    expect(filterDraws(draws, { group: 'FEDERAL', situation: 'todas', search: '' }).map((d) => d.id)).toEqual(['2']);
    expect(filterDraws(draws, { group: '', situation: 'ativas', search: '' }).map((d) => d.id)).toEqual([DRAW.id]);
    expect(filterDraws(draws, { group: '', situation: 'inativas', search: '' }).map((d) => d.id)).toEqual(['2']);
    expect(filterDraws(draws, { group: '', situation: 'todas', search: 'fed19' }).map((d) => d.id)).toEqual(['2']);
    expect(filterDraws(draws, { group: '', situation: 'todas', search: 'rio' }).map((d) => d.id)).toEqual([DRAW.id]);
  });
});

describe('exceções de data', () => {
  const draws = [DRAW];
  it('data de hoje até um ano', () => {
    const base = { kind: 'CANCEL' as const, drawId: '', note: '' };
    expect(drawExceptionBody({ ...base, date: '' }, draws, NOW)).toMatchObject({
      fieldErrors: { date: 'Informe a data.' },
    });
    expect(drawExceptionBody({ ...base, date: drawDateOf(NOW, -1) }, draws, NOW)).toMatchObject({
      fieldErrors: { date: 'Escolha uma data de hoje até um ano.' },
    });
    expect(drawExceptionBody({ ...base, date: drawDateOf(NOW, 367) }, draws, NOW)).toMatchObject({ ok: false });
    expect(drawExceptionBody({ ...base, date: drawDateOf(NOW, 0), note: ' Feriado ' }, draws, NOW)).toEqual({
      ok: true,
      body: { date: drawDateOf(NOW, 0), kind: 'CANCEL', drawId: null, note: 'Feriado' },
    });
  });

  it('extra exige a loteria e um dia em que ela não corre; cancelar uma loteria, um dia em que corre', () => {
    const sunday = nextWeekday(0);
    const monday = nextWeekday(1);
    expect(drawExceptionBody({ date: sunday, kind: 'EXTRA', drawId: '', note: '' }, draws, NOW)).toMatchObject({
      fieldErrors: { drawId: 'Escolha a loteria do sorteio extra.' },
    });
    expect(drawExceptionBody({ date: monday, kind: 'EXTRA', drawId: DRAW.id, note: '' }, draws, NOW)).toMatchObject({
      fieldErrors: { date: 'A loteria já corre nesse dia da semana.' },
    });
    expect(drawExceptionBody({ date: sunday, kind: 'EXTRA', drawId: DRAW.id, note: '' }, draws, NOW)).toMatchObject({
      ok: true,
    });
    expect(drawExceptionBody({ date: sunday, kind: 'CANCEL', drawId: DRAW.id, note: '' }, draws, NOW)).toMatchObject({
      fieldErrors: { date: 'A loteria não corre nesse dia da semana.' },
    });
    expect(drawExceptionBody({ date: monday, kind: 'CANCEL', drawId: DRAW.id, note: '' }, draws, NOW)).toMatchObject({
      ok: true,
      body: { drawId: DRAW.id },
    });
  });
});
