import { parseAdminRegion, MOVEMENT_NO_REGION } from '@sysjb/contracts';
import {
  type AdminPromoterOption,
  type AdminUnitSettings,
  type UserStatus,
  BRAZILIAN_UFS,
  type BrazilianUf,
  MAX_DAILY_LIMIT_CENTS,
  type UpdateUnitSettingsRequest,
} from '@sysjb/contracts';
import { formatBrl } from '../currency';
import { ADMIN_ROUTES } from './admin-routes';
import { commissionInputValue, parseReferralRate } from './commission';
import { DEFAULT_PAGE_SIZE, parsePageSize } from './page-size';
import type { UsersQuery } from './users-query';

const SEARCH_MAX = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Situação na lista de Unidades (`?situacao=`); sem o parâmetro = só as ativas. */
export const UNIT_SITUATIONS = ['ativas', 'bloqueadas', 'todas'] as const;
export type UnitSituation = (typeof UNIT_SITUATIONS)[number];
export const DEFAULT_UNIT_SITUATION: UnitSituation = 'ativas';
export const UNIT_SITUATION_LABELS: Record<UnitSituation, string> = {
  ativas: 'Ativas',
  bloqueadas: 'Bloqueadas',
  todas: 'Todas',
};
const SITUATION_STATUS: Record<UnitSituation, UserStatus | ''> = { ativas: 'ACTIVE', bloqueadas: 'BLOCKED', todas: '' };

/** Lista de Unidades: a mesma lista de usuários da API, com busca, situação, promotor e paginação. */
export interface UnitsQuery {
  page: number;
  pageSize: number;
  search: string;
  situation: UnitSituation;
  /** Só as unidades indicadas por este promotor; '' = todos. */
  region?: string;
  userId?: string;
  promoterId: string;
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Lê a query da URL com tolerância: valor inválido vira o padrão, nunca erro (a URL é digitável). */
export function parseUnitsQuery(raw: Record<string, string | string[] | undefined>): UnitsQuery {
  const page = Number(first(raw.page));
  const situation = first(raw.situacao);
  const promoterId = first(raw.promotor) ?? '';
  return {
    page: Number.isInteger(page) && page >= 1 && page <= 1_000_000 ? page : 1,
    pageSize: parsePageSize(raw.pageSize),
    search: (first(raw.search) ?? '').trim().slice(0, SEARCH_MAX),
    situation: UNIT_SITUATIONS.find((s) => s === situation) ?? DEFAULT_UNIT_SITUATION,
    ...(first(raw.regiao) ? { region: first(raw.regiao) === MOVEMENT_NO_REGION ? MOVEMENT_NO_REGION : parseAdminRegion(first(raw.regiao) ?? '') ?? '' } : {}),
    ...(parseUnitKey(raw.apostador) ? { userId: parseUnitKey(raw.apostador)! } : {}),
    promoterId: UUID.test(promoterId) ? promoterId.toLowerCase() : '',
  };
}

/** Unidade aberta na gaveta (?unidade=<id>); null se ausente ou inválida. */
export function parseUnitKey(raw: string | string[] | undefined): string | null {
  const value = first(raw) ?? '';
  return UUID.test(value) ? value.toLowerCase() : null;
}

/** A consulta da API de usuários para a lista de Unidades (a situação vira o status do usuário). */
export const unitsApiQuery = ({ situation, ...query }: UnitsQuery): UsersQuery => ({
  ...query,
  status: SITUATION_STATUS[situation],
});

/** Endereço da lista (omite o que é padrão) e, com `unitId`, a gaveta da unidade aberta. */
export function unitsHref(query: Partial<UnitsQuery>, unitId?: string | null): string {
  const params = new URLSearchParams();
  if (query.search) params.set('search', query.search);
  if (query.situation && query.situation !== DEFAULT_UNIT_SITUATION) params.set('situacao', query.situation);
  if (query.userId) params.set('apostador', query.userId);
  if (query.region) params.set('regiao', query.region);
  if (query.promoterId) params.set('promotor', query.promoterId);
  if (query.pageSize && query.pageSize !== DEFAULT_PAGE_SIZE) params.set('pageSize', String(query.pageSize));
  if (query.page && query.page > 1) params.set('page', String(query.page));
  if (unitId) params.set('unidade', unitId);
  const qs = params.toString();
  return qs ? `${ADMIN_ROUTES.units}?${qs}` : ADMIN_ROUTES.units;
}

/** Link do PDF: os mesmos filtros da lista, sem a paginação (o PDF leva todas as páginas). */
export function unitsPdfHref(query: UnitsQuery): string {
  const params = new URL(unitsHref({ ...query, page: 1 }), 'http://localhost').searchParams;
  params.delete('pageSize');
  const qs = params.toString();
  return qs ? `${ADMIN_ROUTES.unitsPdf}?${qs}` : ADMIN_ROUTES.unitsPdf;
}

/** "7 · Promotor" do filtro; "Promotor filtrado" se não veio nas opções; null = todos. */
export function unitsPromoterLabel(promoterId: string, promoters: AdminPromoterOption[] | null): string | null {
  if (!promoterId) return null;
  const promoter = promoters?.find((p) => p.id === promoterId);
  return promoter ? `${promoter.displayId} · ${promoter.name}` : 'Promotor filtrado';
}

/** Filtros em texto (impressão e PDF): busca (se houver), situação e promotor. */
export function unitsFilterParts(query: UnitsQuery, promoterLabel: string | null): string[] {
  return [
    ...(query.search ? [`Busca: ${query.search}`] : []),
    `Situação: ${UNIT_SITUATION_LABELS[query.situation]}`,
    `Promotor: ${promoterLabel ?? 'Todos os promotores'}`,
  ];
}

export const isBrazilianUf = (value: string): value is BrazilianUf =>
  (BRAZILIAN_UFS as readonly string[]).includes(value);

/** Tabela própria da unidade; null = segue a padrão da banca. */
export const unitQuoteTableId = (settings: AdminUnitSettings): string | null =>
  settings.quoteTable.own ? settings.quoteTable.id : null;

/** "R$ 500,00" ou "Sem limite" (desligado; o valor pode continuar gravado para quando religar). */
export const dailyLimitText = (settings: Pick<AdminUnitSettings, 'dailyLimitEnabled' | 'dailyLimitCents'>) =>
  settings.dailyLimitEnabled && settings.dailyLimitCents !== null ? formatBrl(settings.dailyLimitCents) : 'Sem limite';

export const UNIT_COMMISSION_HELP = 'Entre 0% e 100%, com até 2 casas decimais (0% = sem comissão).';

/** Campos do formulário da unidade, como a tela edita (comissão em texto, limite em centavos). */
export interface UnitSettingsForm {
  region: string | null;
  commission: string;
  quoteTableId: string | null;
  giftMilharEnabled: boolean;
  retainPrizes: boolean;
  dailyLimitEnabled: boolean;
  dailyLimitCents: number | null;
}

export function unitSettingsForm(settings: AdminUnitSettings): UnitSettingsForm {
  return {
    region: settings.region,
    commission: commissionInputValue(settings.unitCommissionBps),
    quoteTableId: unitQuoteTableId(settings),
    giftMilharEnabled: settings.giftMilharEnabled,
    retainPrizes: settings.retainPrizes,
    dailyLimitEnabled: settings.dailyLimitEnabled,
    dailyLimitCents: settings.dailyLimitCents,
  };
}

export type UnitSettingsPatch =
  { ok: true; patch: UpdateUnitSettingsRequest } | { ok: false; fieldErrors: Record<string, string> };

/**
 * Só o que mudou (a API exige pelo menos um campo). O valor do limite só vai com o limite ligado: desligado, o gravado
 * fica para quando religar.
 */
export function unitSettingsPatch(settings: AdminUnitSettings, form: UnitSettingsForm): UnitSettingsPatch {
  const fieldErrors: Record<string, string> = {};
  const patch: UpdateUnitSettingsRequest = {};

  if (form.region !== settings.region) patch.region = form.region;

  const bps = parseReferralRate(form.commission);
  if (bps === null) fieldErrors.unitCommissionBps = UNIT_COMMISSION_HELP;
  else if (bps !== settings.unitCommissionBps) patch.unitCommissionBps = bps;

  if (form.quoteTableId !== unitQuoteTableId(settings)) patch.quoteTableId = form.quoteTableId;
  if (form.giftMilharEnabled !== settings.giftMilharEnabled) patch.giftMilharEnabled = form.giftMilharEnabled;
  if (form.retainPrizes !== settings.retainPrizes) patch.retainPrizes = form.retainPrizes;
  if (form.dailyLimitEnabled !== settings.dailyLimitEnabled) patch.dailyLimitEnabled = form.dailyLimitEnabled;

  if (form.dailyLimitEnabled) {
    const cents = form.dailyLimitCents;
    if (!cents) fieldErrors.dailyLimitCents = 'Informe o limite diário para ligá-lo.';
    else if (cents > MAX_DAILY_LIMIT_CENTS) {
      fieldErrors.dailyLimitCents = `O limite vai até ${formatBrl(MAX_DAILY_LIMIT_CENTS)}.`;
    } else if (cents !== settings.dailyLimitCents) patch.dailyLimitCents = cents;
  }

  return Object.keys(fieldErrors).length > 0 ? { ok: false, fieldErrors } : { ok: true, patch };
}
