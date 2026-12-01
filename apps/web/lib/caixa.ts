import 'server-only';
import type { CaixaContestsResponse, CaixaResultsResponse } from '@sysjb/contracts';
import { apiRequest } from './api-client';
import { readSessionToken } from './session';

/**
 * Concurso à venda da Quininha, Seninha e Super15 (lido no servidor, junto com a página). null = não foi possível
 * consultar: os três jogos avisam em vez de vender num concurso que pode não valer.
 */
export async function loadCaixaContests(hostname: string): Promise<CaixaContestsResponse | null> {
  const sessionToken = await readSessionToken();
  if (!sessionToken) return null;
  const res = await apiRequest<CaixaContestsResponse>(hostname, 'GET', '/v1/lotteries/caixa/contests', undefined, {
    sessionToken,
  });
  return res.ok ? res.data : null;
}

/** Últimos resultados dos concursos (Quininha, Seninha e Super15). null = não foi possível consultar. */
export async function loadCaixaResults(hostname: string): Promise<CaixaResultsResponse | null> {
  const sessionToken = await readSessionToken();
  if (!sessionToken) return null;
  const res = await apiRequest<CaixaResultsResponse>(hostname, 'GET', '/v1/results/caixa', undefined, {
    sessionToken,
  });
  return res.ok ? res.data : null;
}
