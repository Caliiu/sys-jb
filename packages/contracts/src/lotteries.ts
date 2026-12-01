/**
 * Loterias (jogo do bicho, Tradicional): regras compartilhadas entre a tela e a API.
 * Uma aposta (item) = modalidade + colocação + palpites + valor. A compra vale para uma data e um ou mais
 * sorteios (cadastro da banca, draws.ts); cada sorteio gera um pule com todos os itens. Valores em centavos; horários em Brasília.
 *
 * A cotação vem da tabela da banca (quotes.ts): prêmio para cada R$ 1,00. Prêmio de um palpite =
 * valor do palpite × cotação ÷ R$ 1,00 ÷ divisor da colocação ÷ combinações (invertidas e mais números).
 */

import {
  CAIXA_GAME_INFO,
  CAIXA_PLACEMENT,
  CAIXA_PLACEMENT_LABEL,
  type CaixaGame,
  caixaModalityLabel,
  isCaixaGame,
  parseCaixaModality,
} from './caixa.js';
import type { DrawGame } from './draws.js';
import type { Cents, PublicWallet } from './index.js';
import { type PublicQuotes, TRADITIONAL_QUOTE_MODALITIES, type TraditionalQuoteModality } from './quotes.js';

/**
 * Jogos de loteria à venda. Mesmas modalidades e a mesma tabela de cotação; mudam as colocações (a 1/10 vai até o
 * 10º prêmio) e os sorteios (cada sorteio do cadastro diz em quais jogos vale). O pule grava o jogo.
 */
export const LOTTERY_GAMES = ['tradicional', 'tradicional_10'] as const;
export type LotteryGame = (typeof LOTTERY_GAMES)[number];

/** Jogo do cadastro de sorteios (draws.ts) que cada jogo de loteria usa. */
export const LOTTERY_GAME_DRAWS: Record<LotteryGame, DrawGame> = {
  tradicional: 'lotteries',
  tradicional_10: 'lotteries10',
};

/** Tipos de jogo da primeira tela. Os indisponíveis avisam "em breve". */
export const LOTTERY_GAME_TYPES = [
  { id: 'tradicional', label: 'Tradicional', description: 'Tradicionais 1/7', available: true },
  { id: 'tradicional_10', label: 'Tradicional 1/10', description: 'Oficiais 1/10', available: true },
  { id: 'uruguaia', label: 'Lot. Uruguaia', description: 'Uruguaia oficial', available: false },
  { id: 'quininha', label: 'Quininha', description: 'Concurso da Quina', available: true },
  { id: 'seninha', label: 'Seninha', description: 'Concurso da Mega-Sena', available: true },
  { id: 'super15', label: 'Super15', description: 'Concurso da Lotofácil', available: true },
] as const;

export const isLotteryGame = (id: string): id is LotteryGame => (LOTTERY_GAMES as readonly string[]).includes(id);

/** Tipo de jogo de um pule (nome e descrição da primeira tela). */
export const lotteryGameType = (game: LotteryTicketGame) => LOTTERY_GAME_TYPES.find((type) => type.id === game)!;

/**
 * Jogo gravado num pule de lottery_tickets: os da Tradicional (sorteios do cadastro) ou os da Caixa (concurso; ver
 * caixa.ts).
 */
export type LotteryTicketGame = LotteryGame | CaixaGame;

export const isLotteryTicketGame = (id: string): id is LotteryTicketGame => isLotteryGame(id) || isCaixaGame(id);

/** Nome do jogo no comprovante: "Tradicional 1/7" ou "Tradicional 1/10". */
export const LOTTERY_GAME_LABELS: Record<LotteryGame, string> = {
  tradicional: 'Tradicional 1/7',
  tradicional_10: 'Tradicional 1/10',
};

/** Nome do jogo de qualquer pule de Loterias no comprovante ("Tradicional 1/7", "Quininha"). */
export const lotteryTicketGameLabel = (game: LotteryTicketGame): string =>
  isCaixaGame(game) ? CAIXA_GAME_INFO[game].label : LOTTERY_GAME_LABELS[game];

/**
 * Como a modalidade lê o palpite:
 * - number: um número (milhar, centena, dezena, unidade, grupo 01–25);
 * - inverted: o número em qualquer ordem (o valor é dividido entre os arranjos distintos do palpite);
 * - milhar_centena: metade do valor na milhar, metade na centena;
 * - combo: vários grupos ou dezenas no mesmo palpite (duque, terno, quina…), colocação fixa.
 */
export type LotteryModalityKind = 'number' | 'inverted' | 'milhar_centena' | 'combo';

/** Parte da milhar do prêmio que as modalidades ESQ/MEIO conferem: esq = começo da milhar; meio = do 2º dígito. */
export type LotteryModalitySide = 'esq' | 'meio';

export interface LotteryModality {
  id: string;
  label: string;
  kind: LotteryModalityKind;
  /**
   * Item da tabela de cotação da banca (cada modalidade tem o seu; 0 = não vende). Na MILHAR E CENTENA o item só
   * liga/desliga: o prêmio é pelas cotações da milhar e da centena.
   */
  quote: TraditionalQuoteModality;
  /** Dígitos de cada número (grupo e dezena: 2; nas invertidas, os algarismos do palpite: 3 a 10). */
  digits: number;
  /** Quantos números formam um palpite (1, ou N nos combos). */
  parts: number;
  /** Números são grupos (01–25). */
  groups?: true;
  /** Combos: única colocação aceita. */
  fixedPlacement?: string;
  /**
   * ESQ/MEIO: o número conferido sai do começo da milhar do prêmio, não do fim (centena esquerda: 3 primeiros
   * dígitos; dezena e grupo esquerda: 1º e 2º; meio: 2º e 3º). Prêmio sem milhar (o 7º, só centena) nunca acerta.
   */
  side?: LotteryModalitySide;
  /** Combos de grupos/dezenas: quantos números do palpite precisam sair nas posições (duque 2… quina 8/5: 5). */
  hits?: number;
  /**
   * Mais números: o palpite vira as combinações de `pick` números (duque e terno com até 10 números) ou os arranjos
   * distintos de `pick` algarismos (invertidas: centena 3, milhar 4; algarismo repetido no palpite é permitido e
   * arranjo repetido conta uma vez). O valor é dividido igualmente entre elas e cada uma que acerta paga a sua parte ×
   * cotação.
   */
  pick?: number;
}

const QUOTE_IDS: ReadonlySet<string> = new Set(TRADITIONAL_QUOTE_MODALITIES.map((m) => m.id));

/** Item da tabela de cotação de uma modalidade (cada código da tabela oficial tem o seu). */
function quoteOf(id: string): TraditionalQuoteModality {
  if (!QUOTE_IDS.has(id)) throw new Error(`modalidade sem item na tabela de cotação: ${id}`);
  return id as TraditionalQuoteModality;
}

const n = (
  id: string,
  label: string,
  digits: number,
  kind: LotteryModalityKind = 'number',
  extra: Partial<LotteryModality> = {},
): LotteryModality => ({ id, label, kind, quote: quoteOf(id), digits, parts: 1, ...extra });

/** Invertida: `pick` algarismos do prêmio (centena 3, milhar 4), em qualquer ordem. */
const inverted = (id: string, label: string, pick: number, side?: LotteryModalitySide) =>
  n(id, label, pick, 'inverted', { pick, ...(side ? { side } : {}) });

/**
 * Combo de `parts` números de 2 dígitos, dos quais `hits` precisam sair na colocação fixa. Com `combined` (mais
 * números), o palpite é dividido nas combinações de `hits` números; sem, ganha uma vez quando sai o mínimo.
 */
const combo = (
  id: string,
  label: string,
  parts: number,
  groups: boolean,
  fixedPlacement: string,
  hits: number,
  combined = false,
): LotteryModality => ({
  id,
  label,
  kind: 'combo',
  quote: quoteOf(id),
  digits: 2,
  parts,
  fixedPlacement,
  hits,
  ...(combined ? { pick: hits } : {}),
  ...(groups ? { groups: true as const } : {}),
});

const SIDE_LABELS: Record<LotteryModalitySide, string> = { esq: 'ESQ', meio: 'MEIO' };

/** A mesma modalidade conferida na esquerda ou no meio da milhar ("DUQUE DEZ ESQ"), com a sua cotação. */
function sided(base: LotteryModality, side: LotteryModalitySide): LotteryModality {
  const id = `${base.id}_${side}`;
  return { ...base, id, label: `${base.label} ${SIDE_LABELS[side]}`, quote: quoteOf(id), side };
}

/** A base e as mesmas na esquerda e no meio. */
const withSides = (base: LotteryModality) => [base, sided(base, 'esq'), sided(base, 'meio')];

/**
 * Mais números de uma base, um código por tamanho, cada um com a sua cotação: "DUQUE DEZ 5D" = 5 dezenas;
 * "CENTENA INVERTIDA 6D" = 6 algarismos.
 */
const more = (base: LotteryModality, from: number, to: number): LotteryModality[] =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const size = from + i;
    const id = `${base.id}_${size}`;
    const resized = base.kind === 'inverted' ? { digits: size } : { parts: size };
    return { ...base, id, label: `${base.label} ${size}D`, quote: quoteOf(id), ...resized };
  });

/** Mais números: duque e terno até 10 números (a centena invertida vai até 8 algarismos, a milhar invertida até 10). */
const LOTTERY_MAX_COMBO_NUMBERS = 10;

/** Base com mais números, e o mesmo na esquerda e no meio (duque e terno de dezena e de grupo, até 10 números). */
const family = (base: LotteryModality) =>
  withSides(base).flatMap((m) => [m, ...more(m, base.parts + 1, LOTTERY_MAX_COMBO_NUMBERS)]);

const CENTENA_INVERTIDA = inverted('centena_invertida', 'CENTENA INVERTIDA', 3);
const CENTENA_INV_ESQ = inverted('centena_inv_esq', 'CENTENA INV ESQ', 3, 'esq');
const MILHAR_INVERTIDA = inverted('milhar_invertida', 'MILHAR INVERTIDO', 4);

/** Ordem da lista da tela de Modalidade: cada base seguida das derivadas (mais números, esquerda, meio). */
export const LOTTERY_MODALITIES: LotteryModality[] = [
  n('centena', 'CENTENA', 3),
  CENTENA_INVERTIDA,
  ...more(CENTENA_INVERTIDA, 4, 8),
  n('centena_esquerda', 'CENTENA ESQUERDA', 3, 'number', { side: 'esq' }),
  CENTENA_INV_ESQ,
  ...more(CENTENA_INV_ESQ, 4, 8),
  n('milhar', 'MILHAR', 4),
  n('milhar_centena', 'MILHAR E CENTENA', 4, 'milhar_centena'),
  MILHAR_INVERTIDA,
  ...more(MILHAR_INVERTIDA, 5, 10),
  n('unidade', 'UNIDADE', 1),
  n('dezena', 'DEZENA', 2),
  n('dezena_esq', 'DEZENA ESQ', 2, 'number', { side: 'esq' }),
  n('dezena_meio', 'DEZENA MEIO', 2, 'number', { side: 'meio' }),
  ...withSides(n('grupo', 'GRUPO', 2, 'number', { groups: true })),
  ...family(combo('duque_dez', 'DUQUE DEZ', 2, false, 'p1_5', 2, true)),
  ...family(combo('terno_dez', 'TERNO DEZ', 3, false, 'p1_5', 3, true)),
  ...withSides(combo('terno_dez_seco', 'TERNO DEZ SECO', 3, false, 'p1_3', 3)),
  ...family(combo('duque_gp', 'DUQUE GP', 2, true, 'p1_5', 2, true)),
  ...family(combo('terno_gp', 'TERNO GP', 3, true, 'p1_5', 3, true)),
  ...withSides(combo('quadra_gp', 'QUADRA GP', 4, true, 'p1_5', 4)),
  ...withSides(combo('quina_gp_8_5', 'QUINA GP 8/5', 8, true, 'p1_5', 5)),
  // Sena: 6 dos 10 grupos do 1º ao 6º prêmio. Passe: um grupo no 1º e o outro do 2º ao 5º ("Como jogar").
  ...withSides(combo('sena_gp_10_6', 'SENA GP 10/6', 10, true, 'p1_6', 6)),
  combo('palpitao', 'PALPITÃO', 20, false, 'p1_5', 3),
  combo('passe_vai', 'PASSE VAI', 2, true, 'p1_5', 2),
  combo('passe_vai_vem', 'PASSE VAI VEM', 2, true, 'p1_5', 2),
];

export interface LotteryPlacement {
  id: string;
  label: string;
  /** Prêmios que valem (1 = 1º prêmio). */
  positions: number[];
  /** Nos números: o valor vale para qualquer das posições, o prêmio é dividido por este número. */
  divisor: number;
  /** "1 e 1/5": metade do valor no 1º prêmio, metade no 1/5. */
  splitFirstAndFive?: true;
  badge?: { text: string; tone: 'green' | 'blue' };
}

const BADGES: Record<string, LotteryPlacement['badge']> = {
  p1: { text: 'Maior prêmio', tone: 'green' },
  p1_5: { text: '5x mais chances', tone: 'blue' },
  p1_10: { text: '10x mais chances', tone: 'blue' },
};

/**
 * Colocação pelo id: "p3" = só o 3º prêmio; "p2_5" = do 2º ao 5º (o prêmio é dividido pela quantidade de posições);
 * "p1_e_1_5" = metade do valor no 1º, metade no 1/5. Os ids nunca mudam: ficam gravados nos pules.
 */
function placementOf(id: string): LotteryPlacement {
  if (id === 'p1_e_1_5') {
    return { id, label: '1 e 1/5 PRÊMIO', positions: [1, 2, 3, 4, 5], divisor: 5, splitFirstAndFive: true };
  }
  const match = /^p(\d{1,2})(?:_(\d{1,2}))?$/.exec(id);
  if (!match) throw new Error(`colocação inválida: ${id}`);
  const from = Number(match[1]);
  const to = match[2] === undefined ? from : Number(match[2]);
  const positions = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const badge = BADGES[id];
  return {
    id,
    label: from === to ? `${from} PRÊMIO` : `${from}/${to} PRÊMIO`,
    positions,
    divisor: positions.length,
    ...(badge ? { badge } : {}),
  };
}

/** Faixas "de/até" do prêmio `from` até cada um de `tos`. */
const ranges = (from: number, tos: readonly number[]) => tos.map((to) => `p${from}_${to}`);

/** Colocações de cada jogo, na ordem da tela de Colocação. */
export const LOTTERY_GAME_PLACEMENTS: Record<LotteryGame, readonly string[]> = {
  tradicional: [
    'p1',
    'p1_5',
    'p1_e_1_5',
    'p2',
    'p3',
    'p4',
    'p5',
    'p6',
    ...ranges(1, [2, 3, 4, 6]),
    ...ranges(2, [3, 4, 5, 6]),
    ...ranges(3, [4, 5, 6]),
    ...ranges(4, [5, 6]),
    ...ranges(5, [6]),
  ],
  tradicional_10: [
    'p1',
    'p1_5',
    'p1_10',
    'p1_e_1_5',
    'p2',
    'p3',
    'p4',
    'p5',
    'p6',
    'p7',
    'p8',
    'p9',
    'p10',
    ...ranges(1, [2, 3, 4, 6, 7, 8, 9]),
    ...ranges(2, [3, 4, 5, 6, 7, 8, 9, 10]),
    ...ranges(3, [4, 5, 6, 7, 8, 9, 10]),
    ...ranges(4, [5, 6, 7, 8, 9, 10]),
    ...ranges(5, [6, 7, 8, 9, 10]),
    ...ranges(6, [7, 8, 10]),
    ...ranges(7, [8, 9, 10]),
    ...ranges(8, [9, 10]),
    ...ranges(9, [10]),
  ],
};

/**
 * Todas as colocações de algum jogo (a busca pelo id vale para pules de qualquer jogo), e a dos jogos da Caixa (o
 * concurso inteiro; só rótulo: a apuração deles não usa posições).
 */
export const LOTTERY_PLACEMENTS: LotteryPlacement[] = [
  ...[...new Set(LOTTERY_GAMES.flatMap((game) => LOTTERY_GAME_PLACEMENTS[game]))].map(placementOf),
  { id: CAIXA_PLACEMENT, label: CAIXA_PLACEMENT_LABEL, positions: [], divisor: 1 },
];

// No Tradicional 1/7, o backup oferece os cinco prêmios individuais primeiro para as centenas da esquerda.
const CENTENA_ESQUERDA_PLACEMENTS = [
  'p1', 'p2', 'p3', 'p4', 'p5', 'p1_5', 'p1_e_1_5',
  ...LOTTERY_GAME_PLACEMENTS.tradicional.slice(7),
];
const CENTENA_ESQUERDA_PLACEMENTS_10 = ['p1', 'p2', 'p3', 'p1_e_1_5', 'p4', 'p5'];

const SEVENTH_PRIZE_MODALITIES = new Set([
  'unidade', 'dezena', 'grupo', 'centena', 'centena_invertida', 'centena_invertida_4', 'centena_invertida_5',
  'centena_invertida_6', 'centena_invertida_7', 'centena_invertida_8',
]);
const SEVENTH_PRIZE_PLACEMENTS = [
  'p1', 'p1_5', 'p1_e_1_5', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7',
  ...ranges(1, [2, 3, 4, 6, 7]),
  ...ranges(2, [3, 4, 5, 6, 7]),
  ...ranges(3, [4, 5, 6, 7]),
  ...ranges(4, [5, 6, 7]),
  ...ranges(5, [6, 7]),
  'p6_7',
];

const SIDE_PLACEMENTS: Record<LotteryGame, readonly string[]> = {
  tradicional: [
    'p1', 'p1_2', 'p1_3', 'p1_4', 'p1_5', 'p2_3', 'p2_4', 'p2_5',
    'p3_4', 'p3_5', 'p4_5', 'p2', 'p3', 'p4', 'p5', 'p1_e_1_5',
  ],
  tradicional_10: [
    'p1', 'p1_5', 'p1_2', 'p1_e_1_5', 'p1_3', 'p1_4', 'p2_3', 'p2_4',
    'p2_5', 'p3_4', 'p3_5', 'p4_5', 'p2', 'p3', 'p4', 'p5',
  ],
};

function sidePlacements(modality: LotteryModality, game: LotteryGame): readonly string[] {
  const ids = SIDE_PLACEMENTS[game];
  if (modality.id !== 'dezena_meio') return ids;
  // No backup, Dezena Meio apresenta 1/3 antes de 1/2.
  return ids.map((id) => {
    if (id === 'p1_2') return 'p1_3';
    if (id === 'p1_3') return 'p1_2';
    return id;
  });
}

export const findLotteryModality = (id: string) => LOTTERY_MODALITIES.find((m) => m.id === id);
export const findLotteryPlacement = (id: string) => LOTTERY_PLACEMENTS.find((p) => p.id === id);

/**
 * Rótulo da modalidade gravada num item de qualquer pule de Loterias ("MILHAR", "QUININHA 15D"); undefined se
 * desconhecida.
 */
export function lotteryItemModalityLabel(modality: string): string | undefined {
  const caixa = parseCaixaModality(modality);
  return caixa ? caixaModalityLabel(caixa.game, caixa.size) : findLotteryModality(modality)?.label;
}

/**
 * Palpites de um item de qualquer pule de Loterias como no comprovante: nos jogos da Caixa, um volante só com as
 * dezenas separadas por hífen ("01-05-12"); nos combos, cada palpite com hífen; nos demais, como gravados.
 */
export function formatLotteryItemGuesses(modality: string, guesses: readonly string[]): string[] {
  if (parseCaixaModality(modality)) return [guesses.join('-')];
  const found = findLotteryModality(modality);
  return guesses.map((guess) => (found ? formatGuess(found, guess) : guess));
}

/**
 * Colocações aceitas no jogo, na ordem da tela. Os combos têm colocação fixa (a cotação já considera isso), que vale
 * nos dois jogos.
 */
export function placementsFor(modality: LotteryModality, game: LotteryGame = 'tradicional'): LotteryPlacement[] {
  const gamePlacements = LOTTERY_GAME_PLACEMENTS[game];
  if (modality.fixedPlacement) {
    return gamePlacements.includes(modality.fixedPlacement) ? [findLotteryPlacement(modality.fixedPlacement)!] : [];
  }
  const isCentenaEsquerda = modality.side === 'esq' && (modality.pick ?? modality.digits) === 3;
  if (isCentenaEsquerda) {
    const ids = game === 'tradicional' ? CENTENA_ESQUERDA_PLACEMENTS : CENTENA_ESQUERDA_PLACEMENTS_10;
    return ids.map((id) => findLotteryPlacement(id)!);
  }
  if (modality.kind === 'number' && modality.side && modality.digits === 2) {
    return sidePlacements(modality, game).map((id) => findLotteryPlacement(id)!);
  }
  if (game === 'tradicional_10' && modality.id === 'milhar_invertida_9') {
    return ['p1', 'p1_e_1_5'].map((id) => findLotteryPlacement(id)!);
  }
  const ids = game === 'tradicional' && SEVENTH_PRIZE_MODALITIES.has(modality.id)
    ? SEVENTH_PRIZE_PLACEMENTS
    : gamePlacements;
  return ids.map((id) => findLotteryPlacement(id)!);
}

/** Tamanho do palpite em dígitos (combos: todos os números juntos, ex.: "0512" = grupos 05 e 12). */
export const guessLength = (modality: LotteryModality) => modality.digits * modality.parts;

/** Números de um palpite (combos: pedaços de 2 dígitos). */
export const guessParts = (modality: LotteryModality, guess: string): string[] =>
  modality.parts === 1 ? [guess] : (guess.match(/\d{2}/g) ?? []);

/** Como mostrar o palpite: combos com hífen ("05-12"). */
export const formatGuess = (modality: LotteryModality, guess: string) => guessParts(modality, guess).join('-');

/** Palpite válido: dígitos no tamanho certo; grupos de 01 a 25; nos combos, números diferentes entre si. */
export function isValidLotteryGuess(modality: LotteryModality, guess: string): boolean {
  if (!new RegExp(`^\\d{${guessLength(modality)}}$`).test(guess)) return false;
  const parts = guessParts(modality, guess);
  if (modality.groups && parts.some((p) => Number(p) < 1 || Number(p) > 25)) return false;
  return new Set(parts).size === parts.length;
}

/** Palpite aleatório válido ("Surpresinha"). */
export function randomLotteryGuess(modality: LotteryModality, random: () => number = Math.random): string {
  for (;;) {
    const parts = Array.from({ length: modality.parts }, () =>
      modality.groups
        ? String(1 + Math.floor(random() * 25)).padStart(2, '0')
        : String(Math.floor(random() * 10 ** modality.digits)).padStart(modality.digits, '0'),
    );
    const guess = parts.join('');
    if (isValidLotteryGuess(modality, guess)) return guess;
  }
}

/** Permutações distintas dos dígitos (1234 → 24; 1123 → 12; 1111 → 1). */
export function distinctPermutations(guess: string): number {
  const factorial = (k: number): number => (k <= 1 ? 1 : k * factorial(k - 1));
  const counts = new Map<string, number>();
  for (const digit of guess) counts.set(digit, (counts.get(digit) ?? 0) + 1);
  let result = factorial(guess.length);
  for (const count of counts.values()) result /= factorial(count);
  return result;
}

/**
 * Arranjos distintos de `size` algarismos formados com os algarismos do palpite, cada um usado no máximo quantas vezes
 * aparece (1234 em 3 → 24; 1123 em 3 → 12; 1111 em 3 → 1). Com `size` = tamanho do palpite, são as permutações.
 */
export function distinctArrangements(guess: string, size: number): number {
  const counts = new Map<string, number>();
  for (const digit of guess) counts.set(digit, (counts.get(digit) ?? 0) + 1);
  const available = [...counts.values()];
  // Escolhe o algarismo de cada casa entre os que ainda sobram (no máximo 10 × 9 × 8 × 7 caminhos).
  const walk = (left: number): number => {
    if (left === 0) return 1;
    let total = 0;
    for (let i = 0; i < available.length; i += 1) {
      if (available[i]! === 0) continue;
      available[i]! -= 1;
      total += walk(left - 1);
      available[i]! += 1;
    }
    return total;
  };
  return size > guess.length ? 0 : walk(size);
}

/** Combinações simples: `n` números tomados `k` a `k` (C(5, 2) = 10). */
export function binomial(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 0; i < k; i += 1) result = (result * (n - i)) / (i + 1);
  return Math.round(result);
}

/**
 * Em quantas apostas o valor de um palpite é dividido: invertidas = arranjos distintos de `pick` algarismos do
 * palpite; mais números (duque/terno com N números) = combinações de `pick` números; nas demais, 1.
 */
export function lotteryCombinations(modality: LotteryModality, guess: string): number {
  if (modality.kind === 'inverted') return distinctArrangements(guess, modality.pick ?? guess.length);
  if (modality.kind === 'combo' && modality.pick) return binomial(modality.parts, modality.pick);
  return 1;
}

/** "Todos" = o valor é dividido entre os palpites; "Cada" = o valor vale para cada palpite. */
export const LOTTERY_SPLITS = ['total', 'each'] as const;
export type LotterySplit = (typeof LOTTERY_SPLITS)[number];

/** Limites de uma compra. */
export const LOTTERY_LIMITS = {
  maxItems: 20,
  maxGuessesPerItem: 100,
  maxDraws: 10,
  /** Valor digitado num item: até R$ 10.000,00. */
  maxAmountCents: 1_000_000,
  /** Dias à frente (além de hoje) que aceitam apostas. */
  maxDayOffset: 6,
} as const;

/** Total do item em UMA extração. */
export const lotteryItemTotalCents = (amountCents: number, split: LotterySplit, guesses: number) =>
  split === 'each' ? amountCents * guesses : amountCents;

/**
 * Cotação efetiva do item (centavos de prêmio por R$ 1,00): a do item da modalidade na tabela; em MILHAR E CENTENA,
 * se o item dela estiver ligado, a soma das cotações da milhar e da centena (cada metade do valor vai para uma). A
 * tela manda este número na compra e a API recusa (QUOTE_CHANGED) se a banca mudou a tabela nesse meio-tempo.
 * 0 = modalidade desligada.
 */
export function lotteryQuoteCents(modality: LotteryModality, quotes: Pick<PublicQuotes, 'traditional'>): number {
  const q = (id: string) => quotes.traditional.find((t) => t.modality === id)?.prizeCents ?? 0;
  if (modality.kind === 'milhar_centena') {
    if (q(modality.quote) <= 0) return 0;
    const milhar = q('milhar');
    const centena = q('centena');
    return milhar > 0 && centena > 0 ? milhar + centena : 0;
  }
  return q(modality.quote);
}

/** Fração do valor que vale num acerto (numerador/denominador inteiros). */
export interface PrizeShare {
  num: number;
  den: number;
}

/**
 * Fração da colocação que vale num acerto na posição `position` (1 = 1º prêmio): 1 ÷ divisor; no "1 e 1/5", 3/5 no 1º
 * prêmio (as duas metades) e 1/10 do 2º ao 5º. Posição fora da colocação: 0.
 */
export function placementShare(placement: LotteryPlacement, position: number): PrizeShare {
  if (!placement.positions.includes(position)) return { num: 0, den: 1 };
  if (placement.splitFirstAndFive) return position === 1 ? { num: 3, den: 5 } : { num: 1, den: 10 };
  return { num: 1, den: placement.divisor };
}

/**
 * Prêmio de UM acerto, em centavos arredondados para baixo, calculado em inteiros (sem erro de ponto flutuante): valor
 * do palpite × cotação ÷ R$ 1,00 × fração ÷ combinações (lotteryCombinations: arranjos nas invertidas, combinações nos
 * combos de mais números). O valor do palpite é o digitado ("Cada") ou o digitado dividido pelos palpites ("Todos"). É
 * a mesma conta do "Possível prêmio" do recibo e da apuração.
 */
export function lotteryHitPrizeCents(
  amountCents: number,
  split: LotterySplit,
  guessCount: number,
  quoteCents: number,
  share: PrizeShare,
  combinations = 1,
): Cents {
  if (guessCount <= 0 || quoteCents <= 0 || share.num <= 0 || combinations <= 0) return 0;
  const num = BigInt(amountCents) * BigInt(quoteCents) * BigInt(share.num);
  const den = BigInt(split === 'each' ? 1 : guessCount) * 100n * BigInt(share.den) * BigInt(combinations);
  return Number(num / den);
}

/**
 * Quantas combinações de um palpite de mais números podem ganhar juntas numa extração: com `positions` posições saem
 * no máximo `positions` números diferentes, e cada combinação de `pick` deles paga. Nos demais, 1.
 */
export function lotteryMaxWinningCombinations(modality: LotteryModality, positions: number): number {
  if (modality.kind !== 'combo' || !modality.pick) return 1;
  return binomial(Math.min(modality.parts, positions), modality.pick);
}

/**
 * Maior prêmio possível do item numa extração (o do palpite que mais paga, num acerto; nos combos de mais números, com
 * todas as combinações que podem sair juntas), arredondado para baixo no centavo. Com "Todos", cada palpite vale valor
 * ÷ quantidade de palpites.
 */
export function lotteryPossiblePrizeCents(
  modality: LotteryModality,
  placement: LotteryPlacement,
  guesses: string[],
  amountCents: number,
  split: LotterySplit,
  quoteCents: number,
): Cents {
  if (guesses.length === 0 || quoteCents <= 0) return 0;
  // Combos: a cotação já é da colocação fixa. Números: o maior acerto é na 1ª posição da colocação ("1 e 1/5": as
  // duas metades).
  const share = modality.kind === 'combo' ? { num: 1, den: 1 } : placementShare(placement, placement.positions[0]!);
  // MILHAR E CENTENA: metade do valor em cada; quem acerta a milhar acerta também a centena.
  const half = modality.kind === 'milhar_centena' ? 2 : 1;
  const winning = lotteryMaxWinningCombinations(modality, placement.positions.length);
  return Math.max(
    ...guesses.map(
      (guess) =>
        lotteryHitPrizeCents(
          amountCents,
          split,
          guesses.length,
          quoteCents,
          { num: share.num, den: share.den * half },
          lotteryCombinations(modality, guess),
        ) * winning,
    ),
  );
}

/**
 * Cotação da centena dentro da MILHAR E CENTENA (a cotação do item é a soma das duas): gravada no item, porque quem
 * acerta só a centena recebe pela cotação dela. null nas outras modalidades.
 */
export function lotteryCentenaQuoteCents(
  modality: LotteryModality,
  quotes: Pick<PublicQuotes, 'traditional'>,
): number | null {
  if (modality.kind !== 'milhar_centena') return null;
  return quotes.traditional.find((t) => t.modality === 'centena')?.prizeCents ?? 0;
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

export interface LotteryItemRequest {
  /** Posição da aposta principal, iniciada em 1, quando este item for Valendo. */
  parentPosition?: number;
  modality: string;
  placement: string;
  /** Palpites distintos, só dígitos (combos: números juntos, ex.: "0512"). */
  guesses: string[];
  /** Valor digitado (centavos): o total do item ("Todos") ou de cada palpite ("Cada"). */
  amountCents: Cents;
  split: LotterySplit;
  /** Cotação que o jogador viu (lotteryQuoteCents). Diferente da atual: QUOTE_CHANGED. */
  quoteCents: number;
}

/** Opções observadas no Valendo do Tradicional. A venda exige uma regra de palpite confirmada. */
const VALENDO_OPTIONS = new Map<string, readonly string[]>([
  ['unidade', ['unidade']],
  ['dezena', ['unidade', 'dezena', 'dezena_esq', 'dezena_meio', 'grupo']],
  ['dezena_esq', ['dezena', 'dezena_esq', 'dezena_meio']],
  ['dezena_meio', ['dezena_meio', 'dezena_esq', 'dezena']],
  ['centena', ['centena', 'centena_invertida', 'centena_esquerda', 'centena_inv_esq', 'unidade', 'dezena', 'grupo']],
  ['centena_invertida', ['unidade', 'grupo', 'dezena', 'centena', 'centena_invertida', 'centena_inv_esq']],
  ['centena_esquerda', ['centena', 'centena_esquerda', 'centena_invertida', 'centena_inv_esq']],
  ['centena_inv_esq', ['centena_inv_esq', 'centena_invertida']],
  ['grupo', ['grupo', 'grupo_esq', 'grupo_meio']],
  ['grupo_esq', ['grupo_esq', 'grupo', 'grupo_meio']],
  ['grupo_meio', ['grupo_meio', 'grupo', 'grupo_esq']],
  [
    'milhar',
    [
      'centena',
      'centena_invertida',
      'centena_invertida_4',
      'milhar',
      'milhar_centena',
      'milhar_invertida',
      'unidade',
      'dezena',
    ],
  ],
]);

export function valendoOptions(parentModality: string) {
  return (VALENDO_OPTIONS.get(parentModality) ?? []).map((modality) => ({
    modality,
    guessRule: modality === parentModality ? ('same' as const) : null,
  }));
}

export function valendoGuesses(parentModality: string, modality: string, guesses: readonly string[]) {
  const rule = valendoOptions(parentModality).find((option) => option.modality === modality)?.guessRule;
  return rule === 'same' ? [...guesses] : null;
}

export interface LotteryDrawSelection {
  /** YYYY-MM-DD (Brasília). */
  drawDate: string;
  /** Sorteios do cadastro (nome e hora, como em PublicDraw). */
  draws: Array<{ name: string; hour: number }>;
}

/** POST /v1/lotteries/tickets: uma pule por data e extração, todos com os mesmos itens. */
export type PlaceLotteryTicketsRequest = {
  /** Quatro dígitos para aceitar o brinde, null para dispensar. */
  giftGuess?: string | null;
  /** UUID por tentativa de compra: repetir a mesma chave não compra de novo. */
  idempotencyKey: string;
  /** Jogo (colocações e sorteios aceitos). Ausente = Tradicional 1/7. */
  game?: LotteryGame;
  items: LotteryItemRequest[];
} & (LotteryDrawSelection | { selections: LotteryDrawSelection[] });

/**
 * POST /v1/lotteries/tickets/repeat: compra de novo as apostas de uma pule do próprio jogador (mesmos palpites,
 * valores e divisão), na data e nas loterias escolhidas, com a cotação de agora. Responde como a compra.
 */
export interface RepeatLotteryTicketRequest {
  /** UUID por tentativa: repetir a mesma chave não compra de novo. */
  idempotencyKey: string;
  /** Número da pule a repetir (Loterias; tem de ser do jogador da sessão). */
  puleNumber: number;
  /** Jogo escolhido na primeira etapa: tem de ser o da pule. Ausente = Tradicional 1/7. */
  game?: LotteryGame;
  /** YYYY-MM-DD (Brasília). */
  drawDate: string;
  draws: Array<{ name: string; hour: number }>;
}

/** Maior número de pule aceito na busca (int4 do banco). */
export const MAX_PULE_NUMBER = 2_147_483_647;

export interface PublicLotteryItem {
  parentPosition?: number;
  modality: string;
  modalityLabel: string;
  placement: string;
  placementLabel: string;
  guesses: string[];
  amountCents: Cents;
  split: LotterySplit;
  /** Total do item neste pule. */
  totalCents: Cents;
  quoteCents: number;
  possiblePrizeCents: Cents;
  /**
   * Milhar Brinde: aposta grátis da banca (milhar sorteada pelo sistema). `amountCents` é o valor do brinde (base do
   * prêmio) e `totalCents` é 0: não entra no total do pule nem foi cobrada.
   */
  isGift: boolean;
}

/** Pule de uma extração. */
export interface PublicLotteryTicket {
  puleNumber: number;
  game: LotteryTicketGame;
  /** Concurso da Caixa (Quininha, Seninha, Super15); null na Tradicional. */
  contest: number | null;
  /** Data do sorteio; nos jogos da Caixa, a prevista na venda (vale o concurso, mesmo adiado). */
  drawDate: string;
  lottery: string;
  hour: number;
  items: PublicLotteryItem[];
  totalCents: Cents;
  /** Rótulo dos valores da tabela de cotação do comprador na compra (centena/1/milhar, ex.: 800/1/8000). */
  quoteTable: string;
  /** ISO 8601. */
  createdAt: string;
  /** Vendedor = o próprio jogador (displayId). */
  sellerId: number;
}

export interface PlaceLotteryTicketsResponse {
  tickets: PublicLotteryTicket[];
  /** Soma de todos os pules. */
  totalCents: Cents;
  wallet: PublicWallet;
}

// ---------------------------------------------------------------------------
// Milhar Brinde
// ---------------------------------------------------------------------------

/**
 * Milhar Brinde: com a regra ligada na banca e na unidade (users.gift_milhar_enabled), cada pule de Loterias cujo total
 * chega ao mínimo da banca ganha UMA aposta grátis de MILHAR: número de 4 dígitos sorteado pelo sistema, na extração do
 * pule, na colocação da banca, com o valor do brinde como base do prêmio (cotação própria "MILHAR BRINDE" da tabela do
 * comprador, gravada no item como as demais: mudar a tabela não muda pule já vendido). Não é cobrada, não gera
 * comissão, não conta no limite diário nem nas vendas; é apurada como uma milhar comum (pela cotação gravada) e
 * cancelada junto com o pule. Fazendinha não tem brinde.
 */
export interface GiftMilharSettings {
  /** Interruptor da banca (desligado: ninguém ganha, nem a unidade com o brinde ligado). */
  enabled: boolean;
  /** Total mínimo do pule (centavos) para ganhar o brinde. */
  minPuleCents: Cents;
  /** Valor do brinde (centavos): o prêmio é este valor × a cotação do Milhar Brinde (GIFT_MILHAR_QUOTE). */
  stakeCents: Cents;
  /** Colocação do brinde (id; padrão p1 = 1º prêmio). Só as que valem nos dois jogos. */
  placement: string;
}

/** Padrões (banca sem configuração gravada): desligado, R$ 10,00 de mínimo, R$ 0,10 de brinde, 1º prêmio. */
export const GIFT_MILHAR_DEFAULTS: GiftMilharSettings = {
  enabled: false,
  minPuleCents: 1000,
  stakeCents: 10,
  placement: 'p1',
};

/** Limites da configuração (o banco confere os mesmos). */
export const GIFT_MILHAR_LIMITS = {
  /** Mínimo do pule: de R$ 0,01 a R$ 100.000,00. */
  maxMinPuleCents: 10_000_000,
  /** Valor do brinde: de R$ 0,01 a R$ 100,00. */
  maxStakeCents: 10_000,
} as const;

/** Colocações aceitas no brinde: as da Tradicional 1/7, que também valem na 1/10 (o brinde sai nos dois jogos). */
export const GIFT_MILHAR_PLACEMENTS: readonly string[] = LOTTERY_GAME_PLACEMENTS.tradicional;

/** Modalidade do brinde (sempre a milhar comum: acerto e colocação como uma milhar). */
export const GIFT_MILHAR_MODALITY = 'milhar';

/** Item da tabela de cotação que paga o brinde (não a cotação da milhar). */
export const GIFT_MILHAR_QUOTE = 'milhar_brinde' satisfies TraditionalQuoteModality;

/** Cotação do brinde na tabela (centavos de prêmio por R$ 1,00 do valor do brinde); 0 = brinde desligado na tabela. */
export const giftMilharQuoteCents = (quotes: Pick<PublicQuotes, 'traditional'>): number =>
  quotes.traditional.find((q) => q.modality === GIFT_MILHAR_QUOTE)?.prizeCents ?? 0;

/** Rótulo no comprovante: "MILHAR BRINDE". */
export const GIFT_MILHAR_LABEL = 'MILHAR BRINDE';

/** GET/PUT /v1/admin/quote-tables/gift-milhar */
export type AdminGiftMilharSettings = GiftMilharSettings;
