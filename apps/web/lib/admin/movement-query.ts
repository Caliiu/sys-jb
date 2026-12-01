import {
  parseAdminRegion,
  MOVEMENT_NO_REGION,
  type MovementRegionFilter,
  type MovementReportMode,
  type MovementReportSort,
  OPERATION_SUMMARY_MAX_DAYS,
  drawDateOf,
} from '@sysjb/contracts';
import { ADMIN_ROUTES } from './admin-routes';
import { PAGE_SIZES } from './page-size';
import { isValidPeriod } from './period';

/** Resultados por página padrão do Movimento geral (menor que o das outras listas). */
export const MOVEMENT_DEFAULT_PAGE_SIZE = 10;

/** Modo na URL (em português) -> o da API. */
const MODE_PARAMS: Readonly<Record<string, MovementReportMode>> = { sintetico: 'synthetic', analitico: 'analytic' };
const MODE_PARAM_OF: Record<MovementReportMode, string> = { synthetic: 'sintetico', analytic: 'analitico' };

/** "Sem região" na URL. */
export const NO_REGION_PARAM = 'sem';

/** Ordenação na URL (em português) -> a da API. */
export const MOVEMENT_SORT_PARAMS: Readonly<Record<string, MovementReportSort>> = {
  vendas: 'sales',
  comissao: 'commission',
  debitos: 'debits',
  creditos: 'credits',
  premios: 'prizes',
  total: 'total',
};
const SORT_PARAM_OF = Object.fromEntries(
  Object.entries(MOVEMENT_SORT_PARAMS).map(([param, sort]) => [sort, param]),
) as Record<MovementReportSort, string>;

export const DEFAULT_MOVEMENT_MODE: MovementReportMode = 'synthetic';
export const DEFAULT_MOVEMENT_DIR = 'desc';

export interface MovementQuery {
  unitFinance?: boolean;
  /** Período (YYYY-MM-DD, Brasília), inclusivo; padrão: hoje. */
  from: string;
  to: string;
  /** Nome da região, 'none' (sem região) ou '' (todas). */
  region: MovementRegionFilter | '';
  mode: MovementReportMode;
  promoterId?: string;
  userId?: string;
  page: number;
  pageSize: number;
  /** '' = ordem natural (região e nome). */
  sort: MovementReportSort | '';
  dir: 'asc' | 'desc';
}

const uuid = (value: string | undefined) => value && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : '';
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const own = <T>(map: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(map, key) ? map[key] : undefined;

function regionOf(raw: string | undefined): MovementRegionFilter | '' {
  const value = (raw ?? '').trim();
  if (value.toLowerCase() === NO_REGION_PARAM) return MOVEMENT_NO_REGION;
  return parseAdminRegion(value) ?? '';
}

/** Filtros da URL com tolerância: valor inválido vira o padrão, nunca erro (a URL é digitável). */
export function parseMovementQuery(raw: Record<string, string | string[] | undefined>, nowIso: string): MovementQuery {
  const today = drawDateOf(nowIso, 0);
  const from = first(raw.de) ?? '';
  const to = first(raw.ate) ?? '';
  const period = isValidPeriod(nowIso, from, to, OPERATION_SUMMARY_MAX_DAYS)
    ? { from, to }
    : { from: today, to: today };
  const page = Number(first(raw.page));
  const size = Number(first(raw.pageSize));
  const dir = first(raw.dir);
  const userId = uuid(first(raw.apostador));
  return {
    ...period,
    ...(uuid(first(raw.promotor)) ? { promoterId: uuid(first(raw.promotor)) } : {}),
    ...(userId ? { userId } : {}),
    region: regionOf(first(raw.regiao)),
    mode: userId ? 'analytic' : own(MODE_PARAMS, first(raw.modo) ?? '') ?? DEFAULT_MOVEMENT_MODE,
    page: Number.isInteger(page) && page >= 1 && page <= 1_000_000 ? page : 1,
    pageSize: PAGE_SIZES.find((option) => option === size) ?? MOVEMENT_DEFAULT_PAGE_SIZE,
    sort: own(MOVEMENT_SORT_PARAMS, first(raw.ordem) ?? '') ?? '',
    dir: dir === 'asc' || dir === 'desc' ? dir : DEFAULT_MOVEMENT_DIR,
  };
}

/** Endereço do relatório com os filtros (o período sempre vai); omite o resto que é padrão. */
export function movementHref(query: MovementQuery): string {
  const params = new URLSearchParams({ de: query.from, ate: query.to });
  if (query.region) params.set('regiao', query.region === MOVEMENT_NO_REGION ? NO_REGION_PARAM : query.region);
  if (query.promoterId) params.set('promotor', query.promoterId);
  if (query.userId) params.set('apostador', query.userId);
  if (query.mode !== DEFAULT_MOVEMENT_MODE) params.set('modo', MODE_PARAM_OF[query.mode]);
  if (query.sort) {
    params.set('ordem', SORT_PARAM_OF[query.sort]);
    params.set('dir', query.dir);
  }
  if (query.pageSize !== MOVEMENT_DEFAULT_PAGE_SIZE) params.set('pageSize', String(query.pageSize));
  if (query.page > 1) params.set('page', String(query.page));
  const route = query.unitFinance ? ADMIN_ROUTES.unitFinance : ADMIN_ROUTES.movementReport;
  return `${route}?${params}`;
}

/**
 * Endereço ao clicar no cabeçalho de uma coluna de valor: a mesma coluna inverte a direção; outra começa decrescente
 * (maiores primeiro). Volta para a primeira página.
 */
export function movementSortHref(query: MovementQuery, sort: MovementReportSort): string {
  const dir = query.sort === sort && query.dir === 'desc' ? 'asc' : 'desc';
  return movementHref({ ...query, sort, dir, page: 1 });
}
