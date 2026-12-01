import { drawDateOf } from '@sysjb/contracts';
import { Dashboard } from '@/admin/features/dashboard';
import { Unavailable } from '@/admin/features/errors/unavailable';
import { adminApi } from '@/lib/admin/admin-api';
import { can, requireAdmin } from '@/lib/admin/admin-context';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Início' };

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const UNIT_AUDIT_ACTIONS = ['user.unit', 'wallet.credit', 'wallet.debit'] as const;
const UNIT_AUDIT_LIMIT = 10;
const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit', timeZone: 'UTC' });

function dashboardMonths(today: string) {
  const [year, month] = today.split('-').map(Number) as [number, number, number];
  return Array.from({ length: 12 }, (_, index) => {
    const monthIndex = month - 12 + index;
    const start = new Date(Date.UTC(year, monthIndex, 1));
    return {
      from: isoDay(start),
      to: index === 11 ? today : isoDay(new Date(Date.UTC(year, monthIndex + 1, 0))),
      month: monthLabel.format(start),
    };
  });
}

export default async function Page() {
  const gate = await requireAdmin();
  if (!gate.ok) return <Unavailable message={gate.message} />;
  const { session } = gate;
  const today = drawDateOf(new Date().toISOString(), 0);
  const months = dashboardMonths(today);
  const { from, to } = months[11]!;
  const canReadTickets = can(session.operator, 'tickets.read');

  const [sales, summary, depositResult, access, changes] = await Promise.all([
    Promise.all(months.map((period) => canReadTickets ? adminApi.listTickets(session, {
      searched: true, date: period.from, to: period.to, page: 1, pageSize: 1,
      promoterId: '', userId: '', drawId: '', ticket: null,
    }) : null)),
    can(session.operator, 'operation.read') ? adminApi.operationSummary(session, { from, to, promoterId: '' }) : null,
    can(session.operator, 'users.read') ? adminApi.listDeposits(session, { from, to, status: 'PAID', page: 1, pageSize: 5 }) : null,
    can(session.operator, 'operation.read') ? adminApi.accessSummary(session) : null,
    can(session.operator, 'audit.read') ? Promise.all(UNIT_AUDIT_ACTIONS.map((action) => adminApi.listAudit(session, {
      action, page: 1, pageSize: UNIT_AUDIT_LIMIT, userId: '', period: '',
    }))) : null,
  ]);

  const currentSales = sales[11];
  const unitChanges = changes?.every((result) => result.ok)
    ? changes.flatMap((result) => result.data.items)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .slice(0, UNIT_AUDIT_LIMIT)
    : null;
  const deposits = depositResult?.ok ? {
    total: depositResult.data.total,
    items: depositResult.data.items.map(({ id, user, amountCents, paidAt }) => ({
      id, user: { displayId: user.displayId, name: user.name }, amountCents, paidAt,
    })),
  } : null;

  return (
    <Dashboard
      access={access?.ok ? access.data : null}
      unitChanges={unitChanges}
      salesCents={currentSales?.ok ? currentSales.data.totalCents : null}
      puleCount={currentSales?.ok ? currentSales.data.total : null}
      monthlySales={months.map(({ month }, index) => {
        const result = sales[index];
        return { month, salesCents: result?.ok ? result.data.totalCents : null };
      })}
      deposits={deposits}
      newUsers={summary?.ok ? summary.data.newUsers.signups : null}
    />
  );
}
