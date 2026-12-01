import { CAIXA_GAME_INFO, type CaixaGame, type CaixaResultSource } from '@sysjb/contracts';
import { ResponseTooLargeError, readJsonLimited } from '../common/provider-http.js';
import {
  type CaixaNormalizeOutcome,
  type NormalizedCaixaResult,
  normalizeCaixaFallback,
  normalizeCaixaPrimary,
} from './caixa-normalizer.js';
import type { CaixaSyncConfig } from './caixa.config.js';

/** Falha das duas APIs, com mensagem segura para o log (sem corpo de resposta). */
export class CaixaClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CaixaClientError';
  }
}

export type CaixaFetchOutcome =
  | { status: 'ok'; result: NormalizedCaixaResult; source: Exclude<CaixaResultSource, 'MANUAL'> }
  /** O concurso pedido ainda não foi sorteado (a Caixa responde HTTP 500; a reserva, 404). */
  | { status: 'not_drawn' };

export interface CaixaClientOptions {
  timeoutMs?: number;
  /** Tentativas extras em falha de rede, 429 e 502–504 (padrão 1). */
  retries?: number;
  /** Espera entre tentativas; injetável nos testes. */
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
}

/** As respostas têm poucos KB; acima disto, recusa. */
const MAX_RESPONSE_BYTES = 200_000;

/** Resposta de uma das APIs: o resultado, "não sorteado" ou falha (com o motivo para o log). */
type Attempt =
  { kind: 'ok'; result: NormalizedCaixaResult } | { kind: 'not_drawn' } | { kind: 'error'; reason: string };

/**
 * Resultado de um concurso (ou o último, sem `contest`) pela API da Caixa; se ela falhar (rede, formato, outro erro),
 * pela API reserva. HTTP 500 da Caixa para um concurso pedido = ainda não sorteado (mesmo assim a reserva é consultada:
 * a Caixa também responde 500 quando está fora do ar). Tudo validado (tamanho exato e faixa do jogo, concurso pedido);
 * o que não bate é recusado. As duas falhando: CaixaClientError.
 */
export async function fetchCaixaResult(
  config: CaixaSyncConfig,
  game: CaixaGame,
  contest: number | null,
  options: CaixaClientOptions = {},
): Promise<CaixaFetchOutcome> {
  const provider = CAIXA_GAME_INFO[game].provider;
  const primaryUrl = new URL(contest === null ? provider : `${provider}/${contest}`, config.primaryUrl);
  const primary = await attempt(primaryUrl, contest, options, (body) => normalizeCaixaPrimary(game, body), {
    notDrawnStatus: contest === null ? null : 500,
  });
  if (primary.kind === 'ok') return { status: 'ok', result: primary.result, source: 'CAIXA' };

  if (config.fallbackUrl) {
    const fallbackUrl = new URL(`${provider}/${contest ?? 'latest'}`, config.fallbackUrl);
    const fallback = await attempt(fallbackUrl, contest, options, (body) => normalizeCaixaFallback(game, body), {
      notDrawnStatus: 404,
    });
    if (fallback.kind === 'ok') return { status: 'ok', result: fallback.result, source: 'RESERVA' };
    if (primary.kind === 'not_drawn' || fallback.kind === 'not_drawn') return { status: 'not_drawn' };
    throw new CaixaClientError(`Caixa: ${primary.reason}; reserva: ${fallback.reason}`);
  }
  if (primary.kind === 'not_drawn') return { status: 'not_drawn' };
  throw new CaixaClientError(`Caixa: ${primary.reason}`);
}

async function attempt(
  url: URL,
  contest: number | null,
  options: CaixaClientOptions,
  normalize: (body: unknown) => CaixaNormalizeOutcome,
  rules: { notDrawnStatus: number | null },
): Promise<Attempt> {
  const { timeoutMs = 10_000, retries = 1, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = options;
  const doFetch = options.fetchImpl ?? fetch;
  for (let i = 0; ; i += 1) {
    const outcome = await once(doFetch, url, timeoutMs, contest, normalize, rules);
    if (outcome.retryable && i < retries) {
      await sleep(500 * 3 ** i);
      continue;
    }
    return outcome.attempt;
  }
}

async function once(
  doFetch: typeof fetch,
  url: URL,
  timeoutMs: number,
  contest: number | null,
  normalize: (body: unknown) => CaixaNormalizeOutcome,
  rules: { notDrawnStatus: number | null },
): Promise<{ attempt: Attempt; retryable: boolean }> {
  let res: Response;
  try {
    res = await doFetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { attempt: { kind: 'error', reason: 'sem resposta (rede ou tempo esgotado)' }, retryable: true };
  }
  if (rules.notDrawnStatus !== null && res.status === rules.notDrawnStatus) {
    await res.body?.cancel();
    return { attempt: { kind: 'not_drawn' }, retryable: false };
  }
  if (res.status !== 200) {
    await res.body?.cancel();
    const retryable = res.status === 429 || (res.status >= 502 && res.status <= 504);
    return { attempt: { kind: 'error', reason: `HTTP ${res.status}` }, retryable };
  }
  let body: unknown;
  try {
    body = await readJsonLimited(res, MAX_RESPONSE_BYTES);
  } catch (error) {
    if (error instanceof ResponseTooLargeError) {
      return { attempt: { kind: 'error', reason: 'resposta grande demais' }, retryable: false };
    }
    return { attempt: { kind: 'error', reason: 'resposta interrompida' }, retryable: true };
  }
  const normalized = normalize(body);
  if (!normalized.ok) {
    return {
      attempt: { kind: 'error', reason: `formato inesperado (${normalized.issues.join(', ')})` },
      retryable: false,
    };
  }
  // Pediu um concurso e veio outro (algumas APIs devolvem o último): não serve.
  if (contest !== null && normalized.result.contest !== contest) {
    return { attempt: { kind: 'error', reason: `veio o concurso ${normalized.result.contest}` }, retryable: false };
  }
  return { attempt: { kind: 'ok', result: normalized.result }, retryable: false };
}
