'use client';

import type { AdminPromoterOption, AdminWithdrawalList } from '@sysjb/contracts';
import { useMemo } from 'react';
import type { PlayerOption } from '@/app/admin/actions';
import { Main } from '@/admin/components/layout/main';
import { PrintHeader } from '@/admin/components/print-header';
import { TableCell, TableRow } from '@/admin/components/ui/table';
import { type WalletMovementsQuery, walletMovementsHref } from '@/lib/admin/wallet-movements-query';
import { formatBrl } from '@/lib/currency';
import { WalletFilters } from './components/wallet-filters';
import { WalletList } from './components/wallet-list';
import { withdrawalsColumns } from './components/withdrawals-columns';
import { walletPrintParts } from './print';

export type WithdrawalsProps = {
  query: WalletMovementsQuery;
  /** Agora (ISO) e hoje (YYYY-MM-DD, Brasília), do servidor. */
  nowIso: string;
  today: string;
  promoters: AdminPromoterOption[] | null;
  regions?: string[];
  player: PlayerOption | null;
  list: AdminWithdrawalList;
  /** Gerente (`payments.manage`): aprova, recusa e conclui saques. */
  canManage: boolean;
};

const money = (cents: number) => (
  <TableCell className="text-end font-semibold tabular-nums">{formatBrl(cents)}</TableCell>
);

/** Carteira > Saques: saques Pix do período, com os totais pagos (valor, taxa do gateway paga pela banca e custo total) e as ações do Gerente. */
export function Withdrawals({ query, nowIso, today, promoters, regions, player, list, canManage }: WithdrawalsProps) {
  const columns = useMemo(() => withdrawalsColumns(canManage), [canManage]);
  const href = walletMovementsHref('withdrawals', query);

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Saques</h1>
        <p className="text-muted-foreground">
          Saques Pix do período, dos mais recentes para os mais antigos. Acima do limite automático, ficam em análise.
        </p>
      </div>
      <PrintHeader parts={walletPrintParts('withdrawals', query, { promoters, player, nowIso })} />
      {/* key: Limpar e voltar/avançar trocam a URL; os campos acompanham. */}
      <WalletFilters
        key={href}
        kind="withdrawals"
        query={query}
        nowIso={nowIso}
        today={today}
        promoters={promoters}
        regions={regions}
        player={player}
      />
      <WalletList
        key={`${list.page}:${href}`}
        kind="withdrawals"
        query={query}
        label="Saques"
        columns={columns}
        items={list.items}
        rowKey={(item) => item.id}
        total={list.total}
        page={list.page}
        emptyText="Nenhum saque no período com esses filtros."
        footer={
          <TableRow aria-label="Total pago do período">
            <TableCell colSpan={5} className="font-semibold">
              Total pago do período
            </TableCell>
            {money(list.paidTotalCents)}
            {money(list.paidFeesCents)}
            {money(list.paidCostCents)}
            <TableCell />
          </TableRow>
        }
      />
    </Main>
  );
}
