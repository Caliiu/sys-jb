import { CAIXA_DRAW_CLOCK_DEFAULTS, type CaixaDrawClock } from '@sysjb/contracts';

/** API do portal de loterias da Caixa (fonte primária): {url}{quina|megasena|lotofacil}[/{concurso}]. */
export const DEFAULT_CAIXA_API_URL = 'https://servicebus2.caixa.gov.br/portaldeloterias/api/';
/** API reserva (comunitária, mesmo formato de rota): {url}{jogo}/{concurso|latest}. */
export const DEFAULT_CAIXA_FALLBACK_URL = 'https://loteriascaixa-api.herokuapp.com/api/';

export interface CaixaSyncConfig {
  primaryUrl: URL;
  /** null = sem API reserva (CAIXA_FALLBACK_API_URL=off). */
  fallbackUrl: URL | null;
  /** Depois do horário do sorteio, consulta a cada tantos minutos até sair o resultado (CAIXA_POLL_MINUTES, padrão 5). */
  pollMinutes: number;
  /** Atualiza o próximo concurso (data adiada, etc.) a cada tantos minutos (CAIXA_SYNC_MINUTES, padrão 60). */
  syncMinutes: number;
}

export interface CaixaConfig {
  /** Horário do sorteio (21h de segunda a sábado, 11h no domingo) e antecedência do fechamento da venda. */
  clock: CaixaDrawClock;
  /** Busca automática na Caixa; null = desligada (CAIXA_RESULTS_ENABLED=false; os testes chamam a sincronização). */
  sync: CaixaSyncConfig | null;
}

/** Inteiro do ambiente dentro da faixa; vazio = padrão. */
function envInt(env: NodeJS.ProcessEnv, name: string, min: number, max: number, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || value < min || value > max) throw new Error(`${name}: use um inteiro de ${min} a ${max}`);
  return value;
}

/** URL HTTPS sem credenciais (HTTP só em 127.0.0.1/localhost, para testes), terminada em "/". */
function httpsUrl(name: string, raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.endsWith('/') ? raw : `${raw}/`);
  } catch {
    throw new Error(`${name}: URL inválida`);
  }
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error(`${name}: use HTTPS`);
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${name}: use só o endereço base, sem credenciais nem parâmetros`);
  }
  return url;
}

/**
 * Jogos da Caixa: horário do sorteio (CAIXA_DRAW_HOUR_WEEKDAY, CAIXA_DRAW_HOUR_SUNDAY), minutos de antecedência do
 * fechamento da venda (CAIXA_SALES_CUTOFF_MINUTES) e a busca dos resultados (CAIXA_RESULTS_ENABLED, CAIXA_API_URL,
 * CAIXA_FALLBACK_API_URL, CAIXA_POLL_MINUTES, CAIXA_SYNC_MINUTES). A venda fecha sempre no dia do sorteio.
 */
export function loadCaixaConfig(env: NodeJS.ProcessEnv): CaixaConfig {
  const weekdayHour = envInt(env, 'CAIXA_DRAW_HOUR_WEEKDAY', 1, 23, CAIXA_DRAW_CLOCK_DEFAULTS.weekdayHour);
  const sundayHour = envInt(env, 'CAIXA_DRAW_HOUR_SUNDAY', 1, 23, CAIXA_DRAW_CLOCK_DEFAULTS.sundayHour);
  const cutoffMinutes = envInt(env, 'CAIXA_SALES_CUTOFF_MINUTES', 30, 30, 30);
  if (cutoffMinutes >= Math.min(weekdayHour, sundayHour) * 60) {
    throw new Error('CAIXA_SALES_CUTOFF_MINUTES: a venda precisa fechar no mesmo dia do sorteio');
  }
  const clock = { weekdayHour, sundayHour, cutoffMinutes };

  const enabled = (env.CAIXA_RESULTS_ENABLED?.trim() || 'true').toLowerCase();
  if (enabled !== 'true' && enabled !== 'false') throw new Error('CAIXA_RESULTS_ENABLED: use true ou false');
  if (enabled === 'false') return { clock, sync: null };

  const fallbackRaw = env.CAIXA_FALLBACK_API_URL?.trim() || DEFAULT_CAIXA_FALLBACK_URL;
  return {
    clock,
    sync: {
      primaryUrl: httpsUrl('CAIXA_API_URL', env.CAIXA_API_URL?.trim() || DEFAULT_CAIXA_API_URL),
      fallbackUrl: fallbackRaw.toLowerCase() === 'off' ? null : httpsUrl('CAIXA_FALLBACK_API_URL', fallbackRaw),
      pollMinutes: envInt(env, 'CAIXA_POLL_MINUTES', 1, 60, 5),
      syncMinutes: envInt(env, 'CAIXA_SYNC_MINUTES', 5, 1440, 60),
    },
  };
}
