import { Avatar, AvatarFallback } from '@/admin/components/ui/avatar';
import { formatBrl } from '@/lib/currency';
import { formatDateTime } from '@/lib/datetime';
import type { DashboardProps } from '..';

export function RecentSales({ deposits }: { deposits: DashboardProps['deposits'] }) {
  if (!deposits) return <p className="text-sm text-muted-foreground">Recargas indisponíveis.</p>;
  if (!deposits.items.length) {
    return <p className="text-sm text-muted-foreground">Nenhuma recarga confirmada neste mês.</p>;
  }
  return (
    <ul className="space-y-5">
      {deposits.items.map(({ id, user, amountCents, paidAt }) => (
        <li key={id} className="flex items-center gap-4">
          <Avatar className="size-9" aria-hidden>
            <AvatarFallback>{user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('')}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.displayId} | {user.name}</p>
            {paidAt && <p className="text-sm text-muted-foreground">{formatDateTime(paidAt)}</p>}
          </div>
          <span className="shrink-0 font-medium tabular-nums">{formatBrl(amountCents)}</span>
        </li>
      ))}
    </ul>
  );
}
