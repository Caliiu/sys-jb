import { unauthorized } from 'next/navigation';
import Notice, { TenantUnavailable } from '@/components/ui/Notice';
import { TenantProvider } from '@/components/tenant/TenantProvider';
import { fazendinhaQuoteTablesAction, fazendinhaSoldAction } from '@/app/fazendinha-actions';
import { loadDraws } from '@/lib/draws';
import { drawDateOf, toSoldMap } from '@/lib/fazendinha';
import { resolveRequest } from '@/lib/request-context';
import FazendinhaPage from '@/views/FazendinhaPage';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const ctx = await resolveRequest();
  if (!ctx.ok) return <TenantUnavailable hostname={ctx.hostname} message={ctx.message} />;
  if (!ctx.me) unauthorized();
  if (ctx.me.fazendinhaEnabled === false) {
    return (
      <Notice title="Fazendinha desabilitada">
        <p>Esta unidade está sem acesso à Fazendinha.</p>
      </Notice>
    );
  }

  const nowIso = new Date().toISOString();
  // Falha na consulta: a página abre sem marcar vendidos (a API recusa número vendido na compra).
  const [sold, quoteTables, schedule] = await Promise.all([
    fazendinhaSoldAction(drawDateOf(nowIso, 0)),
    fazendinhaQuoteTablesAction(),
    loadDraws(ctx.hostname, 'sales'),
  ]);
  if (!quoteTables?.length || !schedule) {
    return (
      <TenantUnavailable
        hostname={ctx.hostname}
        message={`Não foi possível carregar ${quoteTables?.length ? 'os sorteios' : 'as cotações'}. Tente novamente.`}
      />
    );
  }

  return (
    <TenantProvider tenant={ctx.tenant}>
      <FazendinhaPage
        tenant={ctx.tenant}
        user={ctx.me}
        nowIso={nowIso}
        initialSold={toSoldMap(sold ?? [])}
        quoteTables={quoteTables}
        schedule={schedule}
      />
    </TenantProvider>
  );
}
