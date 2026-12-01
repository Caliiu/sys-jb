'use client';

import type { AdminWithdrawalListItem } from '@sysjb/contracts';
import { TriangleAlert } from 'lucide-react';
import { CopyButton } from '@/admin/components/copy-button';
import { type ReportColumn } from '@/admin/components/report-table';
import {
  WITHDRAWAL_FAILURE_REASON_LABELS,
  WITHDRAWAL_KEY_TYPE_LABELS,
  formatDocument,
  formatPixKey,
  gatewayLabel,
  withdrawalHolderName,
} from '@/lib/admin/wallet-movements-format';
import { formatBrl } from '@/lib/currency';
import { formatShortDateTime } from '@/lib/datetime';
import { UnitCell, right } from './deposits-columns';
import { TxId } from './tx-id';
import { WithdrawalStatusBadge } from './wallet-status-badge';
import { WithdrawalActions } from './withdrawal-actions';

/** Conta de destino: titular, Pix, a chave (com copiar) e o aviso quando quem recebeu não é o titular. */
function AccountCell({ item }: { item: AdminWithdrawalListItem }) {
  return (
    <div className="flex min-w-48 flex-col gap-0.5">
      <span className="font-medium uppercase">{withdrawalHolderName(item)}</span>
      {item.beneficiary && (
        <span className="text-xs text-muted-foreground tabular-nums">{formatDocument(item.beneficiary.document)}</span>
      )}
      <span className="text-xs text-muted-foreground">PIX · {WITHDRAWAL_KEY_TYPE_LABELS[item.keyType]}</span>
      <div className="flex items-center gap-1">
        <span className="text-xs break-all">{formatPixKey(item)}</span>
        <CopyButton value={item.keyValue} label="chave Pix" />
      </div>
      {item.beneficiaryMatches === false && (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
          <TriangleAlert className="size-3.5" /> Pago a outro titular
        </span>
      )}
    </div>
  );
}

const muted = (text: string) => <span className="text-xs text-muted-foreground">{text}</span>;

/** Situação e o histórico curto (falha, motivo, quem decidiu ou concluiu); as ações do Gerente quando cabem. */
function WithdrawalStatusCell({ item, canManage }: { item: AdminWithdrawalListItem; canManage: boolean }) {
  return (
    <div className="flex min-w-44 flex-col items-start gap-1">
      <WithdrawalStatusBadge status={item.status} />
      {item.failureReason && muted(WITHDRAWAL_FAILURE_REASON_LABELS[item.failureReason])}
      {item.note && muted(`Motivo: ${item.note}`)}
      {item.reviewedBy &&
        muted(
          `${item.status === 'REJECTED' ? 'Recusado' : 'Aprovado'} por ${item.reviewedBy.name}${
            item.reviewedAt ? ` em ${formatShortDateTime(item.reviewedAt)}` : ''
          }`,
        )}
      {item.resolvedBy &&
        muted(
          `Concluído à mão por ${item.resolvedBy.name}${
            item.resolvedAt ? ` em ${formatShortDateTime(item.resolvedAt)}` : ''
          }`,
        )}
      {item.status === 'SENDING' && !item.resolvable && (
        <span className="text-xs text-amber-700 dark:text-amber-400">
          Sem resposta do gateway: procurando automaticamente.
        </span>
      )}
      {canManage && item.status === 'REVIEW' && <WithdrawalActions item={item} mode="review" />}
      {canManage && item.resolvable && (
        <>
          <span className="text-xs text-amber-700 dark:text-amber-400">
            Confira no painel do gateway antes de concluir.
          </span>
          <WithdrawalActions item={item} mode="resolve" />
        </>
      )}
    </div>
  );
}

/** Colunas de Saques (mais recentes primeiro, paginados no servidor). */
export function withdrawalsColumns(canManage: boolean): ReportColumn<AdminWithdrawalListItem>[] {
  return [
    {
      id: 'createdAt',
      header: 'Data/Hora',
      cell: (item) => <span className="whitespace-nowrap tabular-nums">{formatShortDateTime(item.createdAt)}</span>,
    },
    { id: 'unit', header: 'Unidade', cell: (item) => <UnitCell user={item.user} /> },
    { id: 'account', header: 'Conta', cell: (item) => <AccountCell item={item} /> },
    { id: 'txid', header: 'TxID', cell: (item) => <TxId value={item.providerTransactionId} /> },
    { id: 'gateway', header: 'Banco', cell: (item) => gatewayLabel(item.gateway) },
    { id: 'amount', header: right('Valor'), cell: (item) => right(formatBrl(item.amountCents)) },
    // Taxa do gateway paga pela banca (nunca descontada do cliente) e o custo total do saque para a banca.
    { id: 'fee', header: right('Taxa (custo da banca)'), cell: (item) => right(formatBrl(item.feeCents)) },
    { id: 'cost', header: right('Custo total'), cell: (item) => right(formatBrl(item.costCents)) },
    { id: 'status', header: 'Status', cell: (item) => <WithdrawalStatusCell item={item} canManage={canManage} /> },
  ];
}
