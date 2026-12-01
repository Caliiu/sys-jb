'use client';

import Link from 'next/link';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { useSession } from '@/admin/context/session-provider';
import { Avatar, AvatarFallback, AvatarImage } from '@/admin/components/ui/avatar';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/admin/components/ui/sidebar';

/**
 * Topo do menu: a banca do operador (logo; sem logo ou se falhar, a inicial) e o nome do painel. No template é um
 * seletor de times; aqui o operador pertence a uma banca só, então leva ao Início.
 */
export function TeamSwitcher() {
  const { setOpenMobile } = useSidebar();
  const { tenant, name, role } = useSession();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" className="h-auto min-h-12 py-2" asChild tooltip={`${tenant.name} · ${name} · ${role}`}>
          <Link href={ADMIN_ROUTES.home} onClick={() => setOpenMobile(false)}>
            <Avatar className="size-10 rounded-lg group-data-[collapsible=icon]:size-8">
              {tenant.logoUrl && (
                <AvatarImage src={tenant.logoUrl} alt="" className="bg-background object-contain p-1" />
              )}
              <AvatarFallback className="rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                {tenant.name.trim().charAt(0).toUpperCase() || '?'}
              </AvatarFallback>
            </Avatar>
            <div className="grid min-w-0 flex-1 text-start text-sm leading-tight">
              <span className="truncate font-semibold">{tenant.name}</span>
              <span className="mt-1 truncate text-xs font-medium" title={name}>{name}</span>
              <span className="truncate text-xs text-sidebar-foreground/75">{role}</span>
            </div>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
