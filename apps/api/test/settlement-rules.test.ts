import {
  LOTTERY_MODALITIES,
  type LotterySettlementItem,
  SettlementRuleError,
  defaultQuotes,
  findLotteryModality,
  lotteryCentenaQuoteCents,
  lotteryItemPositions,
  lotteryPossiblePrizeCents,
  lotteryQuoteCents,
  placementsFor,
  resultFullPrizes,
  settleFazendinhaBet,
  settleLotteryItem,
  settleLotteryTicket,
} from '@sysjb/contracts';
import { describe, expect, it } from 'vitest';

/** Tabela padrão com a MILHAR E CENTENA ligada (vem desligada; ligada, paga pelas cotações da milhar e da centena). */
const QUOTES = (() => {
  const quotes = defaultQuotes();
  return {
    ...quotes,
    traditional: quotes.traditional.map((q) => (q.modality === 'milhar_centena' ? { ...q, prizeCents: 100 } : q)),
  };
})();
const quoteOf = (modality: string) => lotteryQuoteCents(findLotteryModality(modality)!, QUOTES);

/** Item com a cotação padrão (R$ 1,00 no 1º prêmio, "Todos"), sobrescrevendo o que o caso pedir. */
function item(over: Partial<LotterySettlementItem> & Pick<LotterySettlementItem, 'modality'>): LotterySettlementItem {
  const modality = findLotteryModality(over.modality)!;
  return {
    position: 1,
    placement: modality.fixedPlacement ?? 'p1',
    guesses: ['0000'],
    amountCents: 100,
    split: 'total',
    quoteCents: quoteOf(over.modality),
    centenaQuoteCents: lotteryCentenaQuoteCents(modality, QUOTES),
    ...over,
  };
}

/** 7 prêmios (o 7º só com a centena, como o da multiplicação). */
const SEVEN = ['1234', '5678', '9012', '3456', '7890', '2345', '678'];
const prizeOf = (i: LotterySettlementItem, prizes: readonly string[] = SEVEN) =>
  settleLotteryItem(i, prizes)?.prizeCents ?? 0;

describe('modalidades de um número', () => {
  it('milhar, centena, dezena e unidade pelos dígitos da direita; cotação × valor', () => {
    expect(prizeOf(item({ modality: 'milhar', guesses: ['1234'] }))).toBe(800_000);
    expect(prizeOf(item({ modality: 'centena', guesses: ['234'] }))).toBe(80_000);
    expect(prizeOf(item({ modality: 'dezena', guesses: ['34'] }))).toBe(8_000);
    expect(prizeOf(item({ modality: 'unidade', guesses: ['4'] }))).toBe(800);
    expect(prizeOf(item({ modality: 'milhar', guesses: ['1235'] }))).toBe(0);
    expect(settleLotteryItem(item({ modality: 'milhar', guesses: ['1235'] }), SEVEN)).toBeNull();
  });

  it('zero à esquerda faz parte da milhar: 0873 sorteado paga o palpite 0873, não o 873 da centena por engano', () => {
    const prizes = ['0873', '3718', '8192', '0186', '1020', '3989', '245'];
    expect(prizeOf(item({ modality: 'milhar', guesses: ['0873'] }), prizes)).toBe(800_000);
    expect(prizeOf(item({ modality: 'milhar', guesses: ['8730'] }), prizes)).toBe(0);
    expect(prizeOf(item({ modality: 'centena', guesses: ['873'] }), prizes)).toBe(80_000);
    expect(prizeOf(item({ modality: 'centena_esquerda', guesses: ['087'] }), prizes)).toBe(80_000);
    expect(prizeOf(item({ modality: 'dezena_esq', guesses: ['08'] }), prizes)).toBe(8_000);
    expect(prizeOf(item({ modality: 'milhar', placement: 'p4', guesses: ['0186'] }), prizes)).toBe(800_000);
  });

  it('esquerda e meio pelos dígitos da milhar', () => {
    expect(prizeOf(item({ modality: 'centena_esquerda', guesses: ['123'] }))).toBe(80_000);
    expect(prizeOf(item({ modality: 'centena_esquerda', guesses: ['234'] }))).toBe(0);
    expect(prizeOf(item({ modality: 'dezena_esq', guesses: ['12'] }))).toBe(8_000);
    expect(prizeOf(item({ modality: 'dezena_meio', guesses: ['23'] }))).toBe(8_000);
    expect(prizeOf(item({ modality: 'dezena_meio', guesses: ['34'] }))).toBe(0);
  });

  it('grupo pela dezena da direita (00 = 25)', () => {
    // 1234 -> dezena 34 -> grupo 9.
    expect(prizeOf(item({ modality: 'grupo', guesses: ['09'] }))).toBe(2_000);
    expect(prizeOf(item({ modality: 'grupo', guesses: ['25'] }), ['5600', '1', '1', '1', '1'])).toBe(2_000);
    expect(prizeOf(item({ modality: 'grupo', guesses: ['01'] }), ['5601', '1', '1', '1', '1'])).toBe(2_000);
  });

  it('Federal (5 dígitos): a milhar são os 4 últimos', () => {
    const federal = ['01234', '56789', '90123', '34567', '78901'];
    expect(prizeOf(item({ modality: 'milhar', guesses: ['1234'] }), federal)).toBe(800_000);
    expect(prizeOf(item({ modality: 'centena_esquerda', guesses: ['123'] }), federal)).toBe(80_000);
    expect(prizeOf(item({ modality: 'dezena_esq', guesses: ['01'] }), federal)).toBe(0);
  });

  it('invertidas: qualquer ordem, valor dividido pelas permutações distintas', () => {
    // 6 permutações: 80.000 ÷ 6 = 13.333,33 -> 13.333.
    expect(prizeOf(item({ modality: 'centena_invertida', guesses: ['432'] }))).toBe(13_333);
    expect(prizeOf(item({ modality: 'milhar_invertida', guesses: ['4321'] }))).toBe(33_333);
    // Centena invertida da esquerda: 123 em qualquer ordem.
    expect(prizeOf(item({ modality: 'centena_inv_esq', guesses: ['321'] }))).toBe(13_333);
    expect(prizeOf(item({ modality: 'centena_invertida', guesses: ['431'] }))).toBe(0);
    // Dígito repetido: 3 permutações.
    expect(prizeOf(item({ modality: 'centena_invertida', guesses: ['121'] }), ['5112', '1', '1', '1', '1'])).toBe(
      26_666,
    );
  });

  it('MILHAR E CENTENA: metade em cada; acertou a milhar ganha as duas, só a centena ganha a metade dela', () => {
    expect(prizeOf(item({ modality: 'milhar_centena', guesses: ['1234'] }))).toBe(440_000);
    expect(prizeOf(item({ modality: 'milhar_centena', guesses: ['9234'] }))).toBe(40_000);
    expect(prizeOf(item({ modality: 'milhar_centena', guesses: ['9235'] }))).toBe(0);
    expect(() => settleLotteryItem(item({ modality: 'milhar_centena', centenaQuoteCents: null }), SEVEN)).toThrow(
      SettlementRuleError,
    );
  });
});

describe('colocações', () => {
  it('faixa: prêmio dividido pelas posições; cada posição que o palpite acerta paga', () => {
    const prizes = ['1209', '5678', '3309', '4444', '7809'];
    // Grupo 03 (dezena 09) no 1º, 3º e 5º: 3 acertos de 2.000 ÷ 5.
    expect(prizeOf(item({ modality: 'grupo', placement: 'p1_5', guesses: ['03'] }), prizes)).toBe(1_200);
    expect(prizeOf(item({ modality: 'grupo', placement: 'p2_4', guesses: ['03'] }), prizes)).toBe(666);
    expect(prizeOf(item({ modality: 'grupo', placement: 'p2', guesses: ['03'] }), prizes)).toBe(0);
  });

  it('"1 e 1/5": 3/5 no 1º prêmio (as duas metades) e 1/10 do 2º ao 5º', () => {
    const prizes = ['1209', '5678', '3309', '4444', '7809'];
    // 2.000 × (3/5 + 1/10 + 1/10).
    expect(prizeOf(item({ modality: 'grupo', placement: 'p1_e_1_5', guesses: ['03'] }), prizes)).toBe(
      1_200 + 200 + 200,
    );
    expect(prizeOf(item({ modality: 'grupo', placement: 'p1_e_1_5', guesses: ['20'] }), prizes)).toBe(200);
  });

  it('"Todos" divide o valor entre os palpites; "Cada" vale por palpite', () => {
    // 34 no 1º prêmio e 78 no 2º, na colocação 1/2 (cada acerto vale metade).
    const total = item({ modality: 'dezena', placement: 'p1_2', guesses: ['34', '78', '99'], amountCents: 1_000 });
    const won = settleLotteryItem(total, SEVEN)!;
    expect(won.guesses).toEqual(['34', '78']);
    // 1.000 ÷ 3 × 80 ÷ 2 = 13.333,33 por acerto.
    expect(won.prizeCents).toBe(13_333 * 2);
    expect(prizeOf({ ...total, split: 'each' })).toBe(40_000 * 2);
  });

  it('7º prêmio só com a centena: milhar não acerta, centena acerta', () => {
    expect(prizeOf(item({ modality: 'milhar', placement: 'p7', guesses: ['0678'] }))).toBe(0);
    expect(prizeOf(item({ modality: 'centena', placement: 'p7', guesses: ['678'] }))).toBe(80_000);
  });

  it('pule que precisa de uma posição que o resultado ainda não tem fica pendente', () => {
    const sixth = [item({ modality: 'milhar', placement: 'p6', guesses: ['2345'] })];
    expect(settleLotteryTicket(sixth, SEVEN.slice(0, 5))).toEqual({ status: 'incomplete' });
    expect(settleLotteryTicket(sixth, SEVEN)).toMatchObject({ status: 'settled', prizeCents: 800_000 });
    // O 6º vem da soma enviada pelo provedor.
    const full = resultFullPrizes({
      lottery: 'rj',
      extraction: 9,
      prizes: SEVEN.slice(0, 5),
      sum: '12345',
      multiplication: '987654321',
    });
    expect(full).toEqual([...SEVEN.slice(0, 5), '2345', '321']);
  });
});

describe('combos (uma vez por palpite, pela cotação da modalidade)', () => {
  const groupsOf = (...groups: number[]) => groups.map((g) => String(g * 4).padStart(4, '0'));

  it('duque e terno de grupo: todos os grupos do palpite do 1º ao 5º', () => {
    const prizes = groupsOf(5, 12, 7, 12, 20);
    expect(prizeOf(item({ modality: 'duque_gp', guesses: ['0512'] }), prizes)).toBe(18_000);
    expect(prizeOf(item({ modality: 'duque_gp', guesses: ['0513'] }), prizes)).toBe(0);
    expect(prizeOf(item({ modality: 'terno_gp', guesses: ['050720'] }), prizes)).toBe(180_000);
    expect(prizeOf(item({ modality: 'quadra_gp', guesses: ['05071220'] }), prizes)).toBe(100_000);
    // Fora do 1/5 não vale (o 6º prêmio não entra).
    expect(prizeOf(item({ modality: 'duque_gp', guesses: ['0525'] }), [...prizes, groupsOf(25)[0]!])).toBe(0);
  });

  it('quina 8/5: 5 grupos diferentes do palpite; grupo repetido no resultado conta uma vez', () => {
    const guess = ['0102030405060708'];
    expect(prizeOf(item({ modality: 'quina_gp_8_5', guesses: guess }), groupsOf(1, 3, 5, 7, 8))).toBe(60_000);
    expect(prizeOf(item({ modality: 'quina_gp_8_5', guesses: guess }), groupsOf(1, 3, 5, 7, 7))).toBe(0);
    expect(prizeOf(item({ modality: 'quina_gp_8_5', guesses: guess }), groupsOf(1, 3, 5, 7, 9))).toBe(0);
  });

  it('sena 10/6: 6 dos 10 grupos do 1º ao 6º (precisa do 6º prêmio)', () => {
    const sena = item({ modality: 'sena_gp_10_6', guesses: ['01020304050607080910'] });
    expect(lotteryItemPositions(sena)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(prizeOf(sena, groupsOf(1, 2, 3, 4, 5, 6))).toBe(60_000);
    expect(prizeOf(sena, groupsOf(1, 2, 3, 4, 5, 11))).toBe(0);
    expect(settleLotteryTicket([sena], groupsOf(1, 2, 3, 4, 5))).toEqual({ status: 'incomplete' });
    // Pule antiga gravada com 1/5 segue a regra atual.
    expect(prizeOf({ ...sena, placement: 'p1_5' }, groupsOf(1, 2, 3, 4, 5, 6))).toBe(60_000);
  });

  it('dezenas: duque e terno do 1º ao 5º; terno seco do 1º ao 3º, em qualquer ordem', () => {
    expect(prizeOf(item({ modality: 'duque_dez', guesses: ['3478'] }))).toBe(30_000);
    expect(prizeOf(item({ modality: 'terno_dez', guesses: ['341290'] }))).toBe(500_000);
    expect(prizeOf(item({ modality: 'terno_dez_seco', guesses: ['127834'] }))).toBe(1_000_000);
    // 56 só no 4º prêmio: fora do 1/3.
    expect(prizeOf(item({ modality: 'terno_dez_seco', guesses: ['123456'] }))).toBe(0);
  });

  it('passe vai: o 1º grupo no 1º prêmio e o outro do 2º ao 5º; vai e vem: em qualquer ordem', () => {
    const prizes = groupsOf(5, 1, 2, 12, 3);
    expect(prizeOf(item({ modality: 'passe_vai', guesses: ['0512'] }), prizes)).toBe(9_000);
    expect(prizeOf(item({ modality: 'passe_vai', guesses: ['1205'] }), prizes)).toBe(0);
    expect(prizeOf(item({ modality: 'passe_vai_vem', guesses: ['1205'] }), prizes)).toBe(4_500);
    expect(prizeOf(item({ modality: 'passe_vai', guesses: ['0525'] }), [...prizes, groupsOf(25)[0]!])).toBe(0);
  });

  it('vários palpites: cada palpite premiado paga uma vez', () => {
    const prizes = groupsOf(5, 12, 7, 12, 20);
    const won = settleLotteryItem(item({ modality: 'duque_gp', guesses: ['0512', '0720', '0102'] }), prizes)!;
    expect(won.guesses).toEqual(['0512', '0720']);
    expect(won.prizeCents).toBe(6_000 * 2);
  });
});

describe('mais números: invertidas com mais algarismos (arranjos distintos de 3 ou 4)', () => {
  it('centena invertida 4D a 8D: valor ÷ arranjos de 3 algarismos do palpite', () => {
    // 1234 em 3 = 24 arranjos; o 234 do 1º prêmio é um deles: 80.000 ÷ 24 = 3.333,33 -> 3.333.
    expect(prizeOf(item({ modality: 'centena_invertida_4', guesses: ['1234'] }))).toBe(3_333);
    // 12345678 em 3 = 336 arranjos.
    expect(prizeOf(item({ modality: 'centena_invertida_8', guesses: ['87654321'] }))).toBe(238);
    // Sem o 4 no palpite, o 234 não sai dele.
    expect(prizeOf(item({ modality: 'centena_invertida_5', guesses: ['12399'] }))).toBe(0);
  });

  it('algarismo repetido é permitido e arranjo repetido conta uma vez', () => {
    // 2234 em 3 = 12 arranjos distintos (como 1123 na Tabela de Inversão).
    expect(prizeOf(item({ modality: 'centena_invertida_4', guesses: ['2234'] }))).toBe(6_666);
    // 1111: um único arranjo (111), paga a cotação cheia.
    expect(prizeOf(item({ modality: 'centena_invertida_4', guesses: ['1111'] }), ['5111', '1', '1', '1', '1'])).toBe(
      80_000,
    );
    // 2234 não tem dois 3: 233 não sai dele.
    expect(prizeOf(item({ modality: 'centena_invertida_4', guesses: ['2234'] }), ['5233', '1', '1', '1', '1'])).toBe(0);
  });

  it('centena invertida esquerda 4D a 8D: os 3 primeiros dígitos da milhar em qualquer ordem', () => {
    // 00123 em 3 = 33 arranjos (como 11234); o 123 da esquerda do 1234 é um deles.
    expect(prizeOf(item({ modality: 'centena_inv_esq_5', guesses: ['32100'] }))).toBe(2_424);
    expect(prizeOf(item({ modality: 'centena_inv_esq_5', guesses: ['23499'] }))).toBe(0);
  });

  it('milhar invertida 5D a 10D: valor ÷ arranjos de 4 algarismos', () => {
    // 12345 em 4 = 120 arranjos: 800.000 ÷ 120 = 6.666.
    expect(prizeOf(item({ modality: 'milhar_invertida_5', guesses: ['54321'] }))).toBe(6_666);
    // 10 algarismos diferentes = 5.040 arranjos.
    expect(prizeOf(item({ modality: 'milhar_invertida_10', guesses: ['0123456789'] }))).toBe(158);
  });

  it('cada posição da colocação em que um arranjo sai paga a sua parte; o 7º (só centena) não tem milhar', () => {
    const prizes = ['1234', '5432', '9341', '0000', '0000', '0000', '678'];
    // 234, 432 e 341 saem do palpite 1234: 3 acertos de 80.000 ÷ 5 posições ÷ 24 arranjos (666 cada).
    expect(prizeOf(item({ modality: 'centena_invertida_4', placement: 'p1_5', guesses: ['1234'] }), prizes)).toBe(
      1_998,
    );
    expect(prizeOf(item({ modality: 'milhar_invertida_5', placement: 'p7', guesses: ['67890'] }), prizes)).toBe(0);
    expect(prizeOf(item({ modality: 'centena_inv_esq_4', placement: 'p7', guesses: ['6789'] }), prizes)).toBe(0);
    // A centena invertida comum confere o 7º (a centena dele): 67890 em 3 = 60 arranjos.
    expect(prizeOf(item({ modality: 'centena_invertida_5', placement: 'p7', guesses: ['67890'] }), prizes)).toBe(1_333);
  });
});

describe('mais números: duque e terno com N números (valor ÷ combinações; cada combinação premiada paga)', () => {
  const groupsOf = (...groups: number[]) => groups.map((g) => String(g * 4).padStart(4, '0'));

  it('duque de dezena 3D a 10D: C(N, 2) combinações', () => {
    // Dezenas do 1º ao 5º: 34, 78, 12, 56, 90.
    // 34-78-99: 3 duques; só 34-78 sai: 300 × R$ 1,00 ÷ 3.
    expect(prizeOf(item({ modality: 'duque_dez_3', guesses: ['347899'] }))).toBe(10_000);
    // 34-78-11-12-13: 10 duques; saem 34, 78 e 12 = 3 duques premiados (3.000 cada).
    expect(prizeOf(item({ modality: 'duque_dez_5', guesses: ['3478111213'] }))).toBe(9_000);
    // As 5 dezenas do resultado: todos os 10 duques premiados = a cotação cheia.
    expect(prizeOf(item({ modality: 'duque_dez_5', guesses: ['1234567890'] }))).toBe(30_000);
    expect(prizeOf(item({ modality: 'duque_dez_10', guesses: ['01020304050607080911'] }))).toBe(0);
  });

  it('terno de dezena 4D a 10D: C(N, 3) combinações, prêmio de cada uma arredondado para baixo', () => {
    // 34-78-12-99: 4 ternos; só 34-78-12 sai.
    expect(prizeOf(item({ modality: 'terno_dez_4', guesses: ['34781299'] }))).toBe(125_000);
    // 7 dezenas = 35 ternos: 500.000 ÷ 35 = 14.285,71 -> 14.285 por terno premiado.
    expect(prizeOf(item({ modality: 'terno_dez_7', guesses: ['34781299979695'] }))).toBe(14_285);
    // 4 das 7 saem: C(4, 3) = 4 ternos premiados.
    expect(prizeOf(item({ modality: 'terno_dez_7', guesses: ['34781256979695'] }))).toBe(14_285 * 4);
  });

  it('duque e terno de grupo 3D a 10D: grupos do 1º ao 5º, repetido no resultado conta uma vez', () => {
    // 10 grupos = 120 ternos; saem 5 deles (1 a 5) = 10 ternos premiados de 1.500.
    expect(prizeOf(item({ modality: 'terno_gp_10', guesses: ['01020304050607080910'] }), groupsOf(1, 2, 3, 4, 5))).toBe(
      15_000,
    );
    // Grupo 2 repetido no resultado: saem 1, 2 e 3 = 3 duques de 18.000 ÷ 6 (4 grupos).
    expect(prizeOf(item({ modality: 'duque_gp_4', guesses: ['01020311'] }), groupsOf(1, 2, 2, 3, 20))).toBe(9_000);
    expect(prizeOf(item({ modality: 'duque_gp_3', guesses: ['011120'] }), groupsOf(1, 2, 2, 3, 21))).toBe(0);
  });

  it('"Todos" divide o valor entre os palpites antes das combinações', () => {
    const won = settleLotteryItem(
      item({ modality: 'duque_dez_3', guesses: ['347899', '125699'], amountCents: 200 }),
      SEVEN,
    )!;
    expect(won.guesses).toEqual(['347899', '125699']);
    expect(won.prizeCents).toBe(10_000 * 2);
  });

  it('as bases (2 e 3 números) continuam pagando como antes: uma combinação', () => {
    expect(prizeOf(item({ modality: 'duque_dez', guesses: ['3478'] }))).toBe(30_000);
    expect(prizeOf(item({ modality: 'terno_gp', guesses: ['091403'] }))).toBe(180_000);
  });
});

describe('esquerda e meio da milhar (ESQ/MEIO)', () => {
  // Milhares do 1º ao 6º: 1234, 5678, 9012, 3456, 7890, 2345. ESQ: 12, 56, 90, 34, 78, 23. MEIO: 23, 67, 01, 45, 89, 34.

  it('grupo esquerda e meio pela tabela do bicho (00 = 25); prêmio sem milhar nunca acerta', () => {
    // 12 -> grupo 3; 23 -> grupo 6.
    expect(prizeOf(item({ modality: 'grupo_esq', guesses: ['03'] }))).toBe(2_000);
    expect(prizeOf(item({ modality: 'grupo_meio', guesses: ['06'] }))).toBe(2_000);
    expect(prizeOf(item({ modality: 'grupo_esq', guesses: ['09'] }))).toBe(0);
    expect(prizeOf(item({ modality: 'grupo_esq', guesses: ['25'] }), ['0012', '1', '1', '1', '1'])).toBe(2_000);
    expect(prizeOf(item({ modality: 'grupo_meio', guesses: ['01'] }), ['9014', '1', '1', '1', '1'])).toBe(2_000);
    // 7º prêmio (678): o grupo comum confere a dezena 78; o da esquerda e o do meio, não.
    expect(prizeOf(item({ modality: 'grupo', placement: 'p7', guesses: ['20'] }))).toBe(2_000);
    expect(prizeOf(item({ modality: 'grupo_esq', placement: 'p7', guesses: ['17'] }))).toBe(0);
    expect(prizeOf(item({ modality: 'grupo_meio', placement: 'p7', guesses: ['17'] }))).toBe(0);
  });

  it('duque e terno de dezena ESQ/MEIO, com mais números', () => {
    expect(prizeOf(item({ modality: 'duque_dez_esq', guesses: ['1256'] }))).toBe(30_000);
    expect(prizeOf(item({ modality: 'duque_dez_meio', guesses: ['2367'] }))).toBe(30_000);
    expect(prizeOf(item({ modality: 'duque_dez_meio', guesses: ['1256'] }))).toBe(0);
    expect(prizeOf(item({ modality: 'duque_dez_esq_3', guesses: ['125699'] }))).toBe(10_000);
    expect(prizeOf(item({ modality: 'terno_dez_esq', guesses: ['129056'] }))).toBe(500_000);
    expect(prizeOf(item({ modality: 'terno_dez_meio_4', guesses: ['23670199'] }))).toBe(125_000);
  });

  it('terno de dezena seco ESQ/MEIO: do 1º ao 3º prêmio', () => {
    expect(prizeOf(item({ modality: 'terno_dez_seco_esq', guesses: ['569012'] }))).toBe(1_000_000);
    expect(prizeOf(item({ modality: 'terno_dez_seco_meio', guesses: ['012367'] }))).toBe(1_000_000);
    // 45 é o MEIO do 4º prêmio: fora do 1/3.
    expect(prizeOf(item({ modality: 'terno_dez_seco_meio', guesses: ['012345'] }))).toBe(0);
  });

  it('duque, terno, quadra, quina e sena de grupo ESQ/MEIO', () => {
    // Grupos ESQ do 1º ao 6º: 3, 14, 23, 9, 20, 6. MEIO: 6, 17, 1, 12, 23, 9.
    expect(prizeOf(item({ modality: 'duque_gp_esq', guesses: ['0314'] }))).toBe(18_000);
    expect(prizeOf(item({ modality: 'duque_gp_meio_3', guesses: ['061725'] }))).toBe(6_000);
    expect(prizeOf(item({ modality: 'terno_gp_meio', guesses: ['061701'] }))).toBe(180_000);
    expect(prizeOf(item({ modality: 'terno_gp_esq_4', guesses: ['03142325'] }))).toBe(45_000);
    expect(prizeOf(item({ modality: 'quadra_gp_esq', guesses: ['03142309'] }))).toBe(100_000);
    expect(prizeOf(item({ modality: 'quadra_gp_meio', guesses: ['03142309'] }))).toBe(0);
    expect(prizeOf(item({ modality: 'quina_gp_8_5_meio', guesses: ['0617011223020405'] }))).toBe(60_000);
    expect(prizeOf(item({ modality: 'quina_gp_8_5_esq', guesses: ['0617011223020405'] }))).toBe(0);
    expect(prizeOf(item({ modality: 'sena_gp_10_6_esq', guesses: ['03142309200601020405'] }))).toBe(60_000);
    expect(prizeOf(item({ modality: 'sena_gp_10_6_meio', guesses: ['03142309200601020405'] }))).toBe(0);
  });

  it('combo ESQ/MEIO ignora o prêmio sem milhar (a dezena da direita dele não conta)', () => {
    const prizes = ['1234', '678', '9012', '3456', '7890'];
    expect(prizeOf(item({ modality: 'duque_dez', guesses: ['3478'] }), prizes)).toBe(30_000);
    expect(prizeOf(item({ modality: 'duque_dez_esq', guesses: ['1267'] }), prizes)).toBe(0);
    expect(prizeOf(item({ modality: 'duque_dez_meio', guesses: ['2367'] }), prizes)).toBe(0);
  });
});

describe('regras de toda a tabela', () => {
  it('toda modalidade vendida tem regra de apuração', () => {
    for (const modality of LOTTERY_MODALITIES) {
      const guess = '1'.repeat(modality.digits * modality.parts);
      const placement = placementsFor(modality)[0]!.id;
      expect(() =>
        settleLotteryItem(item({ modality: modality.id, placement, guesses: [guess] }), SEVEN),
      ).not.toThrow();
    }
  });

  it('o acerto na melhor posição paga exatamente o "possível prêmio" do recibo', () => {
    // Palpite que acerta o número 1234 em cada modalidade de um número.
    const HIT: Record<string, string> = {
      centena_esquerda: '123',
      centena_inv_esq: '321',
      dezena_esq: '12',
      dezena_meio: '23',
      grupo_esq: '03',
      grupo_meio: '06',
    };
    // Mais números: 1234 seguido de outros algarismos (contém o 123 da esquerda, o 234 e o 1234).
    const longer = (digits: number) => '1234567890'.slice(0, digits);
    for (const modality of LOTTERY_MODALITIES.filter((m) => m.kind !== 'combo')) {
      for (const placement of placementsFor(modality, 'tradicional_10')) {
        const guess =
          HIT[modality.id] ??
          (modality.groups ? '09' : modality.digits > 4 ? longer(modality.digits) : '1234'.slice(-modality.digits));
        const bet = item({ modality: modality.id, placement: placement.id, guesses: [guess], amountCents: 700 });
        // 1234 só na primeira posição da colocação; nas outras, um número que não acerta nada.
        const prizes = Array.from({ length: 10 }, (_, i) => (i + 1 === placement.positions[0] ? '1234' : '5555'));
        const possible = lotteryPossiblePrizeCents(modality, placement, [guess], 700, 'total', bet.quoteCents);
        expect(possible, `${modality.id} ${placement.id}`).toBeGreaterThan(0);
        expect(prizeOf(bet, prizes), `${modality.id} ${placement.id}`).toBe(possible);
      }
    }
  });

  it('combos: todas as combinações que podem sair juntas pagam exatamente o "possível prêmio" do recibo', () => {
    for (const modality of LOTTERY_MODALITIES.filter((m) => m.kind === 'combo' && !m.id.startsWith('passe'))) {
      const placement = placementsFor(modality)[0]!;
      // Palpite com os números de todas as posições da colocação (dezenas ou grupos 01, 02… diferentes).
      const numbers = Array.from({ length: modality.parts }, (_, i) => i + 1);
      const guess = numbers.map((v) => String(v).padStart(2, '0')).join('');
      const prizes = Array.from({ length: 10 }, (_, i) => {
        const value = numbers[i] ?? 99;
        const dezena = String(modality.groups ? value * 4 : value).padStart(2, '0');
        // O mesmo número na direita, na esquerda e no meio da milhar.
        return modality.side === 'esq' ? `${dezena}00` : modality.side === 'meio' ? `0${dezena}0` : `00${dezena}`;
      });
      const bet = item({ modality: modality.id, placement: placement.id, guesses: [guess], amountCents: 700 });
      const possible = lotteryPossiblePrizeCents(modality, placement, [guess], 700, 'total', bet.quoteCents);
      expect(possible, modality.id).toBeGreaterThan(0);
      expect(prizeOf(bet, prizes), modality.id).toBe(possible);
    }
  });

  it('Palpitão paga só a maior faixa de dezenas distintas do 1º ao 5º prêmio', () => {
    const guess = Array.from({ length: 20 }, (_, index) => String(index).padStart(2, '0')).join('');
    const bet = item({ modality: 'palpitao', guesses: [guess] });
    expect(prizeOf(bet, ['0000', '0100', '0001', '9999', '8888'])).toBe(0);
    expect(prizeOf(bet, ['0000', '0100', '0001', '0002', '8888'])).toBe(800);
    expect(prizeOf(bet, ['0000', '0001', '0002', '0003', '8888'])).toBe(8_000);
    expect(prizeOf(bet, ['0000', '0001', '0002', '0003', '0004'])).toBe(80_000);
  });

  it('modalidade desconhecida não é dada como perdida: erro de regra (o pule fica pendente)', () => {
    expect(() => settleLotteryItem({ ...item({ modality: 'milhar' }), modality: 'inexistente' }, SEVEN)).toThrow(
      SettlementRuleError,
    );
  });
});

describe('Fazendinha', () => {
  const bet = (mode: 'grupo' | 'dezena' | 'centena', numbers: number[]) => ({ mode, numbers, prizeCents: 2_200 });

  it('vale só o 1º prêmio, pelo prêmio gravado na compra', () => {
    expect(settleFazendinhaBet(bet('grupo', [9, 10]), SEVEN)).toEqual({
      status: 'settled',
      prizeCents: 2_200,
      items: [{ position: 1, guesses: ['09'], prizeCents: 2_200 }],
    });
    expect(settleFazendinhaBet(bet('dezena', [34]), SEVEN)).toMatchObject({ prizeCents: 2_200 });
    expect(settleFazendinhaBet(bet('centena', [234]), SEVEN)).toMatchObject({
      items: [{ guesses: ['234'] }],
    });
    // 78 está no 2º prêmio: não vale.
    expect(settleFazendinhaBet(bet('dezena', [78]), SEVEN)).toEqual({ status: 'settled', prizeCents: 0, items: [] });
    expect(settleFazendinhaBet(bet('grupo', [25]), ['1200'])).toMatchObject({ prizeCents: 2_200 });
    expect(settleFazendinhaBet(bet('centena', [5]), ['91005'])).toMatchObject({ items: [{ guesses: ['005'] }] });
  });
});
