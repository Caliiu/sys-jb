import { type Permission } from '@sysjb/contracts';
import {
  BadgeDollarSign,
  CalendarClock,
  ChartColumn,
  Clover,
  FileText,
  Gift,
  HandCoins,
  House,
  Landmark,
  MapPin,
  Megaphone,
  Paintbrush,
  Store,
  Trophy,
  Wallet,
} from 'lucide-react';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { type NavGroup, type NavItem, type NavPermission, type NavSubItem, type SidebarData } from '../types';

/**
 * Menu do painel, na ordem da tela. As telas estão sendo refeitas do zero, uma por uma: cada uma entra aqui quando
 * ficar pronta (as antigas estão em backup/admin/). Permissões de referência: consultas da operação pedem
 * `users.read` (todo perfil tem), relatórios financeiros `operation.read`, cadastros da banca perfil de Gerente.
 */
export const sidebarData: SidebarData = {
  navGroups: [
    {
      // Sem título: o Início fica sozinho no topo, acima de todos os grupos.
      items: [
        {
          title: 'Início',
          url: ADMIN_ROUTES.home,
          icon: House,
          permission: 'users.read',
        },
      ],
    },
    {
      title: 'Geral',
      items: [
        {
          title: 'Movimento Geral',
          url: ADMIN_ROUTES.movementReport,
          icon: ChartColumn,
          permission: 'operation.read',
        },
      ],
    },
    {
      title: 'Operação',
      items: [
        {
          title: 'Unidades',
          url: ADMIN_ROUTES.units,
          icon: Store,
          permission: 'users.read',
        },
        {
          title: 'Financeiro',
          url: ADMIN_ROUTES.unitFinance,
          icon: Wallet,
          permission: 'operation.read',
        },
        {
          title: 'Regiões',
          url: ADMIN_ROUTES.regions,
          icon: MapPin,
          permission: 'users.read',
        },
      ],
    },
    {
      title: 'Pules',
      items: [
        {
          title: 'Pules Registradas',
          url: ADMIN_ROUTES.tickets,
          icon: FileText,
          permission: 'tickets.read',
        },
        {
          title: 'Pules Premiadas',
          url: ADMIN_ROUTES.prizes,
          icon: Trophy,
          permission: 'tickets.read',
        },
      ],
    },
    {
      title: 'Carteira',
      items: [
        {
          title: 'Recargas',
          url: ADMIN_ROUTES.deposits,
          icon: Wallet,
          permission: 'users.read',
        },
        {
          title: 'Saques',
          url: ADMIN_ROUTES.withdrawals,
          icon: HandCoins,
          permission: 'users.read',
        },
      ],
    },
    {
      title: 'Jogos e cotações',
      items: [
        {
          title: 'Cotações',
          url: ADMIN_ROUTES.quotes,
          icon: BadgeDollarSign,
          permission: 'quotes.read',
        },
        {
          title: 'Loterias',
          url: ADMIN_ROUTES.draws,
          icon: CalendarClock,
          permission: 'draws.read',
        },
        {
          title: 'Concursos Caixa',
          url: ADMIN_ROUTES.caixa,
          icon: Clover,
          permission: 'draws.read',
        },
      ],
    },
    {
      title: 'Pagamentos e bônus',
      items: [
        {
          title: 'Bônus',
          url: ADMIN_ROUTES.bonus,
          icon: Gift,
          permission: 'commissions.read',
        },
        {
          title: 'Gateway de Pagamento',
          url: ADMIN_ROUTES.payments,
          icon: Landmark,
          permission: 'payments.read',
        },
      ],
    },
    {
      title: 'Comunicação e marca',
      items: [
        {
          title: 'Mural',
          url: ADMIN_ROUTES.murals,
          icon: Megaphone,
          permission: 'murals.read',
        },
        {
          // Abas Identidade visual e Cards do início (branding.read) e Valores (commissions.read): basta uma delas.
          title: 'Personalização',
          url: ADMIN_ROUTES.personalization,
          icon: Paintbrush,
          permission: ['branding.read', 'commissions.read'],
        },
      ],
    },
  ],
};

/** O perfil com estas permissões pode ver o item (com uma lista, basta uma delas). */
export const canSee = (permissions: readonly Permission[], permission: NavPermission) =>
  typeof permission === 'string' ? permissions.includes(permission) : permission.some((p) => permissions.includes(p));

/** Menu que o perfil vê: só os itens permitidos; subgrupo ou grupo sem item some. */
export function navGroupsFor(permissions: readonly Permission[]): NavGroup[] {
  return sidebarData.navGroups.flatMap((group) => {
    const items = group.items.flatMap((item): NavItem[] => {
      if (!item.items) return canSee(permissions, item.permission) ? [item] : [];
      const subItems = item.items.filter((sub) => canSee(permissions, sub.permission));
      return subItems.length > 0 ? [{ ...item, items: subItems }] : [];
    });
    return items.length > 0 ? [{ ...group, items }] : [];
  });
}

/** Todos os links do menu (inclusive dos subgrupos), na ordem da tela. */
export const allNavLinks = (): NavSubItem[] =>
  sidebarData.navGroups.flatMap((group) => group.items.flatMap((item) => (item.items ? item.items : [item])));

/** Item do menu da rota exata; undefined se a rota não está no menu. */
export const findNavLink = (url: string): NavSubItem | undefined => allNavLinks().find((link) => link.url === url);

/** A página do item (ou uma subpágina dela, ex.: /usuarios/:id) está aberta; Início só na raiz. */
export const isNavActive = (pathname: string, url: string) =>
  pathname === url || (url !== ADMIN_ROUTES.home && pathname.startsWith(`${url}/`));
