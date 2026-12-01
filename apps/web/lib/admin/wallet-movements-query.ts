import { parseAdminRegion, MOVEMENT_NO_REGION } from '@sysjb/contracts';
import { type DepositStatus, OPERATION_SUMMARY_MAX_DAYS, type WithdrawalStatus, drawDateOf } from '@sysjb/contracts';
import { ADMIN_ROUTES } from './admin-routes';
import { parsePageSize } from './page-size';
import { isValidPeriod } from './period';

/** Carteira > Depósitos e Carteira > Saques: as mesmas telas de filtro, cada uma com os seus status (da API). */
export type WalletMovementKind = 'deposits' | 'withdrawals';

interface StatusOption {
  /** Valor na URL (em português). */
  param: string;
  label: string;
}

/** Situação do depósito na URL (em português) -> na API. */
export const DEPOSIT_STATUS_PARAMS: Readonly<Record<string, DepositStatus>> = {
  pendente: 'PENDING',
  'em-analise': 'REVIEW',
  pago: 'PAID',
  expirado: 'EXPIRED',
  cancelado: 'CANCELED',
  recusado: 'REJECTED',
};

export const DEPOSIT_STATUS_LABELS: Readonly<Record<DepositStatus, string>> = {
  PENDING: 'Pendente',
  REVIEW: 'Em análise',
  PAID: 'Pago',
  EXPIRED: 'Expirado',
  CANCELED: 'Cancelado',
  REJECTED: 'Recusado',
};

/** Situação do saque na URL (em português) -> na API. */
export const WITHDRAWAL_STATUS_PARAMS: Readonly<Record<string, WithdrawalStatus>> = {
  'em-analise': 'REVIEW',
  'na-fila': 'QUEUED',
  enviando: 'SENDING',
  processando: 'PROCESSING',
  pago: 'PAID',
  'nao-pago': 'FAILED',
  recusado: 'REJECTED',
  cancelado: 'CANCELED',
};

export const WITHDRAWAL_STATUS_LABELS: Readonly<Record<WithdrawalStatus, string>> = {
  REVIEW: 'Em análise',
  QUEUED: 'Na fila',
  SENDING: 'Enviando',
  PROCESSING: 'Processando',
  PAID: 'Pago',
  FAILED: 'Não pago',
  REJECTED: 'Recusado',
  CANCELED: 'Cancelado',
};

export interface WalletMovementConfig {
  title: string;
  href: string;
  /** "depósito" / "saque", para as mensagens. */
  noun: string;
  statuses: readonly StatusOption[];
  /** Colunas da lista. */
  columns: readonly string[];
}

export const WALLET_MOVEMENTS: Readonly<Record<WalletMovementKind, WalletMovementConfig>> = {
  deposits: {
    title: 'Depósitos',
    href: ADMIN_ROUTES.deposits,
    noun: 'depósito',
    statuses: [
      { param: 'pendente', label: 'Pendente' },
      { param: 'em-analise', label: 'Em análise' },
      { param: 'pago', label: 'Pago' },
      { param: 'expirado', label: 'Expirado' },
      { param: 'cancelado', label: 'Cancelado' },
      { param: 'recusado', label: 'Recusado' },
    ],
    columns: ['Data/Hora', 'Apostador', 'Pagador', 'Destino', 'Gateway', 'Valor', 'Status'],
  },
  withdrawals: {
    title: 'Saques',
    href: ADMIN_ROUTES.withdrawals,
    noun: 'saque',
    statuses: Object.entries(WITHDRAWAL_STATUS_PARAMS).map(([param, status]) => ({
      param,
      label: WITHDRAWAL_STATUS_LABELS[status],
    })),
    columns: ['Data/Hora', 'Apostador', 'Chave Pix', 'Origem', 'Valor', 'Status'],
  },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Busca de até 100 caracteres (o mesmo teto da API). */
export const WALLET_SEARCH_MAX = 100;

export interface WalletMovementsQuery {
  /** Houve pesquisa (a tela só mostra resultados depois de Pesquisar). */
  searched: boolean;
  /** Período (YYYY-MM-DD, Brasília), inclusivo; padrão: hoje. */
  from: string;
  to: string;
  /** '' = todos. */
  userId: string;
  region?: string;
  promoterId: string;
  /** Status da lista do tipo; '' = todos. */
  status: string;
  /** Busca: TxID do gateway (exato ou começo), nome ou ID do apostador; '' = sem busca. */
  search: string;
  page: number;
  pageSize: number;
}

/** Filtros no formato da API de depósitos. */
export interface DepositsApiQuery {
  from: string;
  to: string;
  page: number;
  pageSize: number;
  userId?: string;
  region?: string;
  promoterId?: string;
  status?: DepositStatus;
  search?: string;
}

/** Filtros no formato da API de saques. */
export interface WithdrawalsApiQuery extends Omit<DepositsApiQuery, 'status'> {
  status?: WithdrawalStatus;
}

export function withdrawalsApiQuery(query: WalletMovementsQuery): WithdrawalsApiQuery {
  return {
    from: query.from,
    to: query.to,
    page: query.page,
    pageSize: query.pageSize,
    ...(query.userId ? { userId: query.userId } : {}),
    ...(query.region ? { region: query.region } : {}),
    ...(query.promoterId ? { promoterId: query.promoterId } : {}),
    ...(query.status ? { status: WITHDRAWAL_STATUS_PARAMS[query.status] } : {}),
    ...(query.search ? { search: query.search } : {}),
  };
}

export function depositsApiQuery(query: WalletMovementsQuery): DepositsApiQuery {
  return {
    from: query.from,
    to: query.to,
    page: query.page,
    pageSize: query.pageSize,
    ...(query.userId ? { userId: query.userId } : {}),
    ...(query.region ? { region: query.region } : {}),
    ...(query.promoterId ? { promoterId: query.promoterId } : {}),
    ...(query.status ? { status: DEPOSIT_STATUS_PARAMS[query.status] } : {}),
    ...(query.search ? { search: query.search } : {}),
  };
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const uuidOf = (value: string | string[] | undefined) => {
  const id = first(value) ?? '';
  return UUID.test(id) ? id.toLowerCase() : '';
};

/** Filtros da URL com tolerância: valor inválido vira o padrão, nunca erro (a URL é digitável). */
export function parseWalletMovementsQuery(
  kind: WalletMovementKind,
  raw: Record<string, string | string[] | undefined>,
  nowIso: string,
): WalletMovementsQuery {
  const today = drawDateOf(nowIso, 0);
  const from = first(raw.de) ?? '';
  const to = first(raw.ate) ?? '';
  const valid = isValidPeriod(nowIso, from, to, OPERATION_SUMMARY_MAX_DAYS);
  const status = first(raw.status) ?? '';
  const page = Number(first(raw.page));
  return {
    searched: valid,
    from: valid ? from : today,
    to: valid ? to : today,
    userId: uuidOf(raw.apostador),
    ...(first(raw.regiao) ? { region: first(raw.regiao) === MOVEMENT_NO_REGION ? MOVEMENT_NO_REGION : parseAdminRegion(first(raw.regiao) ?? '') ?? '' } : {}),
    promoterId: uuidOf(raw.promotor),
    status: WALLET_MOVEMENTS[kind].statuses.some((option) => option.param === status) ? status : '',
    search: (first(raw.search) ?? '').trim().slice(0, WALLET_SEARCH_MAX),
    page: Number.isInteger(page) && page >= 1 && page <= 1_000_000 ? page : 1,
    pageSize: parsePageSize(raw.pageSize),
  };
}

/** Endereço da lista com os filtros (o período sempre vai: é ele que marca "pesquisado"); omite o que é padrão. */
export function walletMovementsHref(
  kind: WalletMovementKind,
  query: Omit<WalletMovementsQuery, 'searched' | 'page' | 'pageSize' | 'search'> & {
    page?: number;
    pageSize?: number;
    search?: string;
  },
): string {
  const params = new URLSearchParams({ de: query.from, ate: query.to });
  if (query.userId) params.set('apostador', query.userId);
  if (query.status) params.set('status', query.status);
  if (query.search) params.set('search', query.search);
  if (query.region) params.set('regiao', query.region);
  if (query.promoterId) params.set('promotor', query.promoterId);
  if (query.page && query.page > 1) params.set('page', String(query.page));
  if (query.pageSize && query.pageSize !== parsePageSize(undefined)) params.set('pageSize', String(query.pageSize));
  return `${WALLET_MOVEMENTS[kind].href}?${params}`;
}
