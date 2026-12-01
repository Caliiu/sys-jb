import { drawDateOf } from '@sysjb/contracts';
import { redirect, unauthorized } from 'next/navigation';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { ForbiddenError } from '@/admin/features/errors/forbidden';
import { Unavailable } from '@/admin/features/errors/unavailable';
import { Movement } from '@/admin/features/movement';
import { adminApi } from '@/lib/admin/admin-api';
import { can, requireAdmin } from '@/lib/admin/admin-context';
import { toAdminFailure } from '@/lib/admin/admin-result';
import { movementHref, parseMovementQuery } from '@/lib/admin/movement-query';

export async function MovementPage({
  searchParams,
  unitFinance = false,
}: {
  unitFinance?: boolean;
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
  if (!can(session.operator, 'operation.read')) return forbidden;

  const nowIso = new Date().toISOString();
  const parsed = parseMovementQuery(await searchParams, nowIso);
  const query = unitFinance ? { ...parsed, mode: 'analytic' as const, unitFinance } : parsed;
  const [res, regions, promoters, player] = await Promise.all([
    adminApi.movementReport(session, query),
    adminApi.listRegionOptions?.(session) ?? null,
    adminApi.listPromoterOptions?.(session) ?? null,
    query.userId ? adminApi.getUser(session, query.userId) : null,
  ]);

  if (!res.ok) {
    const failure = toAdminFailure(res.status, res.error);
    if (failure.code === 'SESSION_INVALID') unauthorized();
    if (failure.code === 'FORBIDDEN') return forbidden;
    return (
      <Main>
        <Alert variant="destructive">
          <AlertTitle>{unitFinance ? 'Não foi possível carregar o financeiro das unidades' : 'Não foi possível carregar o movimento geral'}</AlertTitle>
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      </Main>
    );
  }
  // Página além do fim (ex.: o filtro mudou): leva à última página existente.
  if (query.page > Math.max(1, res.data.totalPages)) {
    redirect(movementHref({ ...query, page: res.data.totalPages }));
  }

  return <Movement query={query} nowIso={nowIso} today={drawDateOf(nowIso, 0)} report={res.data}
    regions={regions?.ok ? regions.data : []} promoters={promoters?.ok ? promoters.data : []}
    player={player?.ok ? { id: player.data.id, displayId: player.data.displayId, name: player.data.name } : null}
  />;
}
