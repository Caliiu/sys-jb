import type { AdminAccessSummary } from '@sysjb/contracts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { AnalyticsChart } from './analytics-chart';

export function Analytics({ access }: { access: AdminAccessSummary | null }) {
  if (!access) return <p className="text-sm text-muted-foreground">Dados de acessos indisponíveis.</p>;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Logins bem-sucedidos</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold tabular-nums">{access.logins.toLocaleString('pt-BR')}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Jogadores únicos</CardTitle></CardHeader>
          <CardContent className="text-2xl font-bold tabular-nums">{access.uniquePlayers.toLocaleString('pt-BR')}</CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Acessos por dia</CardTitle>
          <CardDescription>Últimos 7 dias, incluindo hoje, no horário de Brasília.</CardDescription>
        </CardHeader>
        <CardContent>
          {access.logins > 0 ? <AnalyticsChart days={access.days} /> :
            <p className="text-sm text-muted-foreground">Nenhum login no período.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
