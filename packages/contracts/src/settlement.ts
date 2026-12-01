/**
 * Apuração: confere os pules contra o resultado da extração e calcula o prêmio. Os prêmios do resultado vêm do 1º em
 * diante, como o jogador vê (resultFullPrizes: nas loterias de 7 prêmios, o 6º é a soma e o 7º a multiplicação).
 *
 * Mesma conta do "Possível prêmio" do recibo (lotteryHitPrizeCents), em inteiros: cada acerto paga valor do palpite ×
 * cotação ÷ R$ 1,00 × fração da colocação ÷ combinações (arranjos nas invertidas), arredondado para baixo no centavo.
 * O mesmo palpite que sai em duas posições da colocação ganha duas vezes. Combos (duque, terno, quina…) ganham uma vez
 * por palpite, pela cotação da modalidade; nos de mais números (duque/terno com N números), cada combinação premiada
 * paga a sua parte. Regras de cada modalidade: texto "Como jogar" da operação.
 */

import { type FazendinhaModeId, FAZENDINHA_MODES } from './fazendinha.js';
import {
  type LotteryModality,
  type LotteryModalitySide,
  type LotterySplit,
  binomial,
  findLotteryModality,
  findLotteryPlacement,
  guessParts,
  lotteryCombinations,
  lotteryHitPrizeCents,
  placementShare,
} from './lotteries.js';
import { resultGroupOf } from './results.js';

/** Item sem regra de apuração (modalidade ou colocação desconhecida): o pule fica pendente, nunca é dado como perdido. */
export class SettlementRuleError extends Error {}

/** Números de um prêmio sorteado. */
interface DrawnNumber {
  /** Os 4 últimos dígitos (a Federal tem 5); null no 7º prêmio das loterias de 7, que é só uma centena. */
  milhar: string | null;
  centena: string;
  group: number;
}

const drawnNumber = (number: string): DrawnNumber => ({
  milhar: number.length >= 4 ? number.slice(-4) : null,
  centena: number.slice(-3),
  group: resultGroupOf(number),
});

/**
 * Os `length` algarismos do prêmio que a modalidade confere: do fim (milhar, centena, dezena, unidade) ou, nas
 * ESQ/MEIO, do começo da milhar (esq: a partir do 1º dígito; meio: do 2º). null = o prêmio não tem esse número (sem
 * milhar: o 7º prêmio, que é só uma centena).
 */
function drawnDigits(n: DrawnNumber, length: number, side?: LotteryModalitySide): string | null {
  if (side) {
    if (n.milhar === null) return null;
    const from = side === 'esq' ? 0 : 1;
    return n.milhar.slice(from, from + length);
  }
  return length >= 4 ? n.milhar : n.centena.slice(-length);
}

/** Grupo do prêmio pela tabela do bicho (01–04 = 1 … 97–00 = 25), da dezena final ou da ESQ/MEIO; null = sem milhar. */
function drawnGroup(n: DrawnNumber, side?: LotteryModalitySide): number | null {
  if (!side) return n.group;
  const dezena = drawnDigits(n, 2, side);
  return dezena === null ? null : resultGroupOf(dezena);
}

/** Os algarismos de `drawn` saem do palpite, cada um usado no máximo quantas vezes aparece nele (invertidas). */
function containsDigits(guess: string, drawn: string): boolean {
  const left = [...guess];
  for (const digit of drawn) {
    const i = left.indexOf(digit);
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

/**
 * Acerto de um palpite das modalidades de um número (exceto MILHAR E CENTENA) num prêmio sorteado. Invertidas: o
 * número sorteado é um dos arranjos do palpite (no máximo um arranjo acerta por prêmio).
 */
function numberHit(modality: LotteryModality, guess: string, n: DrawnNumber): boolean {
  if (modality.groups) return drawnGroup(n, modality.side) === Number(guess);
  const drawn = drawnDigits(n, modality.pick ?? modality.digits, modality.side);
  if (drawn === null) return false;
  return modality.kind === 'inverted' ? containsDigits(guess, drawn) : drawn === guess;
}

/** Passe: um grupo no 1º prêmio e o outro nas demais posições (Vai: na ordem do palpite; Vai e Vem: em qualquer ordem). */
const PASSE_ANY_ORDER: Record<string, boolean> = { passe_vai: false, passe_vai_vem: true };

/**
 * Combinações premiadas de um palpite combo nas posições sorteadas. Grupos/dezenas: os números do palpite que saíram
 * (cada um contado uma vez); com mais números, cada combinação de `pick` deles; sem, 1 quando sai o mínimo (`hits`).
 */
function comboWins(modality: LotteryModality, guess: string, drawn: DrawnNumber[]): number {
  const parts = guessParts(modality, guess);
  const anyOrder = PASSE_ANY_ORDER[modality.id];
  if (anyOrder !== undefined) {
    const [first, ...others] = drawn;
    const rest = new Set(others.map((n) => n.group));
    const [a, b] = parts.map(Number) as [number, number];
    return (first!.group === a && rest.has(b)) || (anyOrder && first!.group === b && rest.has(a)) ? 1 : 0;
  }
  if (!modality.hits) throw new SettlementRuleError(`modalidade sem regra de apuração: ${modality.id}`);
  const out = new Set<string>();
  for (const n of drawn) {
    const value = modality.groups ? drawnGroup(n, modality.side) : drawnDigits(n, 2, modality.side);
    if (value !== null) out.add(typeof value === 'number' ? String(value).padStart(2, '0') : value);
  }
  const hits = parts.filter((part) => out.has(part)).length;
  if (modality.pick) return binomial(hits, modality.pick);
  return hits >= modality.hits ? 1 : 0;
}

/** Item de um pule de Loterias, como gravado na venda. */
export interface LotterySettlementItem {
  /** Ordem do item no pule (1 em diante). */
  position: number;
  modality: string;
  placement: string;
  guesses: readonly string[];
  amountCents: number;
  split: LotterySplit;
  /** Cotação gravada no item (na MILHAR E CENTENA, a soma das duas). */
  quoteCents: number;
  /** Só na MILHAR E CENTENA: a cotação da centena gravada na venda. */
  centenaQuoteCents: number | null;
}

/** Item premiado: os palpites que ganharam e o prêmio do item. */
export interface ItemPrize {
  position: number;
  guesses: string[];
  prizeCents: number;
}

function modalityOf(id: string): LotteryModality {
  const modality = findLotteryModality(id);
  if (!modality) throw new SettlementRuleError(`modalidade desconhecida: ${id}`);
  return modality;
}

/**
 * Posições do resultado (1 = 1º prêmio) que o item confere: as da colocação gravada; nos combos, as da colocação da
 * modalidade (regra atual, que vale também para pules antigos de Sena 1/5 e Passe 1/2).
 */
export function lotteryItemPositions(item: Pick<LotterySettlementItem, 'modality' | 'placement'>): number[] {
  const modality = modalityOf(item.modality);
  const placement = findLotteryPlacement(modality.fixedPlacement ?? item.placement);
  if (!placement) throw new SettlementRuleError(`colocação desconhecida: ${item.placement}`);
  return placement.positions;
}

/** Confere um item contra os prêmios sorteados (do 1º em diante). null = item sem prêmio. */
export function settleLotteryItem(item: LotterySettlementItem, prizes: readonly string[]): ItemPrize | null {
  const modality = modalityOf(item.modality);
  const positions = lotteryItemPositions(item);
  if (prizes.length < Math.max(...positions)) throw new SettlementRuleError('resultado sem todas as posições');
  const guessCount = item.guesses.length;
  const won: Array<{ guess: string; prizeCents: number }> = [];

  if (modality.id === 'palpitao') {
    const drawn = new Set(positions.map((p) => prizes[p - 1]!.slice(-2)));
    for (const guess of item.guesses) {
      const hits = guessParts(modality, guess).filter((number) => drawn.has(number)).length;
      if (hits < 3) continue;
      const prizeCents = lotteryHitPrizeCents(item.amountCents, item.split, guessCount, item.quoteCents, {
        num: 1,
        den: 10 ** (5 - hits),
      });
      if (prizeCents > 0) won.push({ guess, prizeCents });
    }
  } else if (modality.kind === 'combo') {
    const drawn = positions.map((p) => drawnNumber(prizes[p - 1]!));
    // A cotação já é da colocação fixa: um prêmio por combinação premiada (o palpite inteiro, fora os de mais números).
    for (const guess of item.guesses) {
      const wins = comboWins(modality, guess, drawn);
      if (wins === 0) continue;
      const each = lotteryHitPrizeCents(
        item.amountCents,
        item.split,
        guessCount,
        item.quoteCents,
        { num: 1, den: 1 },
        lotteryCombinations(modality, guess),
      );
      if (each > 0) won.push({ guess, prizeCents: each * wins });
    }
  } else {
    const placement = findLotteryPlacement(item.placement)!;
    if (modality.kind === 'milhar_centena' && !(item.centenaQuoteCents && item.centenaQuoteCents > 0)) {
      throw new SettlementRuleError('MILHAR E CENTENA sem a cotação da centena');
    }
    for (const guess of item.guesses) {
      let prizeCents = 0;
      for (const position of positions) {
        const n = drawnNumber(prizes[position - 1]!);
        const share = placementShare(placement, position);
        if (modality.kind === 'milhar_centena') {
          // Metade do valor na milhar e metade na centena: acertou a milhar, ganha as duas; só a centena, a metade dela.
          const quote =
            n.milhar === guess ? item.quoteCents : n.centena === guess.slice(1) ? item.centenaQuoteCents! : 0;
          prizeCents += lotteryHitPrizeCents(item.amountCents, item.split, guessCount, quote, {
            num: share.num,
            den: share.den * 2,
          });
        } else if (numberHit(modality, guess, n)) {
          const combinations = lotteryCombinations(modality, guess);
          prizeCents += lotteryHitPrizeCents(
            item.amountCents,
            item.split,
            guessCount,
            item.quoteCents,
            share,
            combinations,
          );
        }
      }
      if (prizeCents > 0) won.push({ guess, prizeCents });
    }
  }

  if (won.length === 0) return null;
  return {
    position: item.position,
    guesses: won.map((w) => w.guess),
    prizeCents: won.reduce((sum, w) => sum + w.prizeCents, 0),
  };
}

export type TicketSettlement =
  /** O resultado ainda não tem todas as posições de que o pule precisa (ex.: o 6º prêmio): conferir depois. */
  { status: 'incomplete' } | { status: 'settled'; prizeCents: number; items: ItemPrize[] };

/** Confere um pule de Loterias inteiro. */
export function settleLotteryTicket(
  items: readonly LotterySettlementItem[],
  prizes: readonly string[],
): TicketSettlement {
  const needed = Math.max(...items.map((item) => Math.max(...lotteryItemPositions(item))));
  if (items.length === 0 || prizes.length < needed) return { status: 'incomplete' };
  const won = items.flatMap((item) => settleLotteryItem(item, prizes) ?? []);
  return { status: 'settled', prizeCents: won.reduce((sum, item) => sum + item.prizeCents, 0), items: won };
}

/** Palpite da Fazendinha como no comprovante: grupo e dezena com 2 dígitos, centena com 3. */
export const fazendinhaGuess = (mode: FazendinhaModeId, number: number) =>
  String(number).padStart(mode === 'centena' ? 3 : 2, '0');

/**
 * Confere um pule da Fazendinha: vale só o 1º prêmio (a cabeça), e cada número foi vendido uma vez, então no máximo um
 * palpite ganha, pelo prêmio gravado na compra. Resultado sem prêmios: pendente.
 */
export function settleFazendinhaBet(
  bet: { mode: FazendinhaModeId; numbers: readonly number[]; prizeCents: number },
  prizes: readonly string[],
): TicketSettlement {
  if (!FAZENDINHA_MODES.some((m) => m.id === bet.mode)) throw new SettlementRuleError(`modalidade: ${bet.mode}`);
  const head = prizes[0];
  if (!head) return { status: 'incomplete' };
  const n = drawnNumber(head);
  const value = bet.mode === 'grupo' ? n.group : Number(bet.mode === 'dezena' ? n.centena.slice(-2) : n.centena);
  if (!bet.numbers.includes(value)) return { status: 'settled', prizeCents: 0, items: [] };
  return {
    status: 'settled',
    prizeCents: bet.prizeCents,
    items: [{ position: 1, guesses: [fazendinhaGuess(bet.mode, value)], prizeCents: bet.prizeCents }],
  };
}
