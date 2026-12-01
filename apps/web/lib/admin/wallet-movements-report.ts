import type {
  AdminDepositList,
  AdminDepositListItem,
  AdminWithdrawalList,
  AdminWithdrawalListItem,
} from '@sysjb/contracts';
import { formatBrl, formatCents } from '../currency';
import { formatDateTime, formatShortDateTime } from '../datetime';
import { maskCpfInput } from '../masks';
import type { TablePdfColumn, TablePdfInput } from './table-pdf';
import { csvCell } from './users-csv';
import {
  DEPOSIT_DESTINATION_LABELS,
  DEPOSIT_REVIEW_REASON_LABELS,
  WALLET_TITLES,
  WITHDRAWAL_FAILURE_REASON_LABELS,
  WITHDRAWAL_KEY_TYPE_LABELS,
  type WalletFilterLabels,
  formatDocument,
  formatPixKey,
  gatewayLabel,
  walletFilterParts,
  walletUnitText,
  withdrawalHolderName,
} from './wallet-movements-format';
import { DEPOSIT_STATUS_LABELS, WITHDRAWAL_STATUS_LABELS, type WalletMovementsQuery } from './wallet-movements-query';

/** Máximo de linhas no PDF e no CSV (páginas de 100 da API); passando disso, o PDF avisa que mostra só as primeiras. */
export const WALLET_PDF_MAX_ROWS = 5000;
export const WALLET_CSV_MAX_ROWS = 10_000;

/** CSV no padrão das planilhas em português: ";" separa colunas, CRLF entre linhas e BOM UTF-8 (acentos no Excel). */
const toCsv = (rows: string[][]) => `﻿${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`;

const orEmpty = (value: string | null | undefined) => value ?? '';

// ---------------------------------------------------------------------------
// Recargas
// ---------------------------------------------------------------------------

const DEPOSITS_CSV_HEADER = [
  'ID',
  'Data/Hora',
  'Pago em',
  'Unidade ID',
  'Unidade',
  'CPF',
  'Valor',
  'TxID',
  'Origem',
  'Gateway',
  'Status',
  'Motivo da análise',
  'Pagador',
  'CPF/CNPJ do pagador',
  'Analisado por',
];

/** CSV das recargas (valores em reais sem "R$", para somar na planilha). */
export function depositsCsv(items: AdminDepositListItem[]): string {
  const rows = items.map((item) => [
    item.id,
    formatDateTime(item.createdAt),
    item.paidAt ? formatDateTime(item.paidAt) : '',
    String(item.user.displayId),
    item.user.name,
    maskCpfInput(item.user.document),
    formatCents(item.amountCents),
    orEmpty(item.providerTransactionId),
    DEPOSIT_DESTINATION_LABELS[item.destination],
    gatewayLabel(item.gateway),
    DEPOSIT_STATUS_LABELS[item.status],
    item.reviewReason ? DEPOSIT_REVIEW_REASON_LABELS[item.reviewReason] : '',
    orEmpty(item.payer?.name),
    item.payer ? formatDocument(item.payer.document) : '',
    orEmpty(item.reviewedBy?.name),
  ]);
  return toCsv([DEPOSITS_CSV_HEADER, ...rows]);
}

export const DEPOSITS_PDF_COLUMNS: TablePdfColumn[] = [
  { header: 'Data/Hora', width: 70 },
  { header: 'Unidade', width: 170 },
  { header: 'CPF', width: 80 },
  { header: 'Valor', width: 70, align: 'right' },
  { header: 'TxID', width: 150 },
  { header: 'Origem', width: 60 },
  { header: 'Gateway', width: 70 },
  { header: 'Status', width: 116 },
];

/** Células de uma recarga, na ordem de DEPOSITS_PDF_COLUMNS. */
export const depositPdfRow = (item: AdminDepositListItem): string[] => [
  formatShortDateTime(item.createdAt),
  walletUnitText(item.user),
  maskCpfInput(item.user.document),
  formatBrl(item.amountCents),
  item.providerTransactionId ?? '—',
  DEPOSIT_DESTINATION_LABELS[item.destination],
  gatewayLabel(item.gateway),
  DEPOSIT_STATUS_LABELS[item.status],
];

/** O que os dois PDFs têm em comum: banca, filtros (com os nomes) e quando foi gerado. */
export interface WalletPdfBase {
  tenantName: string;
  query: Pick<WalletMovementsQuery, 'from' | 'to' | 'status' | 'search' | 'userId' | 'promoterId'>;
  labels: WalletFilterLabels;
  /** "09/10/2026 14:30" */
  generatedAt: string;
}

/** Linhas de cabeçalho comuns: banca e filtros em duas linhas (numa só, passariam da largura da página). */
function headerLines(kind: 'deposits' | 'withdrawals', data: WalletPdfBase): string[] {
  const [period, unit, promoter, status, search] = walletFilterParts(kind, data.query, data.labels);
  return [data.tenantName, `${period} · ${unit} · ${promoter}`, [status, search].filter(Boolean).join(' · ')];
}

const shownLine = (shown: number, total: number) =>
  total > shown ? [`Mostrando as primeiras ${shown} de ${total} linhas (mais recentes).`] : [];

/** Conteúdo do PDF de Recargas: os mesmos filtros, colunas e o total pago da tela. */
export function depositsPdfContent(
  data: WalletPdfBase & {
    /** Contagem e total pago do filtro inteiro (da primeira página da API). */
    totals: Pick<AdminDepositList, 'total' | 'paidTotalCents'>;
    /** Linhas buscadas (até WALLET_PDF_MAX_ROWS). */
    items: AdminDepositListItem[];
  },
): TablePdfInput {
  const { totals } = data;
  const rows = data.items.map(depositPdfRow);
  if (rows.length > 0) rows.push(['TOTAL PAGO', '', '', formatBrl(totals.paidTotalCents), '', '', '', '']);
  return {
    title: WALLET_TITLES.deposits,
    lines: [
      ...headerLines('deposits', data),
      `Recargas: ${totals.total} · Total pago: ${formatBrl(totals.paidTotalCents)}`,
      ...shownLine(data.items.length, totals.total),
    ],
    columns: DEPOSITS_PDF_COLUMNS,
    rows,
    emptyText: 'Nenhuma recarga no período com esses filtros.',
    footer: `Gerado em ${data.generatedAt}`,
  };
}

// ---------------------------------------------------------------------------
// Saques
// ---------------------------------------------------------------------------

const WITHDRAWALS_CSV_HEADER = [
  'ID',
  'Data/Hora',
  'Pago em',
  'Unidade ID',
  'Unidade',
  'Titular',
  'CPF/CNPJ do titular',
  'Tipo da chave',
  'Chave Pix',
  'TxID',
  'Banco',
  'Valor',
  'Taxa (custo da banca)',
  'Custo total',
  'Dos prêmios de Loterias',
  'Dos prêmios de Cassino',
  'Status',
  'Falha',
  'Motivo da recusa',
  'Analisado por',
  'Concluído por',
];

/** CSV dos saques (valores em reais sem "R$", para somar na planilha). */
export function withdrawalsCsv(items: AdminWithdrawalListItem[]): string {
  const rows = items.map((item) => [
    item.id,
    formatDateTime(item.createdAt),
    item.paidAt ? formatDateTime(item.paidAt) : '',
    String(item.user.displayId),
    item.user.name,
    withdrawalHolderName(item),
    item.beneficiary ? formatDocument(item.beneficiary.document) : '',
    WITHDRAWAL_KEY_TYPE_LABELS[item.keyType],
    formatPixKey(item),
    orEmpty(item.providerTransactionId),
    item.gateway ? gatewayLabel(item.gateway) : '',
    formatCents(item.amountCents),
    formatCents(item.feeCents),
    formatCents(item.costCents),
    formatCents(item.fromPrizesJbCents),
    formatCents(item.fromPrizesGamesCents),
    WITHDRAWAL_STATUS_LABELS[item.status],
    item.failureReason ? WITHDRAWAL_FAILURE_REASON_LABELS[item.failureReason] : '',
    orEmpty(item.note),
    orEmpty(item.reviewedBy?.name),
    orEmpty(item.resolvedBy?.name),
  ]);
  return toCsv([WITHDRAWALS_CSV_HEADER, ...rows]);
}

export const WITHDRAWALS_PDF_COLUMNS: TablePdfColumn[] = [
  { header: 'Data/Hora', width: 66 },
  { header: 'Unidade', width: 130 },
  { header: 'Conta', width: 170 },
  { header: 'TxID', width: 110 },
  { header: 'Banco', width: 56 },
  { header: 'Valor', width: 62, align: 'right' },
  { header: 'Taxa (custo da banca)', width: 56, align: 'right' },
  { header: 'Custo total', width: 56, align: 'right' },
  { header: 'Status', width: 80 },
];

/** Células de um saque, na ordem de WITHDRAWALS_PDF_COLUMNS. */
export const withdrawalPdfRow = (item: AdminWithdrawalListItem): string[] => [
  formatShortDateTime(item.createdAt),
  walletUnitText(item.user),
  `${withdrawalHolderName(item)} · ${WITHDRAWAL_KEY_TYPE_LABELS[item.keyType]} ${formatPixKey(item)}`,
  item.providerTransactionId ?? '—',
  gatewayLabel(item.gateway),
  formatBrl(item.amountCents),
  formatBrl(item.feeCents),
  formatBrl(item.costCents),
  WITHDRAWAL_STATUS_LABELS[item.status],
];

/** Conteúdo do PDF de Saques: os mesmos filtros, colunas e os totais pagos da tela. */
export function withdrawalsPdfContent(
  data: WalletPdfBase & {
    /** Contagem e totais pagos do filtro inteiro (da primeira página da API). */
    totals: Pick<AdminWithdrawalList, 'total' | 'paidTotalCents' | 'paidFeesCents' | 'paidCostCents'>;
    /** Linhas buscadas (até WALLET_PDF_MAX_ROWS). */
    items: AdminWithdrawalListItem[];
  },
): TablePdfInput {
  const { totals } = data;
  const rows = data.items.map(withdrawalPdfRow);
  if (rows.length > 0) {
    rows.push([
      'TOTAL PAGO',
      '',
      '',
      '',
      '',
      formatBrl(totals.paidTotalCents),
      formatBrl(totals.paidFeesCents),
      formatBrl(totals.paidCostCents),
      '',
    ]);
  }
  return {
    title: WALLET_TITLES.withdrawals,
    lines: [
      ...headerLines('withdrawals', data),
      `Saques: ${totals.total} · Pagos: valor ${formatBrl(totals.paidTotalCents)} · taxa (custo da banca) ${formatBrl(
        totals.paidFeesCents,
      )} · custo total ${formatBrl(totals.paidCostCents)}`,
      ...shownLine(data.items.length, totals.total),
    ],
    columns: WITHDRAWALS_PDF_COLUMNS,
    rows,
    emptyText: 'Nenhum saque no período com esses filtros.',
    footer: `Gerado em ${data.generatedAt}`,
  };
}
