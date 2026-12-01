import { unauthorized } from 'next/navigation';
import { Main } from '@/admin/components/layout/main';
import { ForbiddenError } from '@/admin/features/errors/forbidden';
import { Unavailable } from '@/admin/features/errors/unavailable';
import { Personalization, type TabData } from '@/admin/features/personalization';
import { personalizationTabsFor, resolvePersonalizationTab } from '@/admin/features/personalization/tabs';
import { adminApi } from '@/lib/admin/admin-api';
import { can, requireAdmin } from '@/lib/admin/admin-context';
import { toAdminFailure } from '@/lib/admin/admin-result';
import type { ApiResult } from '@/lib/api-result';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Personalização' };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Resposta da API para a aba; sessão encerrada vai para o 401. */
function tabData<T>(res: ApiResult<T>): TabData<T> {
  if (res.ok) return { data: res.data };
  const failure = toAdminFailure(res.status, res.error);
  if (failure.code === 'SESSION_INVALID') unauthorized();
  return { error: failure.message };
}

/**
 * Personalização, com abas na URL (?aba=identidade-visual | cards-inicio | valores). Identidade visual e Cards do
 * início: consulta com `branding.read`, alterar pede `branding.manage`. Valores: consulta com `commissions.read`,
 * alterar pede `commissions.manage`. Sem nenhuma das consultas, 403.
 */
export default async function Page({ searchParams }: Props) {
  const gate = await requireAdmin();
  if (!gate.ok) return <Unavailable message={gate.message} />;
  const { session } = gate;
  const tabs = personalizationTabsFor(session.operator.permissions);
  const active = resolvePersonalizationTab((await searchParams).aba, tabs);
  if (!active) {
    return (
      <Main>
        <ForbiddenError />
      </Main>
    );
  }

  const canReadBranding = can(session.operator, 'branding.read');
  const canReadCommissions = can(session.operator, 'commissions.read');
  const [branding, homeLayout, commissions] = await Promise.all([
    canReadBranding ? adminApi.getBranding(session) : null,
    canReadBranding ? adminApi.getHomeLayout(session) : null,
    canReadCommissions ? adminApi.getCommissionSettings(session) : null,
  ]);
  const brandingData = branding && tabData(branding);
  const colors =
    brandingData && 'data' in brandingData
      ? brandingData.data
      : { primaryColor: session.tenant.primaryColor, secondaryColor: session.tenant.secondaryColor };

  return (
    <Personalization
      tabs={tabs}
      active={active}
      branding={brandingData}
      homeLayout={homeLayout && tabData(homeLayout)}
      commissions={commissions && tabData(commissions)}
      canManageBranding={can(session.operator, 'branding.manage')}
      canManageCommissions={can(session.operator, 'commissions.manage')}
      colors={{ primaryColor: colors.primaryColor, secondaryColor: colors.secondaryColor }}
    />
  );
}
