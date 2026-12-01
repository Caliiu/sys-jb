import {
  CAIXA_GAME_INFO,
  type CaixaGame,
  type PublicQuotes,
  caixaNumber,
  caixaPrizeCents,
  caixaQuoteCents,
  caixaQuoteCode,
  caixaSizes,
  sortCaixaNumbers,
} from '@sysjb/contracts';

/** Quantidade de dezenas à venda na tabela do jogador (cotação 0 = desligada, não aparece). */
export interface CaixaSizeOption {
  size: number;
  code: string;
  quoteCents: number;
}

export const caixaSizeOptions = (game: CaixaGame, quotes: Pick<PublicQuotes, 'caixa'>): CaixaSizeOption[] =>
  caixaSizes(game)
    .map((size) => ({ size, code: caixaQuoteCode(game, size), quoteCents: caixaQuoteCents(quotes, game, size) }))
    .filter((option) => option.quoteCents > 0);

/** Todas as dezenas do volante do jogo ("01" … "80"). */
export const caixaBoard = (game: CaixaGame): string[] =>
  Array.from({ length: CAIXA_GAME_INFO[game].maxNumber }, (_, i) => caixaNumber(i + 1));

/**
 * Marca ou desmarca uma dezena (volante sempre em ordem crescente). Marcar além de `limit` não muda nada: o jogador
 * desmarca uma antes.
 */
export function toggleCaixaNumber(selected: readonly string[], number: string, limit: number): string[] {
  if (selected.includes(number)) return selected.filter((n) => n !== number);
  if (selected.length >= limit) return [...selected];
  return sortCaixaNumbers([...selected, number]);
}

/** Volante no carrinho, com a cotação que o jogador viu (a API confere de novo). */
export interface CaixaCartItem {
  numbers: string[];
  amountCents: number;
  quoteCents: number;
}

export const caixaItemPrize = (item: Pick<CaixaCartItem, 'amountCents' | 'quoteCents'>) =>
  caixaPrizeCents(item.amountCents, item.quoteCents);

export const caixaCartTotal = (items: readonly CaixaCartItem[]) =>
  items.reduce((sum, item) => sum + item.amountCents, 0);
