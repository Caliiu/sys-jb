import type { DepositStatus, WithdrawalStatus } from '@sysjb/contracts';
import { Badge } from '@/admin/components/ui/badge';
import { cn } from '@/admin/lib/utils';
import { DEPOSIT_STATUS_LABELS, WITHDRAWAL_STATUS_LABELS } from '@/lib/admin/wallet-movements-query';

const GREEN = 'border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300';
const AMBER = 'border-transparent bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300';
const ORANGE = 'border-transparent bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300';
const SKY = 'border-transparent bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300';
const RED = 'border-transparent bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300';
const MUTED = 'border-transparent bg-muted text-muted-foreground';

const DEPOSIT_CLASSES: Record<DepositStatus, string> = {
  PAID: GREEN,
  PENDING: AMBER,
  REVIEW: ORANGE,
  EXPIRED: MUTED,
  CANCELED: MUTED,
  REJECTED: RED,
};

const WITHDRAWAL_CLASSES: Record<WithdrawalStatus, string> = {
  PAID: GREEN,
  REVIEW: ORANGE,
  QUEUED: AMBER,
  SENDING: AMBER,
  PROCESSING: SKY,
  FAILED: RED,
  REJECTED: RED,
  CANCELED: MUTED,
};

/** Situação da recarga: pago, pendente, em análise, expirado, cancelado ou recusado. */
export function DepositStatusBadge({ status }: { status: DepositStatus }) {
  return (
    <Badge variant="outline" className={cn(DEPOSIT_CLASSES[status])}>
      {DEPOSIT_STATUS_LABELS[status]}
    </Badge>
  );
}

/** Situação do saque: em análise, na fila, enviando, processando, pago, não pago, recusado ou cancelado. */
export function WithdrawalStatusBadge({ status }: { status: WithdrawalStatus }) {
  return (
    <Badge variant="outline" className={cn(WITHDRAWAL_CLASSES[status])}>
      {WITHDRAWAL_STATUS_LABELS[status]}
    </Badge>
  );
}
