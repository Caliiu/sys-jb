import type { Permission } from '@sysjb/contracts';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';

export type PersonalizationTab = 'identidade-visual' | 'cards-inicio' | 'valores';

/** Abas na ordem da tela: o valor de ?aba=, o rótulo, quem vê e o link direto. */
export const PERSONALIZATION_TABS: ReadonlyArray<{
  id: PersonalizationTab;
  label: string;
  permission: Permission;
  href: string;
}> = [
  { id: 'identidade-visual', label: 'Identidade visual', permission: 'branding.read', href: ADMIN_ROUTES.branding },
  { id: 'cards-inicio', label: 'Cards do início', permission: 'branding.read', href: ADMIN_ROUTES.homeLayout },
  { id: 'valores', label: 'Valores', permission: 'commissions.read', href: ADMIN_ROUTES.values },
];

/** Abas que o perfil pode ver, na ordem da tela. */
export const personalizationTabsFor = (permissions: readonly Permission[]): PersonalizationTab[] =>
  PERSONALIZATION_TABS.filter((tab) => permissions.includes(tab.permission)).map((tab) => tab.id);

/** Aba aberta: a da URL, se o perfil pode vê-la; senão a primeira permitida (null = nenhuma). */
export function resolvePersonalizationTab(
  requested: string | string[] | undefined,
  allowed: readonly PersonalizationTab[],
): PersonalizationTab | null {
  const value = Array.isArray(requested) ? requested[0] : requested;
  return allowed.find((tab) => tab === value) ?? allowed[0] ?? null;
}
