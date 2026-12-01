import { unauthorized } from 'next/navigation';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { Caixa } from '@/admin/features/caixa';
import { ForbiddenError } from '@/admin/features/errors/forbidden';
import { Unavailable } from '@/admin/features/errors/unavailable';
import { adminApi } from '@/lib/admin/admin-api';
import { can, requireAdmin } from '@/lib/admin/admin-context';
import { toAdminFailure } from '@/lib/admin/admin-result';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Concursos Caixa' };

/**
 * Concursos da Caixa (Quininha, Seninha e Super15): consulta com `draws.read`; lançar resultado, cancelar concurso e
 * buscar agora pedem `draws.manage`.
 */
export default async function Page() {
  const gate = await requireAdmin();
  if (!gate.ok) return <Unavailable message={gate.message} />;
  const { session } = gate;
  const forbidden = (
    <Main>
      <ForbiddenError />
    </Main>
  );
  if (!can(session.operator, 'draws.read')) return forbidden;

  const res = await adminApi.getCaixa(session);
  if (!res.ok) {
    const failure = toAdminFailure(res.status, res.error);
    if (failure.code === 'SESSION_INVALID') unauthorized();
    if (failure.code === 'FORBIDDEN') return forbidden;
    return (
      <Main>
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar os concursos</AlertTitle>
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      </Main>
    );
  }

  return <Caixa data={res.data} canManage={can(session.operator, 'draws.manage')} />;
}
