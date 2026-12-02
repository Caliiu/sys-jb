'use server';

import {
  type ApiErrorCode,
  LOTTERY_GAMES,
  LOTTERY_LIMITS,
  MAX_PULE_NUMBER,
  type PlaceLotteryTicketsResponse,
} from '@sysjb/contracts';
import { headers } from 'next/headers';
import { z } from 'zod';
import { apiRequest } from '@/lib/api-client';
import { hostnameOnly, serviceKeyFor } from '@/lib/server-env';
import { readSessionToken } from '@/lib/session';

/**
 * Compra de loterias. Server action = endpoint público: confere só o formato e usa a sessão do cookie
 * HttpOnly. Catálogo, horário, cotação, saldo e palpites são decididos pela API.
 */

export type PlaceLotteryResult =
  { ok: true; data: PlaceLotteryTicketsResponse } | { ok: false; code: ApiErrorCode; message: string };

const drawSelection = z.strictObject({
  drawDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  draws: z
    .array(z.strictObject({ name: z.string().min(1).max(40), hour: z.number().int() }))
    .min(1)
    .max(LOTTERY_LIMITS.maxDraws),
});

const purchaseFields = {
  giftGuess: z
    .string()
    .regex(/^\d{4}$/)
    .nullable()
    .optional(),
  idempotencyKey: z.uuid(),
  game: z.enum(LOTTERY_GAMES),
  items: z
    .array(
      z.strictObject({
        parentPosition: z.number().int().min(1).max(LOTTERY_LIMITS.maxItems).optional(),
        modality: z.string().min(1).max(40),
        placement: z.string().min(1).max(20),
        guesses: z
          .array(z.string().regex(/^(?:\d{1,20}|\d{40})$/))
          .min(1)
          .max(100),
        amountCents: z.number().int().positive(),
        split: z.enum(['total', 'each']),
        quoteCents: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(20),
};

const purchaseSchema = z.union([
  drawSelection.extend(purchaseFields),
  z.strictObject({
    ...purchaseFields,
    selections: z
      .array(drawSelection)
      .min(1)
      .max(LOTTERY_LIMITS.maxDayOffset + 1)
      .refine(
        (selections) =>
          new Set(selections.map(({ drawDate }) => drawDate)).size === selections.length &&
          new Set(selections.flatMap(({ draws }) => draws.map(({ name }) => name))).size <= LOTTERY_LIMITS.maxDraws,
      ),
  }),
]);

const MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  INSUFFICIENT_FUNDS: 'Saldo indisponível',
  DRAW_CLOSED: 'Uma das loterias escolhidas já encerrou. Escolha outra.',
  QUOTE_CHANGED: 'A cotação mudou. Confira os prêmios antes de apostar.',
  SESSION_INVALID: 'Sessão encerrada. Entre novamente.',
  TOO_MANY_ATTEMPTS: 'Muitas tentativas seguidas. Aguarde um pouco e tente novamente.',
  VALIDATION_ERROR: 'Confira as apostas: há algum dado inválido.',
};

const repeatSchema = z.strictObject({
  idempotencyKey: z.uuid(),
  puleNumber: z.number().int().min(1).max(MAX_PULE_NUMBER),
  game: z.enum(LOTTERY_GAMES),
  drawDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  draws: drawSelection.shape.draws,
});

const sessionEnded: PlaceLotteryResult = {
  ok: false,
  code: 'SESSION_INVALID',
  message: 'Sessão encerrada. Entre novamente.',
};

/** Banca (hostname) e sessão (cookie HttpOnly) da requisição; null = sem sessão utilizável. */
async function caller(): Promise<{ hostname: string; sessionToken: string } | null> {
  const hostname = hostnameOnly((await headers()).get('host'));
  const sessionToken = await readSessionToken();
  return hostname && serviceKeyFor(hostname) && sessionToken ? { hostname, sessionToken } : null;
}

/** Envia a compra à API e traduz a falha para a tela. `extra`: mensagens próprias da operação. */
async function send(
  path: string,
  body: unknown,
  extra: Partial<Record<ApiErrorCode, string>> = {},
): Promise<PlaceLotteryResult> {
  const session = await caller();
  if (!session) return sessionEnded;
  const res = await apiRequest<PlaceLotteryTicketsResponse>(session.hostname, 'POST', path, body, {
    sessionToken: session.sessionToken,
  });
  if (res.ok) return { ok: true, data: res.data };
  const { code } = res.error;
  return {
    ok: false,
    code,
    message:
      extra[code] ??
      MESSAGES[code] ??
      // Conflitos e limite diário têm mensagem própria da API (com o quanto ainda dá para apostar hoje), pronta para a
      // tela e sem dados pessoais.
      (code === 'CONFLICT' || code === 'DAILY_LIMIT_EXCEEDED' || code === 'FORBIDDEN' ? res.error.message : undefined) ??
      (res.status >= 500 ? 'Serviço indisponível. Tente novamente.' : 'Não foi possível concluir a aposta.'),
  };
}

export async function placeLotteryTicketsAction(input: unknown): Promise<PlaceLotteryResult> {
  const body = purchaseSchema.safeParse(input);
  if (!body.success) return { ok: false, code: 'VALIDATION_ERROR', message: 'Aposta inválida.' };
  return send('/v1/lotteries/tickets', body.data);
}

/**
 * Repetir pule: as apostas vêm da pule (a API só aceita pule do próprio jogador); aqui vão o número, a data e as
 * loterias escolhidas.
 */
export async function repeatLotteryTicketAction(input: unknown): Promise<PlaceLotteryResult> {
  const body = repeatSchema.safeParse(input);
  if (!body.success) return { ok: false, code: 'VALIDATION_ERROR', message: 'Pule inválida' };
  return send('/v1/lotteries/tickets/repeat', body.data, {
    NOT_FOUND: 'Pule inválida',
    VALIDATION_ERROR: 'Confira a data e as loterias escolhidas.',
  });
}
