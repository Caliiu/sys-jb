'use client';

import type { AdminAccessSummary } from '@sysjb/contracts';
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const dayLabel = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

export function AnalyticsChart({ days }: { days: AdminAccessSummary['days'] }) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={days}>
        <XAxis dataKey="date" tickFormatter={dayLabel} fontSize={12} tickLine={false} axisLine={false} />
        <YAxis allowDecimals={false} fontSize={12} tickLine={false} axisLine={false} />
        <Tooltip labelFormatter={(date) => dayLabel(String(date))} />
        <Legend />
        <Bar dataKey="logins" name="Logins" fill="var(--primary)" radius={[4, 4, 0, 0]} />
        <Bar dataKey="uniquePlayers" name="Jogadores únicos" fill="var(--muted-foreground)" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
