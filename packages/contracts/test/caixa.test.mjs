import assert from 'node:assert/strict';
import { test } from 'node:test';
import { caixaPrizeCents, randomCaixaPick, settleCaixaTicket, caixaSaleWindow, CAIXA_DRAW_CLOCK_DEFAULTS } from '../dist/caixa.js';

test('prizes use integer cents and reject precision loss', () => {
  assert.equal(caixaPrizeCents(101, 123), 124);
  assert.equal(caixaPrizeCents(1_000_000, 100_000_000), 1_000_000_000_000);
  for (const value of [NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => caixaPrizeCents(value, 100), RangeError);
    assert.throws(() => caixaPrizeCents(100, value), RangeError);
  }
  assert.throws(() => caixaPrizeCents(Number.MAX_SAFE_INTEGER, 101), RangeError);
});

test('ticket aggregate also rejects precision loss', () => {
  const item = { position: 1, modality: 'quininha_12', guesses: ['01','02','03','04','05'], amountCents: Number.MAX_SAFE_INTEGER, quoteCents: 100 };
  assert.throws(() => settleCaixaTicket('quininha', [item, { ...item, position: 2 }], item.guesses), RangeError);
});

test('random picks only accept table sizes', () => {
  for (const size of [5, 11, 21, 46, -1, 12.5]) assert.throws(() => randomCaixaPick('quininha', size), RangeError);
  assert.equal(randomCaixaPick('quininha', 12).length, 12);
});

test('sale window retains provisional next-day rule and waits when stale', () => {
  const next = { contest: 123, date: '2026-10-23' };
  const sale = caixaSaleWindow('2026-10-23T21:00:00-03:00', next, false, CAIXA_DRAW_CLOCK_DEFAULTS);
  assert.equal(sale.contest, 124);
  assert.equal(sale.drawDate, '2026-10-24');
  assert.equal(sale.provisional, true);
  assert.deepEqual(caixaSaleWindow('2026-10-24T10:00:00-03:00', next, false, CAIXA_DRAW_CLOCK_DEFAULTS), { open: false, reason: 'STALE' });
});
