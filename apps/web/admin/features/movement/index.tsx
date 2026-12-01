'use client';

import type { PlayerOption } from '@/app/admin/actions';
import type { AdminMovementReport, AdminPromoterOption } from '@sysjb/contracts';
import { Main } from '@/admin/components/layout/main';
import { PrintHeader } from '@/admin/components/print-header';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import {
  MOVEMENT_DATING_NOTE,
  MOVEMENT_MODE_LABELS,
  MOVEMENT_TOTAL_FORMULA,
  movementRegionFilterText,
} from '@/lib/admin/movement-format';
import { periodText } from '@/lib/admin/prizes-format';
import { formatDateTime } from '@/lib/datetime';
import { type MovementQuery, movementHref } from '@/lib/admin/movement-query';
import { MovementFilters } from './components/movement-filters';
import { MovementTable } from './components/movement-table';

export { showingText } from './components/movement-table';

export type MovementProps = {
  query: MovementQuery;
  /** Agora (ISO) e hoje (YYYY-MM-DD, Brasília), do servidor. */
  nowIso: string;
  today: string;
  report: AdminMovementReport;
  regions?: string[];
  promoters?: AdminPromoterOption[];
  player?: PlayerOption | null;
};

/** Link do PDF: os mesmos filtros e ordenação, sem a paginação (o PDF leva todas as páginas). */
export function movementPdfHref(query: MovementQuery): string {
  const params = new URL(movementHref({ ...query, page: 1 }), 'http://x').searchParams;
  params.delete('pageSize');
  return `${ADMIN_ROUTES.movementReportPdf}?${params}`;
}

/** Filtros na impressão (o cartão de filtros não sai no papel). */
export const movementPrintParts = (query: MovementQuery, nowIso: string) => [
  `Período: ${periodText(query.from, query.to)}`,
  `Região: ${movementRegionFilterText(query.region)}`,
  `Modo: ${MOVEMENT_MODE_LABELS[query.mode]}`,
  `Gerado em ${formatDateTime(nowIso)}`,
];

/** Relatórios > Movimento Geral: vendas, comissões, débitos, créditos e prêmios por região ou por unidade. */
export function Movement({ query, nowIso, today, report, regions = [], promoters, player }: MovementProps) {
  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{query.unitFinance ? 'Financeiro das Unidades' : 'Movimento Geral'}</h1>
        <p className="text-muted-foreground">
          {query.unitFinance
            ? 'Vendas, comissões, prêmios, créditos e débitos por unidade no período.'
            : 'Movimento do período por região (sintético) ou por unidade (analítico), do ponto de vista da banca.'}
        </p>
      </div>
      <PrintHeader parts={movementPrintParts(query, nowIso)} />
      {/* key: Limpar e voltar/avançar trocam a URL; os campos acompanham. */}
      <MovementFilters key={movementHref(query)} query={query} nowIso={nowIso} today={today} regions={[...new Set([...report.regions, ...regions])]} promoters={promoters} initialPlayer={player} />
      <MovementTable
        key={`${report.page}:${movementHref(query)}`}
        query={query}
        report={report}
        pdfHref={movementPdfHref(query)}
      />
      <p className="text-xs text-muted-foreground">
        {!query.unitFinance && MOVEMENT_TOTAL_FORMULA} {MOVEMENT_DATING_NOTE}
      </p>
      {query.unitFinance && (
        <p className="text-xs text-muted-foreground">
          Limite e saldo bloqueado mostram a situação atual. Mandou e Recebeu dependem dos registros de fechamento.
        </p>
      )}
    </Main>
  );
}
