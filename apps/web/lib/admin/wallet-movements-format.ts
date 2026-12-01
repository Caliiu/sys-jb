import {
  type AdminDepositListItem,
  type AdminWithdrawalListItem,
  type DepositDestination,
  type DepositReviewReason,
  PAYMENT_GATEWAY_INFO,
  type PaymentGatewayId,
  type WithdrawalFailureReason,
  type WithdrawalKeyType,
} from '@sysjb/contracts';
import { maskCpfInput, maskPhoneInput } from '../masks';
import { ADMIN_ROUTES } from './admin-routes';
import { periodText } from './prizes-format';
import {
  WALLET_MOVEMENTS,
  type WalletMovementKind,
  type WalletMovementsQuery,
  walletMovementsHref,
} from './wallet-movements-query';

/** Nome das telas no menu e nos títulos (a de depósitos se chama Recargas para o operador). */
export const WALLET_TITLES: Readonly<Record<WalletMovementKind, string>> = {
  deposits: 'Recargas',
  withdrawals: 'Saques',
};

export const DEPOSIT_DESTINATION_LABELS: Readonly<Record<DepositDestination, string>> = {
  LOTTERIES: 'Loterias',
  GAMES: 'Games',
};

export const DEPOSIT_REVIEW_REASON_LABELS: Readonly<Record<DepositReviewReason, string>> = {
  PAYER_MISMATCH: 'Pagador diferente do titular',
  PAYER_UNKNOWN: 'Pagador desconhecido (o gateway não informou)',
};

export const WITHDRAWAL_FAILURE_REASON_LABELS: Readonly<Record<WithdrawalFailureReason, string>> = {
  GATEWAY_REJECTED: 'O gateway recusou o envio',
  GATEWAY_AUTH: 'Credencial do gateway recusada (confira Configurações > Pagamentos)',
  NO_GATEWAY: 'Sem gateway ativo no envio',
  GATEWAY_FAILED: 'O gateway não conseguiu pagar',
  MANUAL_NOT_PAID: 'Concluído à mão: não pago',
};

export const WITHDRAWAL_KEY_TYPE_LABELS: Readonly<Record<WithdrawalKeyType, string>> = {
  CPF: 'CPF',
  EMAIL: 'E-mail',
  PHONE: 'Celular',
  RANDOM: 'Chave aleatória',
};

/** CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00), a partir dos dígitos. */
export const formatDocument = (digits: string) =>
  digits.length === 14
    ? `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`
    : maskCpfInput(digits);

/** Chave Pix como o operador lê: CPF e celular com máscara. */
export const formatPixKey = (item: Pick<AdminWithdrawalListItem, 'keyType' | 'keyValue'>) =>
  item.keyType === 'CPF'
    ? maskCpfInput(item.keyValue)
    : item.keyType === 'PHONE'
      ? maskPhoneInput(item.keyValue)
      : item.keyValue;

/** "1020 | JOSÉ ÁVILA" (como na lista de unidades). */
export const walletUnitText = (user: { displayId: number; name: string }) =>
  `${user.displayId} | ${user.name.toUpperCase()}`;

/** "MisticPay" (saque ainda sem gateway: "—"). */
export const gatewayLabel = (gateway: PaymentGatewayId | null) => (gateway ? PAYMENT_GATEWAY_INFO[gateway].label : '—');

/** Titular da conta de destino do saque: quem recebeu (segundo o gateway) ou o próprio apostador. */
export const withdrawalHolderName = (item: Pick<AdminWithdrawalListItem, 'beneficiary' | 'user'>) =>
  item.beneficiary?.name ?? item.user.name;

/** Quem pagou a recarga, quando o perfil pode ver ("Nome · 000.000.000-00"); null se não informado. */
export const depositPayerText = (item: Pick<AdminDepositListItem, 'payer'>) =>
  item.payer
    ? [item.payer.name, formatDocument(item.payer.document)].filter((part): part is string => Boolean(part)).join(' · ')
    : null;

/** Total de páginas da lista (a API devolve só o total de linhas). */
export const walletTotalPages = (total: number, pageSize: number) => Math.max(1, Math.ceil(total / pageSize));

/** Link do PDF ou do CSV: os mesmos filtros e a busca, sem a paginação (leva todas as páginas). */
export function walletExportHref(kind: WalletMovementKind, query: WalletMovementsQuery, format: 'pdf' | 'csv'): string {
  const params = new URL(walletMovementsHref(kind, { ...query, page: 1 }), 'http://x').searchParams;
  params.delete('pageSize');
  const routes = {
    deposits: { pdf: ADMIN_ROUTES.depositsPdf, csv: ADMIN_ROUTES.depositsCsv },
    withdrawals: { pdf: ADMIN_ROUTES.withdrawalsPdf, csv: ADMIN_ROUTES.withdrawalsCsv },
  } as const;
  return `${routes[kind][format]}?${params}`;
}

/** Nome do status da URL ("pago" -> "Pago"); '' = todos. */
export const walletStatusText = (kind: WalletMovementKind, status: string) =>
  WALLET_MOVEMENTS[kind].statuses.find((option) => option.param === status)?.label ?? 'Todos';

/** Nomes dos filtros escolhidos (null = todos; sem o nome carregado, "filtrado"). */
export interface WalletFilterLabels {
  promoterLabel: string | null;
  playerLabel: string | null;
}

/** Filtros por extenso, para a impressão e o PDF. */
export function walletFilterParts(
  kind: WalletMovementKind,
  query: Pick<WalletMovementsQuery, 'from' | 'to' | 'status' | 'search' | 'userId' | 'promoterId'>,
  labels: WalletFilterLabels,
): string[] {
  const parts = [
    `Período: ${periodText(query.from, query.to)}`,
    `Unidade: ${query.userId ? (labels.playerLabel ?? 'Unidade filtrada') : 'Todas'}`,
    `Promotor: ${query.promoterId ? (labels.promoterLabel ?? 'Promotor filtrado') : 'Todos'}`,
    `Status: ${walletStatusText(kind, query.status)}`,
  ];
  if (query.search) parts.push(`Pesquisa: "${query.search}"`);
  return parts;
}
