'use client';

import type { AdminDepositListItem } from '@sysjb/contracts';
import Link from 'next/link';
import { type ReportColumn } from '@/admin/components/report-table';
import { unitsHref } from '@/lib/admin/units';
import {
  DEPOSIT_DESTINATION_LABELS,
  DEPOSIT_REVIEW_REASON_LABELS,
  depositPayerText,
  gatewayLabel,
} from '@/lib/admin/wallet-movements-format';
import { formatBrl } from '@/lib/currency';
import { formatShortDateTime } from '@/lib/datetime';
import { maskCpfInput } from '@/lib/masks';
import { DepositReviewActions } from './deposit-review-actions';
import { TxId } from './tx-id';
import { DepositStatusBadge } from './wallet-status-badge';

export const right = (text: string) => <div className="text-end tabular-nums">{text}</div>;

/** "1020 | JOSÉ ÁVILA" com link para a unidade (abre as configurações dela em Unidades). */
export function UnitCell({ user, below }: { user: { id: string; displayId: number; name: string }; below?: string }) {
  return (
    <div className="flex flex-col">
      <Link href={unitsHref({}, user.id)} className="hover:underline">
        <span className="text-muted-foreground tabular-nums">{user.displayId}</span> |{' '}
        <span className="font-medium text-primary uppercase">{user.name}</span>
      </Link>
      {below && <span className="text-xs text-muted-foreground tabular-nums">{below}</span>}
    </div>
  );
}

/** Situação, o motivo da análise, quem pagou e quem decidiu; em análise, as ações do Gerente. */
function DepositStatusCell({ item, canManage }: { item: AdminDepositListItem; canManage: boolean }) {
  const payer = item.payerMatches === true ? null : depositPayerText(item);
  return (
    <div className="flex min-w-40 flex-col items-start gap-1">
      <DepositStatusBadge status={item.status} />
      {item.reviewReason && (
        <span className="text-xs text-muted-foreground">{DEPOSIT_REVIEW_REASON_LABELS[item.reviewReason]}</span>
      )}
      {payer && <span className="text-xs">Pagador: {payer}</span>}
      {item.reviewedBy && (
        <span className="text-xs text-muted-foreground">
          {item.status === 'REJECTED' ? 'Recusada' : 'Aprovada'} por {item.reviewedBy.name}
          {item.reviewedAt && ` em ${formatShortDateTime(item.reviewedAt)}`}
        </span>
      )}
      {canManage && item.status === 'REVIEW' && <DepositReviewActions item={item} />}
    </div>
  );
}

/** Colunas de Recargas (mais recentes primeiro, paginadas no servidor). */
export function depositsColumns(canManage: boolean): ReportColumn<AdminDepositListItem>[] {
  return [
    {
      id: 'createdAt',
      header: 'Data/Hora',
      cell: (item) => <span className="whitespace-nowrap tabular-nums">{formatShortDateTime(item.createdAt)}</span>,
    },
    {
      id: 'unit',
      header: 'Unidade',
      cell: (item) => <UnitCell user={item.user} below={maskCpfInput(item.user.document)} />,
    },
    { id: 'amount', header: right('Valor'), cell: (item) => right(formatBrl(item.amountCents)) },
    { id: 'txid', header: 'TxID', cell: (item) => <TxId value={item.providerTransactionId} /> },
    { id: 'destination', header: 'Origem', cell: (item) => DEPOSIT_DESTINATION_LABELS[item.destination] },
    { id: 'gateway', header: 'Gateway', cell: (item) => gatewayLabel(item.gateway) },
    { id: 'status', header: 'Status', cell: (item) => <DepositStatusCell item={item} canManage={canManage} /> },
  ];
}
