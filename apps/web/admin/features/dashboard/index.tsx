'use client';

import { Banknote, Ticket, Users } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { Main } from '@/admin/components/layout/main';
import type { AdminAccessSummary, AdminAuditEntry } from '@sysjb/contracts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/admin/components/ui/tabs';
import { formatBrl } from '@/lib/currency';
import { Analytics } from './components/analytics';
import { Overview } from './components/overview';
import { RecentSales } from './components/recent-sales';
import { UnitChanges } from './components/unit-changes';

export type DashboardProps = {
  access?: AdminAccessSummary | null;
  unitChanges?: AdminAuditEntry[] | null;
  salesCents: number | null;
  puleCount: number | null;
  newUsers?: number | null;
  monthlySales: { month: string; salesCents: number | null }[];
  deposits: {
    total: number;
    items: { id: string; user: { displayId: number; name: string }; amountCents: number; paidAt: string | null }[];
  } | null;
};

const number = (value: number) => value.toLocaleString('pt-BR');

export function Dashboard({
  salesCents, puleCount, newUsers, monthlySales, deposits, access = null, unitChanges = null,
}: DashboardProps) {
  const metrics = [
    { title: 'Vendas no mês', value: salesCents === null ? null : formatBrl(salesCents), icon: Banknote },
    { title: 'Novos apostadores no mês', value: newUsers == null ? null : number(newUsers), icon: Users },
    { title: 'Pules no mês', value: puleCount === null ? null : number(puleCount), icon: Ticket },
  ];

  return (
    <Main className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Início</h1>
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Visão geral</TabsTrigger>
          <TabsTrigger value="analytics">Acessos</TabsTrigger>
          <TabsTrigger value="changes">Alterações</TabsTrigger>
          <TabsTrigger value="notifications" disabled>Notificações</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {metrics.map(({ title, value, icon: Icon }) => (
              <Card key={title}>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">{title}</CardTitle>
                  <Icon className="size-4 text-muted-foreground" aria-hidden />
                </CardHeader>
                <CardContent>
                  {value === null ? <p className="text-sm text-muted-foreground">Indisponível</p> :
                    <p className="text-2xl font-bold tabular-nums">{value}</p>}
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4">
            <Card>
              <CardHeader><CardTitle>Vendas por mês</CardTitle></CardHeader>
              <CardContent className="ps-2"><Overview rows={monthlySales} /></CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Últimas recargas confirmadas</CardTitle>
                {deposits && (
                  <CardDescription>
                    {number(deposits.total)} {deposits.total === 1 ? 'recarga neste mês' : 'recargas neste mês'}.
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent><RecentSales deposits={deposits} /></CardContent>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="analytics" className="space-y-4">
          <Analytics access={access} />
        </TabsContent>
        <TabsContent value="changes" className="space-y-4">
          <UnitChanges entries={unitChanges} />
        </TabsContent>
      </Tabs>
    </Main>
  );
}
