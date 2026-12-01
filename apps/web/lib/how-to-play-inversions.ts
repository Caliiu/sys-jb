/** Tabela da tela "Como jogar": título, cabeçalho e linhas (texto já formatado). */
export interface HowToPlayTable {
  title: string;
  columns: readonly string[];
  rows: ReadonlyArray<readonly string[]>;
}

/** Combinadas (duque, terno, quadra, quina): palpites → combinações de `size` números. */
export interface CombinationTable {
  title: string;
  /** Números que formam cada combinação (duque = 2, terno = 3…). */
  size: number;
  rows: ReadonlyArray<readonly [guesses: number, combinations: number]>;
}

/** Invertidas: exemplo de palpite (a quantidade de algarismos é o tamanho dele) → inversões de `digits` algarismos. */
export interface InversionTable {
  title: string;
  /** Algarismos de cada inversão (centena = 3, milhar = 4). */
  digits: number;
  rows: ReadonlyArray<readonly [example: string, inversions: number]>;
}

/**
 * Tabela de Inversão da operação. Duas linhas do texto original foram corrigidas pela conta (um teste recalcula todas):
 * Centena (5) 11112 = 4 (e não 5); Milhar (10) de 128 inversões é 1111222234 (1111222333 dá 79). A centena invertida
 * vai até 8 algarismos e a milhar até 10 (limites da tabela de pagamentos): as linhas de centena com 9 e 10 algarismos
 * do texto original saíram.
 */
export const COMBINATION_TABLES: readonly CombinationTable[] = [
  {
    title: 'Duque de Grupo/Dezena',
    size: 2,
    rows: [
      [2, 1],
      [3, 3],
      [4, 6],
      [5, 10],
      [6, 15],
      [7, 21],
      [8, 28],
      [9, 36],
      [10, 45],
    ],
  },
  {
    title: 'Terno de Grupo/Dezena',
    size: 3,
    rows: [
      [3, 1],
      [4, 4],
      [5, 10],
      [6, 20],
      [7, 35],
      [8, 56],
      [9, 84],
      [10, 120],
    ],
  },
  {
    title: 'Quadra de Grupo',
    size: 4,
    rows: [
      [4, 1],
      [5, 5],
      [6, 15],
      [7, 35],
      [8, 70],
      [9, 126],
      [10, 210],
    ],
  },
  {
    title: 'Quina de Grupo',
    size: 5,
    rows: [
      [5, 1],
      [6, 6],
      [7, 21],
      [8, 56],
      [9, 126],
      [10, 252],
    ],
  },
];

export const INVERSION_TABLES: readonly InversionTable[] = [
  {
    title: 'Centena Invertida',
    digits: 3,
    rows: [
      ['123', 6],
      ['112', 3],
      ['1234', 24],
      ['1123', 12],
      ['1122', 6],
      ['1112', 4],
      ['12345', 60],
      ['11234', 33],
      ['11223', 18],
      ['11123', 13],
      ['11122', 7],
      ['11112', 4],
      ['123456', 120],
      ['112345', 72],
      ['112234', 42],
      ['112233', 24],
      ['111234', 34],
      ['111223', 19],
      ['111222', 8],
      ['1234567', 210],
      ['1123456', 135],
      ['1122345', 84],
      ['1122334', 51],
      ['1112345', 73],
      ['1112234', 43],
      ['1112233', 25],
      ['1112223', 20],
      ['12345678', 336],
      ['11234567', 228],
      ['11223456', 150],
      ['11223345', 96],
      ['11223344', 60],
      ['11123456', 136],
      ['11122345', 85],
      ['11122334', 52],
      ['11122234', 44],
      ['11122233', 26],
    ],
  },
  {
    title: 'Milhar Invertida',
    digits: 4,
    rows: [
      ['1234', 24],
      ['1123', 12],
      ['1122', 6],
      ['1112', 4],
      ['12345', 120],
      ['11234', 60],
      ['11223', 30],
      ['11123', 20],
      ['11122', 10],
      ['11112', 5],
      ['123456', 360],
      ['112345', 192],
      ['112234', 102],
      ['112233', 54],
      ['111234', 72],
      ['111223', 38],
      ['111222', 14],
      ['111123', 21],
      ['111122', 11],
      ['1234567', 840],
      ['1123456', 480],
      ['1122345', 270],
      ['1122334', 150],
      ['1112345', 208],
      ['1112234', 114],
      ['1112233', 62],
      ['1112223', 46],
      ['1111234', 73],
      ['1111223', 39],
      ['1111222', 15],
      ['12345678', 1680],
      ['11234567', 1020],
      ['11223456', 606],
      ['11223345', 354],
      ['11223344', 204],
      ['11123456', 500],
      ['11122345', 286],
      ['11122334', 162],
      ['11122234', 126],
      ['11122233', 70],
      ['11112345', 209],
      ['11112234', 115],
      ['11112233', 63],
      ['11112223', 47],
      ['11112222', 16],
      ['123456789', 3024],
      ['112345678', 1932],
      ['112234567', 1206],
      ['112233456', 738],
      ['112233445', 444],
      ['111234567', 1044],
      ['111223456', 626],
      ['111223345', 370],
      ['111223344', 216],
      ['111222345', 302],
      ['111222334', 174],
      ['111222333', 78],
      ['111123456', 501],
      ['111122345', 287],
      ['111122334', 163],
      ['111122234', 127],
      ['111122233', 71],
      ['111122223', 48],
      ['1234567890', 5040],
      ['1123456789', 3360],
      ['1122345678', 2190],
      ['1122334567', 1398],
      ['1122334456', 876],
      ['1122334455', 540],
      ['1112345678', 1960],
      ['1112234567', 1230],
      ['1112233456', 758],
      ['1112233445', 460],
      ['1112223456', 646],
      ['1112223345', 386],
      ['1112223344', 228],
      ['1112223334', 186],
      ['1111234567', 1045],
      ['1111223456', 627],
      ['1111223345', 371],
      ['1111223344', 217],
      ['1111222345', 303],
      ['1111222334', 175],
      ['1111222234', 128],
      ['1111222233', 72],
    ],
  },
];

/** As duas tabelas no formato da tela (combinadas primeiro, como no texto da operação). */
export const INVERSION_TOPIC_TABLES: readonly HowToPlayTable[] = [
  ...COMBINATION_TABLES.map((table) => ({
    title: table.title,
    columns: ['Palpites', 'Combinações'],
    rows: table.rows.map(([guesses, combinations]) => [String(guesses), String(combinations)]),
  })),
  ...INVERSION_TABLES.map((table) => ({
    title: table.title,
    columns: ['Algarismos', 'Exemplo', 'Inversões'],
    rows: table.rows.map(([example, inversions]) => [String(example.length), example, String(inversions)]),
  })),
];
