import { unauthorized } from 'next/navigation';
import CaixaResultsScreen from '@/components/results/CaixaResultsScreen';
import PlayerShell from '@/components/section/PlayerShell';
import { TenantUnavailable } from '@/components/ui/Notice';
import { loadCaixaResults } from '@/lib/caixa';
import { resolveRequest } from '@/lib/request-context';

export const dynamic = 'force-dynamic';

/** Resultados > Concursos Caixa: últimos resultados da Quininha, Seninha e Super15 (dezenas sorteadas). */
export default async function Page() {
  const ctx = await resolveRequest();
  if (!ctx.ok) return <TenantUnavailable hostname={ctx.hostname} message={ctx.message} />;
  if (!ctx.me) unauthorized();

  const report = await loadCaixaResults(ctx.hostname);
  if (!report) {
    return (
      <TenantUnavailable hostname={ctx.hostname} message="Não foi possível carregar os resultados. Tente novamente." />
    );
  }

  return (
    <PlayerShell tenant={ctx.tenant} inviteCode={ctx.me.inviteCode}>
      <CaixaResultsScreen report={report} />
    </PlayerShell>
  );
}
