'use server';

import {
  type ApiErrorCode,
  CAIXA_CONTEST_MAX,
  CAIXA_GAMES,
  CAIXA_LIMITS,
  type CaixaContestsResponse,
  type PlaceLotteryTicketsResponse,
  type PublicQuotes,
} from '@sysjb/contracts';
import { headers } from 'next/headers';
import { z } from 'zod';
import { apiRequest } from '@/lib/api-client';
import { hostnameOnly, serviceKeyFor } from '@/lib/server-env';
import { readSessionToken } from '@/lib/session';

/**
 * Compra da Quininha, Seninha e Super15. Server action = endpoint público: confere só o formato e usa a sessão do
 * cookie HttpOnly. Concurso, volantes, cotação e saldo são decididos pela API.
 */

export type PlaceCaixaResult =
  { ok: true; data: PlaceLotteryTicketsResponse } | { ok: false; code: ApiErrorCode; message: string };

const purchaseSchema = z.strictObject({
  idempotencyKey: z.uuid(),
  game: z.enum(CAIXA_GAMES),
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
          .array(z.string().regex(/^\d{2}$/))
          .min(1)
          .max(80),
        amountCents: z.number().int().positive().max(CAIXA_LIMITS.maxAmountCents),
        quoteCents: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(CAIXA_LIMITS.maxItems),
});

const MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  INSUFFICIENT_FUNDS: 'Saldo indisponível. O bônus de recarga não vale nestes jogos.',
  QUOTE_CHANGED: 'A cotação mudou. Confira os prêmios antes de apostar.',
  SESSION_INVALID: 'Sessão encerrada. Entre novamente.',
  TOO_MANY_ATTEMPTS: 'Muitas tentativas seguidas. Aguarde um pouco e tente novamente.',
  VALIDATION_ERROR: 'Confira os volantes: há algum dado inválido.',
};

const sessionEnded = {
  ok: false as const,
  code: 'SESSION_INVALID' as const,
  message: 'Sessão encerrada. Entre novamente.',
};

/** Banca (hostname) e sessão (cookie HttpOnly) da requisição; null = sem sessão utilizável. */
async function caller(): Promise<{ hostname: string; sessionToken: string } | null> {
  const hostname = hostnameOnly((await headers()).get('host'));
  const sessionToken = await readSessionToken();
  return hostname && serviceKeyFor(hostname) && sessionToken ? { hostname, sessionToken } : null;
}

export async function placeCaixaTicketAction(input: unknown): Promise<PlaceCaixaResult> {
  const body = purchaseSchema.safeParse(input);
  if (!body.success) return { ok: false, code: 'VALIDATION_ERROR', message: 'Aposta inválida.' };
  const session = await caller();
  if (!session) return sessionEnded;
  const res = await apiRequest<PlaceLotteryTicketsResponse>(
    session.hostname,
    'POST',
    '/v1/lotteries/caixa/tickets',
    body.data,
    { sessionToken: session.sessionToken },
  );
  if (res.ok) return { ok: true, data: res.data };
  const { code } = res.error;
  return {
    ok: false,
    code,
    message:
      MESSAGES[code] ??
      // Concurso fechado e conflitos têm mensagem própria da API (qual concurso vale agora), sem dados pessoais.
      (code === 'DRAW_CLOSED' || code === 'CONFLICT' ? res.error.message : undefined) ??
      (res.status >= 500 ? 'Serviço indisponível. Tente novamente.' : 'Não foi possível concluir a aposta.'),
  };
}

/** Concurso à venda agora (a tela consulta de novo quando o concurso fecha com ela aberta). */
export async function loadCaixaContestsAction(): Promise<CaixaContestsResponse | null> {
  const session = await caller();
  if (!session) return null;
  const res = await apiRequest<CaixaContestsResponse>(
    session.hostname,
    'GET',
    '/v1/lotteries/caixa/contests',
    undefined,
    { sessionToken: session.sessionToken },
  );
  return res.ok ? res.data : null;
}

/** Reconfere a tabela após QUOTE_CHANGED, antes de uma nova confirmação do carrinho. */
export async function loadCaixaQuotesAction(): Promise<PublicQuotes | null> {
  const session = await caller();
  if (!session) return null;
  const res = await apiRequest<PublicQuotes>(session.hostname, 'GET', '/v1/quotes', undefined, {
    sessionToken: session.sessionToken,
  });
  return res.ok ? res.data : null;
}
