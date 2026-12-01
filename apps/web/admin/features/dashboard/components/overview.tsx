'use client';

import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBrl } from '@/lib/currency';
import type { DashboardProps } from '..';

export function Overview({ rows }: { rows: DashboardProps['monthlySales'] }) {
  if (!rows.some(({ salesCents }) => salesCents !== null)) {
    return <p className="px-4 text-sm text-muted-foreground">Histórico de vendas indisponível.</p>;
  }
  if (rows.every(({ salesCents }) => salesCents === 0)) {
    return <p className="px-4 text-sm text-muted-foreground">Nenhuma venda no período.</p>;
  }

  return (
    <>
      {rows.some(({ salesCents }) => salesCents === null) && (
        <p className="px-4 pb-2 text-sm text-muted-foreground">Há meses com dados indisponíveis.</p>
      )}
      <ResponsiveContainer width="100%" height={350}>
        <BarChart data={rows}>
          <XAxis dataKey="month" stroke="currentColor" fontSize={12} tickLine={false} axisLine={false} />
          <YAxis
            stroke="currentColor"
            fontSize={12}
            tickLine={false}
            axisLine={false}
            width={85}
            tickFormatter={(value: number) => formatBrl(value)}
          />
          <Tooltip formatter={(value) => typeof value === 'number' ? [formatBrl(value), 'Vendas'] : ['Indisponível', 'Vendas']} />
          <Bar dataKey="salesCents" radius={[4, 4, 0, 0]} className="fill-primary" />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}
