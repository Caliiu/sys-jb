import {
  CAIXA_CONTEST_MAX,
  CAIXA_GAMES,
  CAIXA_LIMITS,
  LOTTERY_GAMES,
  LOTTERY_LIMITS,
  LOTTERY_SPLITS,
  MAX_PULE_NUMBER,
} from '@sysjb/contracts';
import { z } from 'zod';

/**
 * Compra de loterias: só o formato aqui. Catálogo (extrações, modalidades, colocações), palpites, horário
 * e cotação são conferidos no serviço, com as mesmas regras da tela (@sysjb/contracts).
 */
const idempotencyKey = z.uuid('Chave inválida.');
const drawDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
/** Jogo: Tradicional 1/7 (padrão: clientes antigos não mandam) ou 1/10. */
const game = z.enum(LOTTERY_GAMES, { error: 'Jogo inválido.' }).default('tradicional');
const draws = z
  .array(z.strictObject({ name: z.string().min(1).max(40), hour: z.number().int().min(0).max(23) }))
  .min(1, 'Escolha pelo menos uma loteria.')
  .max(20, 'Formato inválido para a seleção de loterias.'); // Admite reenvio de compras anteriores ao limite atual.
const selection = z.strictObject({ drawDate, draws });
const selections = z
  .array(selection)
  .min(1, 'Escolha pelo menos uma data.')
  .max(LOTTERY_LIMITS.maxDayOffset + 1);

export const placeLotteryTicketsSchema = z
  .strictObject({
    idempotencyKey,
    giftGuess: z
      .string()
      .regex(/^\d{4}$/)
      .nullable()
      .optional(),
    game,
    drawDate: drawDate.optional(),
    draws: draws.optional(),
    selections: selections.optional(),
    items: z
      .array(
        z.strictObject({
          modality: z.string().min(1).max(40),
          placement: z.string().min(1).max(20),
          guesses: z
            .array(z.string().regex(/^(?:\d{1,20}|\d{40})$/, 'Palpite inválido.'))
            .min(1, 'Informe pelo menos um palpite.')
            .max(
              LOTTERY_LIMITS.maxGuessesPerItem,
              `No máximo ${LOTTERY_LIMITS.maxGuessesPerItem} palpites por aposta.`,
            ),
          amountCents: z.number().int().min(1).max(LOTTERY_LIMITS.maxAmountCents, 'O valor máximo é R$ 10.000,00.'),
          split: z.enum(LOTTERY_SPLITS),
          quoteCents: z.number().int().min(1).max(200_000_000),
          parentPosition: z.number().int().min(1).max(LOTTERY_LIMITS.maxItems).optional(),
        }),
      )
      .min(1, 'Adicione pelo menos uma aposta.')
      .max(LOTTERY_LIMITS.maxItems, `No máximo ${LOTTERY_LIMITS.maxItems} apostas por compra.`),
  })
  .superRefine((input, ctx) => {
    if (input.selections) {
      if (input.drawDate !== undefined || input.draws !== undefined) {
        ctx.addIssue({ code: 'custom', path: ['selections'], message: 'Envie somente um formato de seleção.' });
      }
      return;
    }
    if (input.drawDate === undefined) {
      ctx.addIssue({ code: 'custom', path: ['drawDate'], message: 'Informe a data.' });
    }
    if (input.draws === undefined) {
      ctx.addIssue({ code: 'custom', path: ['draws'], message: 'Escolha pelo menos uma loteria.' });
    }
  })
  .transform(({ selections, drawDate, draws, ...input }) => ({
    ...input,
    selections: selections ?? [{ drawDate: drawDate!, draws: draws! }],
    usesSelections: selections !== undefined,
  }));
export type PlaceLotteryTicketsInput = z.infer<typeof placeLotteryTicketsSchema>;

/** Repetir pule: as apostas vêm da pule (do próprio jogador); aqui só a pule, a data e as loterias. */
export const repeatLotteryTicketSchema = z.strictObject({
  idempotencyKey,
  puleNumber: z.number().int().min(1, 'Pule inválida.').max(MAX_PULE_NUMBER, 'Pule inválida.'),
  game,
  drawDate,
  draws,
});
export type RepeatLotteryTicketInput = z.infer<typeof repeatLotteryTicketSchema>;

/**
 * Compra da Quininha, Seninha ou Super15: só o formato aqui. Concurso à venda, quantidade e faixa das dezenas (ordem
 * crescente) e cotação são conferidos no serviço, com as regras de @sysjb/contracts (caixa.ts).
 */
export const placeCaixaTicketSchema = z.strictObject({
  idempotencyKey,
  game: z.enum(CAIXA_GAMES, { error: 'Jogo inválido.' }),
  contest: z.number().int().min(1).max(CAIXA_CONTEST_MAX),
  drawDate: z.iso.date().optional(),
  selections: z.array(z.strictObject({
    contest: z.number().int().min(1).max(CAIXA_CONTEST_MAX),
    drawDate: z.iso.date(),
  })).min(1).max(7).optional(),
  items: z
    .array(
      z.strictObject({
        numbers: z
          .array(z.string().regex(/^\d{2}$/, 'Dezena inválida.'))
          .min(1, 'Marque as dezenas.')
          .max(80),
        amountCents: z.number().int().min(1).max(CAIXA_LIMITS.maxAmountCents, 'O valor máximo é R$ 10.000,00.'),
        quoteCents: z.number().int().min(1).max(200_000_000),
      }),
    )
    .min(1, 'Adicione pelo menos um volante.')
    .max(CAIXA_LIMITS.maxItems, `No máximo ${CAIXA_LIMITS.maxItems} volantes por compra.`),
}).superRefine(({ selections, contest, drawDate }, ctx) => {
  if (!selections) return;
  if (
    new Set(selections.map((selection) => selection.contest)).size !== selections.length ||
    new Set(selections.map((selection) => selection.drawDate)).size !== selections.length ||
    !selections.some((selection) =>
      selection.contest === contest && (!drawDate || selection.drawDate === drawDate))
  ) {
    ctx.addIssue({ code: 'custom', path: ['selections'], message: 'Confira as datas e os concursos selecionados.' });
  }
});
export type PlaceCaixaTicketInput = z.infer<typeof placeCaixaTicketSchema>;
