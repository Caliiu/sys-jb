import Link from 'next/link';
import { unauthorized } from 'next/navigation';
import { Main } from '@/admin/components/layout/main';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table';
import { ForbiddenError } from '@/admin/features/errors/forbidden';
import { CreateRegionDialog } from '@/admin/features/regions/create-region-dialog';
import { Unavailable } from '@/admin/features/errors/unavailable';
import { adminApi } from '@/lib/admin/admin-api';
import { can, requireAdmin } from '@/lib/admin/admin-context';
import { toAdminFailure } from '@/lib/admin/admin-result';
import { regionLabel } from '@/lib/admin/movement-format';
import { unitsHref } from '@/lib/admin/units';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Regiões' };

export default async function Page() {
  const gate = await requireAdmin();
  if (!gate.ok) return <Unavailable message={gate.message} />;
  const { session } = gate;
  if (!can(session.operator, 'users.read')) return <Main><ForbiddenError /></Main>;

  const result = await adminApi.listRegionOptions(session);
  if (!result.ok) {
    const failure = toAdminFailure(result.status, result.error);
    if (failure.code === 'SESSION_INVALID') unauthorized();
    if (failure.code === 'FORBIDDEN') return <Main><ForbiddenError /></Main>;
    return <Unavailable message={failure.message} />;
  }

  return (
    <Main className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Regiões</h1>
        {can(session.operator, 'units.manage') && <CreateRegionDialog />}
      </div>
      {result.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma região cadastrada.</p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Região</TableHead><TableHead>Ações</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {result.data.map((region) => (
                <TableRow key={region}>
                  <TableCell>{regionLabel(region)}</TableCell>
                  <TableCell>
                    <Link className="text-primary underline-offset-4 hover:underline" href={unitsHref({ region, situation: 'todas' })}>
                      Ver unidades
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Main>
  );
}
