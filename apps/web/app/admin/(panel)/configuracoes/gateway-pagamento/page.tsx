import { unauthorized } from 'next/navigation';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { ForbiddenError } from '@/admin/features/errors/forbidden';
import { Unavailable } from '@/admin/features/errors/unavailable';
import { PaymentGateways } from '@/admin/features/payments';
import { adminApi } from '@/lib/admin/admin-api';
import { can, requireAdmin } from '@/lib/admin/admin-context';
import { toAdminFailure } from '@/lib/admin/admin-result';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Gateway de Pagamento' };

/**
 * Gateway de pagamento e limites de saque: consulta com `payments.read`; gravar credenciais, testar, ativar e alterar
 * os saques pede `payments.manage` (só o Gerente).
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
  if (!can(session.operator, 'payments.read')) return forbidden;

  const [res, withdrawals] = await Promise.all([
    adminApi.getPaymentSettings(session),
    adminApi.getWithdrawalSettings(session),
  ]);
  if (!res.ok) {
    const failure = toAdminFailure(res.status, res.error);
    if (failure.code === 'SESSION_INVALID') unauthorized();
    if (failure.code === 'FORBIDDEN') return forbidden;
    return (
      <Main>
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar o gateway de pagamento</AlertTitle>
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      </Main>
    );
  }

  return (
    <PaymentGateways
      settings={res.data}
      withdrawals={withdrawals.ok ? withdrawals.data : null}
      withdrawalsError={withdrawals.ok ? null : toAdminFailure(withdrawals.status, withdrawals.error).message}
      canManage={can(session.operator, 'payments.manage')}
    />
  );
}
