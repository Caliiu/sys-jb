'use client';

import type { AdminDraw, AdminPromoterOption, AdminQuoteTableSummary, AdminUserListItem, Page } from '@sysjb/contracts';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { Main } from '@/admin/components/layout/main';
import { PrintHeader } from '@/admin/components/print-header';
import { ReportTable } from '@/admin/components/report-table';
import { ReportToolbar } from '@/admin/components/report-toolbar';
import { UrlPagination } from '@/admin/components/url-pagination';
import { type UnitsQuery, unitsFilterParts, unitsHref, unitsPdfHref, unitsPromoterLabel } from '@/lib/admin/units';
import { formatDateTime } from '@/lib/datetime';
import { type UnitDetailState, UnitSettingsSheet } from './components/unit-settings-sheet';
import { unitsColumns } from './components/units-columns';
import type { PlayerOption } from '@/app/admin/actions';
import { UnitsFilters } from './components/units-filters';

export type UnitsProps = {
  query: UnitsQuery;
  result: Page<AdminUserListItem>;
  /** Unidade aberta pela URL (?unidade=...); null = nenhuma. */
  detail: UnitDetailState | null;
  /** Tabelas de cotação da banca (para escolher); null = sem `quotes.read` ou falha ao carregar. */
  quoteTables: AdminQuoteTableSummary[] | null;
  /** Milhar Brinde da banca; null = o perfil não vê (sem `quotes.read` nem `quotes.manage`). */
  /** `adjustWallet` (`wallet.adjust`): crédito e débito manual na carteira da unidade. */
  permissions: {
    manageUnits: boolean;
    manageQuotes: boolean;
    adjustWallet?: boolean;
    updateProfile?: boolean;
    changeStatus?: boolean;
  };
  /** Promotores para o filtro; null/ausente = não deu para carregar (o filtro some). */
  promoters?: AdminPromoterOption[] | null;
  regions?: string[];
  draws?: AdminDraw[] | null;
  player?: PlayerOption | null;
  /** Agora (ISO), do servidor: o "Gerado em" da impressão. */
  nowIso?: string;
};

/** Texto da lista vazia conforme os filtros. */
function emptyText(query: UnitsQuery): string {
  if (query.search || query.promoterId) return 'Nenhuma unidade encontrada para esses filtros.';
  if (query.situation === 'ativas') return 'Nenhuma unidade ativa.';
  if (query.situation === 'bloqueadas') return 'Nenhuma unidade bloqueada.';
  return 'Nenhuma unidade cadastrada.';
}

/** Unidade aberta: a da URL, ou a que o operador acabou de abrir/fechar enquanto a navegação não termina. */
function useOpenUnit(urlId: string | null) {
  const [override, setOverride] = useState<{ id: string | null } | null>(null);
  const [seenId, setSeenId] = useState(urlId);
  if (seenId !== urlId) {
    setSeenId(urlId);
    setOverride(null);
  }
  return [override ? override.id : urlId, (id: string | null) => setOverride({ id })] as const;
}

/** Unidades: as configurações de cada apostador e o Milhar Brinde da banca. */
export function Units({
  query,
  result,
  detail,
  quoteTables,
  permissions,
  promoters = null,
  regions,
  draws,
  player,
  nowIso,
}: UnitsProps) {
  const router = useRouter();
  const baseHref = unitsHref(query);
  const [openId, setOpenId] = useOpenUnit(detail?.id ?? null);
  const detailHref = useCallback((id: string) => unitsHref(query, id), [query]);
  const onOpen = useCallback((id: string) => setOpenId(id), [setOpenId]);
  const columns = useMemo(() => unitsColumns(detailHref, onOpen), [detailHref, onOpen]);

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Unidades</h1>
        <p className="text-muted-foreground">
          Região, comissão, tabela de cotação, Milhar Brinde, retenção de prêmios e limite diário de cada unidade.
          Clique no nome para ver ou alterar.
        </p>
      </div>
      <PrintHeader
        parts={[
          ...unitsFilterParts(query, unitsPromoterLabel(query.promoterId, promoters)),
          nowIso ? `Gerado em ${formatDateTime(nowIso)}` : null,
        ]}
      />
      <UnitsFilters
        key={`${query.search}|${query.situation}|${query.promoterId}|${query.region}|${query.userId}`}
        query={query}
        promoters={promoters}
        regions={regions}
        initialPlayer={player}
      />
      <ReportToolbar pdfHref={unitsPdfHref(query)} />
      <ReportTable
        label="Unidades"
        columns={columns}
        rows={result.items}
        rowKey={(unit) => unit.id}
        emptyText={emptyText(query)}
      />
      <UrlPagination
        page={result.page}
        totalPages={result.totalPages}
        pageSize={query.pageSize}
        hrefFor={(page, pageSize = query.pageSize) => unitsHref({ ...query, page, pageSize })}
      />
      <UnitSettingsSheet
        openId={openId}
        detail={detail && detail.id === openId ? detail : null}
        quoteTables={quoteTables}
        draws={draws}
        promoters={promoters}
        regions={regions}
        canManage={permissions.manageUnits}
        canUpdateProfile={permissions.updateProfile}
        canChangeStatus={permissions.changeStatus}
        canAdjustWallet={permissions.adjustWallet ?? false}
        onClose={() => {
          setOpenId(null);
          router.push(baseHref, { scroll: false });
        }}
      />
    </Main>
  );
}
