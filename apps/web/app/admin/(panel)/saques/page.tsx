import { drawDateOf } from '@sysjb/contracts';
import { redirect, unauthorized } from 'next/navigation';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { ForbiddenError } from '@/admin/features/errors/forbidden';
import { Unavailable } from '@/admin/features/errors/unavailable';
import { Withdrawals } from '@/admin/features/wallet/withdrawals';
import { adminApi } from '@/lib/admin/admin-api';
import { can, requireAdmin } from '@/lib/admin/admin-context';
import { toAdminFailure } from '@/lib/admin/admin-result';
import { walletTotalPages } from '@/lib/admin/wallet-movements-format';
import {
  withdrawalsApiQuery,
  parseWalletMovementsQuery,
  walletMovementsHref,
} from '@/lib/admin/wallet-movements-query';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Saques' };

/** Carteira > Saques: filtros e pesquisa na URL; sem período na URL, mostra os saques de hoje. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const gate = await requireAdmin();
  if (!gate.ok) return <Unavailable message={gate.message} />;
  const { session } = gate;
  const forbidden = (
    <Main>
      <ForbiddenError />
    </Main>
  );
  if (!can(session.operator, 'users.read')) return forbidden;

  const nowIso = new Date().toISOString();
  const query = parseWalletMovementsQuery('withdrawals', await searchParams, nowIso);
  const [regions, promoters, player, res] = await Promise.all([
    adminApi.listRegionOptions?.(session) ?? null,
    adminApi.listPromoterOptions(session),
    query.userId ? adminApi.getUser(session, query.userId) : null,
    adminApi.listWithdrawals(session, withdrawalsApiQuery(query)),
  ]);

  if (!res.ok) {
    const failure = toAdminFailure(res.status, res.error);
    if (failure.code === 'SESSION_INVALID') unauthorized();
    if (failure.code === 'FORBIDDEN') return forbidden;
    return (
      <Main>
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar os saques</AlertTitle>
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      </Main>
    );
  }
  // Página além do fim (ex.: o filtro mudou): leva à última página existente.
  const totalPages = walletTotalPages(res.data.total, query.pageSize);
  if (query.page > totalPages) redirect(walletMovementsHref('withdrawals', { ...query, page: totalPages }));

  return (
    <Withdrawals
      query={query}
      nowIso={nowIso}
      today={drawDateOf(nowIso, 0)}
      // Sem as opções (falha pontual), os filtros ficam só com "todos".
      promoters={promoters.ok ? promoters.data : null}
      regions={regions?.ok ? regions.data : []}
      player={player?.ok ? { id: player.data.id, displayId: player.data.displayId, name: player.data.name } : null}
      list={res.data}
      canManage={can(session.operator, 'payments.manage')}
    />
  );
}
