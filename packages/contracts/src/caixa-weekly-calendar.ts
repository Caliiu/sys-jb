import { type CaixaGame } from './caixa.js';

/** Dias da semana da grade da banca, com domingo representado por zero. */
const drawWeekdays: Record<CaixaGame, readonly number[]> = {
  quininha: [0, 1, 2, 3, 4, 5],
  seninha: [0, 2, 4],
  super15: [1, 3, 5],
};

/** A data é civil no formato AAAA-MM-DD. Meio-dia UTC preserva o dia da semana. */
export function isCaixaWeeklyDrawDate(game: CaixaGame, date: string): boolean {
  return drawWeekdays[game].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
}
