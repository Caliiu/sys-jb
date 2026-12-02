import 'server-only';
import type { DrawSchedule } from '@sysjb/contracts';
import { apiRequest } from './api-client';
import { readSessionToken } from './session';

/**
 * Sorteios da banca para o jogador logado (cadastro do painel: dias, exceções e horário de venda), lidos no
 * servidor junto com a página. null = não foi possível consultar: a tela avisa em vez de oferecer sorteios
 * que podem não valer.
 */
export async function loadDraws(hostname: string, purpose: 'schedule' | 'sales' = 'schedule'): Promise<DrawSchedule | null> {
  const sessionToken = await readSessionToken();
  if (!sessionToken) return null;
  const path = purpose === 'sales' ? '/v1/draws/sales' : '/v1/draws';
  const res = await apiRequest<DrawSchedule>(hostname, 'GET', path, undefined, { sessionToken });
  return res.ok ? res.data : null;
}
