import { CAIXA_GAME_INFO, type CaixaGame, caixaNumber, isValidCaixaDraw, sortCaixaNumbers } from '@sysjb/contracts';

/**
 * Dezenas digitadas no lançamento manual ("5 12 33-47,71"): separadas por espaço, vírgula, ponto e vírgula ou hífen,
 * com ou sem zero à esquerda. Confere a quantidade e a faixa do jogo (a API confere de novo) e devolve em ordem
 * crescente, com 2 dígitos.
 */
export function parseCaixaNumbers(
  game: CaixaGame,
  text: string,
): { ok: true; numbers: string[] } | { ok: false; message: string } {
  const info = CAIXA_GAME_INFO[game];
  const invalid = {
    ok: false as const,
    message: `Informe ${info.drawn} dezenas diferentes, de 01 a ${info.maxNumber}.`,
  };
  const parts = text
    .split(/[\s,;-]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.some((part) => !/^\d{1,2}$/.test(part))) return invalid;
  const numbers = sortCaixaNumbers(parts.map((part) => caixaNumber(Number(part))));
  return isValidCaixaDraw(game, numbers) ? { ok: true, numbers } : invalid;
}
