'use client';

import type { AdminDepositList, AdminPromoterOption } from '@sysjb/contracts';
import { useMemo } from 'react';
import type { PlayerOption } from '@/app/admin/actions';
import { Main } from '@/admin/components/layout/main';
import { PrintHeader } from '@/admin/components/print-header';
import { TableCell, TableRow } from '@/admin/components/ui/table';
import { type WalletMovementsQuery, walletMovementsHref } from '@/lib/admin/wallet-movements-query';
import { formatBrl } from '@/lib/currency';
import { depositsColumns } from './components/deposits-columns';
import { WalletFilters } from './components/wallet-filters';
import { WalletList } from './components/wallet-list';
import { walletPrintParts } from './print';

export type DepositsProps = {
  query: WalletMovementsQuery;
  /** Agora (ISO) e hoje (YYYY-MM-DD, Brasília), do servidor. */
  nowIso: string;
  today: string;
  promoters: AdminPromoterOption[] | null;
  regions?: string[];
  player: PlayerOption | null;
  list: AdminDepositList;
  /** Gerente (`payments.manage`): aprova ou recusa recargas em análise. */
  canManage: boolean;
};

/** Carteira > Recargas: depósitos Pix do período, com o total pago e a análise das pagas por outro titular. */
export function Deposits({ query, nowIso, today, promoters, regions, player, list, canManage }: DepositsProps) {
  const columns = useMemo(() => depositsColumns(canManage), [canManage]);
  const href = walletMovementsHref('deposits', query);

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Recargas</h1>
        <p className="text-muted-foreground">
          Recargas Pix do período, das mais recentes para as mais antigas. Pagas por outro titular ficam em análise.
        </p>
      </div>
      <PrintHeader parts={walletPrintParts('deposits', query, { promoters, player, nowIso })} />
      {/* key: Limpar e voltar/avançar trocam a URL; os campos acompanham. */}
      <WalletFilters
        key={href}
        kind="deposits"
        query={query}
        nowIso={nowIso}
        today={today}
        promoters={promoters}
        regions={regions}
        player={player}
      />
      <WalletList
        key={`${list.page}:${href}`}
        kind="deposits"
        query={query}
        label="Recargas"
        columns={columns}
        items={list.items}
        rowKey={(item) => item.id}
        total={list.total}
        page={list.page}
        emptyText="Nenhuma recarga no período com esses filtros."
        footer={
          <TableRow aria-label="Total pago do período">
            <TableCell colSpan={2} className="font-semibold">
              Total pago do período
            </TableCell>
            <TableCell className="text-end font-semibold tabular-nums">{formatBrl(list.paidTotalCents)}</TableCell>
            <TableCell colSpan={columns.length - 3} />
          </TableRow>
        }
      />
    </Main>
  );
}
