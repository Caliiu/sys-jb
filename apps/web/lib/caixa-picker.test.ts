import { defaultQuotes } from '@sysjb/contracts';
import { describe, expect, it } from 'vitest';
import { caixaBoard, caixaCartTotal, caixaItemPrize, caixaSizeOptions, toggleCaixaNumber } from './caixa-picker';

describe('volante dos jogos da Caixa', () => {
  it('quantidades da tabela do jogador, sem as desligadas (cotação 0)', () => {
    const quotes = defaultQuotes();
    quotes.caixa = quotes.caixa.map((q) => (q.code === 'SUP18' ? { ...q, prizeCents: 0 } : q));
    expect(caixaSizeOptions('super15', quotes)).toEqual([
      { size: 17, code: 'SUP17', quoteCents: 500_000 },
      { size: 19, code: 'SUP19', quoteCents: 25_000 },
      { size: 20, code: 'SUP20', quoteCents: 8_000 },
      { size: 21, code: 'SUP21', quoteCents: 2_500 },
      { size: 22, code: 'SUP22', quoteCents: 800 },
      { size: 23, code: 'SUP23', quoteCents: 300 },
    ]);
  });

  it('volante de 01 ao máximo; marcar mantém a ordem e respeita o limite; desmarcar tira', () => {
    expect(caixaBoard('seninha')).toHaveLength(60);
    expect(caixaBoard('super15').at(-1)).toBe('25');
    let picked = toggleCaixaNumber([], '33', 2);
    picked = toggleCaixaNumber(picked, '05', 2);
    expect(picked).toEqual(['05', '33']);
    expect(toggleCaixaNumber(picked, '10', 2)).toEqual(['05', '33']);
    expect(toggleCaixaNumber(picked, '05', 2)).toEqual(['33']);
  });

  it('prêmio do volante e total do carrinho', () => {
    expect(caixaItemPrize({ amountCents: 250, quoteCents: 1_000_000 })).toBe(2_500_000);
    expect(
      caixaCartTotal([
        { numbers: [], amountCents: 250, quoteCents: 1 },
        { numbers: [], amountCents: 100, quoteCents: 1 },
      ]),
    ).toBe(350);
  });
});
