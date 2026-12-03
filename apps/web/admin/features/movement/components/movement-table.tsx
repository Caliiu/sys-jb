'use client';

import type { AdminMovementReport, AdminMovementRow, MovementReportSort, MovementTotals } from '@sysjb/contracts';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { type ReportColumn, ReportTable } from '@/admin/components/report-table';
import { ReportToolbar, searchCountText } from '@/admin/components/report-toolbar';
import { TableCell, TableRow } from '@/admin/components/ui/table';
import { PageSizeSelect, UrlPagination, showingText } from '@/admin/components/url-pagination';
import { cn } from '@/admin/lib/utils';
import { MOVEMENT_MONEY_COLUMNS, matchesMovementSearch, movementBrl, regionLabel } from '@/lib/admin/movement-format';
import { type MovementQuery, movementHref, movementSortHref } from '@/lib/admin/movement-query';
import { formatBrl } from '@/lib/currency';

const FINANCE_MONEY_KEYS = ['salesCents', 'commissionCents', 'prizesCents', 'creditsCents', 'debitsCents'] as const;
const FINANCE_MONEY_COLUMNS = FINANCE_MONEY_KEYS.flatMap((key) =>
  MOVEMENT_MONEY_COLUMNS.filter((column) => column.key === key),
);
import { unitsHref } from '@/lib/admin/units';

type MoneyKey = keyof MovementTotals;

/** Coluna de valor -> ordenação da API. */
const SORT_OF: Record<MoneyKey, MovementReportSort> = {
  salesCents: 'sales',
  commissionCents: 'commission',
  debitsCents: 'debits',
  creditsCents: 'credits',
  prizesCents: 'prizes',
  totalCents: 'total',
};

/** Comissão, créditos e prêmios saem da banca (vermelho); o total, só quando negativo. */
export function moneyClass(key: MoneyKey, cents: number): string | undefined {
  const outgoing = MOVEMENT_MONEY_COLUMNS.find((column) => column.key === key)?.red ?? false;
  // Zero não pinta: só valor que de fato saiu (ou total negativo).
  const red = key === 'totalCents' ? cents < 0 : outgoing && cents !== 0;
  return red ? 'text-destructive' : undefined;
}

function Money({ field, cents, bold }: { field: MoneyKey; cents: number; bold?: boolean }) {
  return (
    <div className={cn('text-end tabular-nums', bold && 'font-semibold', moneyClass(field, cents))}>
      {movementBrl(cents)}
    </div>
  );
}

/** Cabeçalho que ordena pela coluna (no servidor, pela URL): o mesmo inverte a direção. */
function SortHeader({ query, field, label }: { query: MovementQuery; field: MoneyKey; label: string }) {
  const sort = SORT_OF[field];
  const active = query.sort === sort;
  const Icon = !active ? ArrowUpDown : query.dir === 'asc' ? ArrowUp : ArrowDown;
  const state = active ? (query.dir === 'asc' ? ', crescente' : ', decrescente') : '';
  return (
    <div className="text-end">
      <Link
        href={movementSortHref(query, sort)}
        scroll={false}
        aria-label={`Ordenar por ${label}${state}`}
        className={cn('inline-flex items-center gap-1 hover:underline', active && 'text-foreground')}
      >
        {label}
        <Icon className={cn('size-3.5 print:hidden', !active && 'opacity-40')} aria-hidden />
      </Link>
    </div>
  );
}

/** Colunas conforme o modo: sintético (região) ou analítico (unidade e região), e os valores. */
export function movementColumns(query: MovementQuery): ReportColumn<AdminMovementRow>[] {
  const region: ReportColumn<AdminMovementRow> = {
    id: 'region',
    header: 'Região',
    cell: (row) => (
      <span className={cn(query.unitFinance && 'whitespace-normal wrap-anywhere', !row.region && 'text-muted-foreground')}>
        {regionLabel(row.region)}
      </span>
    ),
  };
  const unit: ReportColumn<AdminMovementRow> = {
    id: 'unit',
    header: 'Unidade',
    cell: (row) =>
      row.unit ? (
        <Link href={unitsHref({}, row.unit.id)} className={cn('hover:underline', query.unitFinance && 'block whitespace-normal wrap-anywhere')}>
          <span className="text-muted-foreground tabular-nums">{row.unit.displayId}</span> |{' '}
          <span className="font-medium text-primary uppercase">{row.unit.name}</span>
        </Link>
      ) : (
        '—'
      ),
  };
  const money = (query.unitFinance ? FINANCE_MONEY_COLUMNS : MOVEMENT_MONEY_COLUMNS).map((column): ReportColumn<AdminMovementRow> => ({
    id: column.key,
    header: <SortHeader query={query} field={column.key} label={query.unitFinance && column.key === 'commissionCents' ? 'Comissões' : column.label} />,
    cell: (row) => <Money field={column.key} cents={row[column.key]} bold={column.key === 'totalCents'} />,
  }));
  if (!query.unitFinance) return query.mode === 'analytic' ? [unit, region, ...money] : [region, ...money];

  return [unit, region, {
    id: 'available-limit',
    header: <abbr title="Limite disponível hoje" className="no-underline">Lim. disp.</abbr>,
    cell: (row) => formatBrl(row.availableDailyLimitCents ?? 0),
  }, {
    id: 'retained-prizes',
    header: <abbr title="Saldo bloqueado atual" className="no-underline">Sld. bloq.</abbr>,
    cell: (row) => formatBrl(row.retainedPrizesCents ?? 0),
  }, ...money, {
    id: 'sent',
    header: 'Mandou',
    cell: () => formatBrl(0),
  }, {
    id: 'received',
    header: 'Recebeu',
    cell: () => formatBrl(0),
  }, {
    id: 'opening-balance',
    header: <abbr title="Saldo anterior" className="no-underline">Saldo Ant.</abbr>,
    cell: (row) => row.openingBalanceCents == null ? 'Indisp.' : formatBrl(row.openingBalanceCents),
  }, {
    id: 'closing-balance',
    header: 'Saldo',
    cell: (row) => row.closingBalanceCents == null ? 'Indisp.' : formatBrl(row.closingBalanceCents),
  }];
}

const rowKey = (row: AdminMovementRow) => (row.unit ? row.unit.id : (row.region ?? 'sem-regiao'));

export { showingText };

type MovementTableProps = {
  query: MovementQuery;
  report: Pick<AdminMovementReport, 'items' | 'totals' | 'page' | 'totalPages' | 'total'>;
  /** Link do PDF com os filtros atuais (todas as páginas). */
  pdfHref: string;
};

/**
 * Barra (resultados por página, pesquisa na página, Imprimir, PDF), a tabela com a linha de totais do período e a
 * paginação. Com pesquisa, a contagem embaixo passa a ser a da página filtrada.
 */
export function MovementTable({ query, report, pdfHref }: MovementTableProps) {
  const router = useRouter();
  const { items, totals } = report;
  const [search, setSearch] = useState('');
  const searching = search.trim() !== '';
  const rows = useMemo(() => items.filter((row) => matchesMovementSearch(row, search)), [items, search]);
  const columns = useMemo(() => movementColumns(query), [query]);
  const labelSpan = query.mode === 'analytic' ? 2 : 1;

  return (
    <div className="flex flex-col gap-4">
      <ReportToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder={
          query.mode === 'analytic' ? 'Pesquisar unidade, região ou valor...' : 'Pesquisar região ou valor...'
        }
        pdfHref={pdfHref}
        start={
          <PageSizeSelect
            pageSize={query.pageSize}
            onChange={(pageSize) => router.push(movementHref({ ...query, pageSize, page: 1 }))}
          />
        }
      />
      <ReportTable
        compact={query.unitFinance}
        label={query.unitFinance ? 'Financeiro das unidades' : 'Movimento geral'}
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        emptyText={
          items.length === 0 ? 'Nenhum movimento no período.' : 'Nenhuma linha desta página bate com a pesquisa.'
        }
        footer={
          items.length > 0 && (
            <TableRow aria-label="Total do período">
              <TableCell colSpan={labelSpan} className={cn('font-semibold', query.unitFinance && 'whitespace-normal')}>
                Total do período <span className="font-normal text-muted-foreground">(todas as linhas)</span>
              </TableCell>
              {query.unitFinance && <TableCell colSpan={2} />}
              {(query.unitFinance ? FINANCE_MONEY_COLUMNS : MOVEMENT_MONEY_COLUMNS).map((column) => (
                <TableCell key={column.key}>
                  <Money field={column.key} cents={totals[column.key]} bold />
                </TableCell>
              ))}
              {query.unitFinance && <TableCell colSpan={4} />}
            </TableRow>
          )
        }
      />
      <UrlPagination
        page={report.page}
        totalPages={report.totalPages}
        pageSize={query.pageSize}
        hideSizes
        summary={
          <p className="text-sm text-muted-foreground">
            {searching
              ? searchCountText(rows.length, items.length)
              : showingText(report.page, query.pageSize, report.total)}
          </p>
        }
        hrefFor={(page, pageSize = query.pageSize) => movementHref({ ...query, page, pageSize })}
      />
    </div>
  );
}
