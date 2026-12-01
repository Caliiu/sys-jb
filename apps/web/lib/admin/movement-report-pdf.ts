import type { AdminMovementReport, AdminMovementRow, MovementReportMode } from '@sysjb/contracts';
import {
  MOVEMENT_MODE_LABELS,
  MOVEMENT_MONEY_COLUMNS,
  movementBrl,
  movementRegionFilterText,
  movementUnitText,
  regionLabel,
} from './movement-format';
import type { MovementQuery } from './movement-query';
import { periodText } from './prizes-format';
import type { TablePdfColumn, TablePdfInput } from './table-pdf';

/** Máximo de linhas no PDF (páginas de 100 da API); passando disso, o PDF avisa que mostra só as primeiras. */
export const MOVEMENT_PDF_MAX_ROWS = 5000;

const MONEY_WIDTH = 82;
const moneyColumns: TablePdfColumn[] = MOVEMENT_MONEY_COLUMNS.map((column) => ({
  header: column.label,
  width: MONEY_WIDTH,
  align: 'right',
}));

/** Colunas do PDF conforme o modo (as mesmas da tela). */
export function movementPdfColumns(mode: MovementReportMode): TablePdfColumn[] {
  return mode === 'analytic'
    ? [{ header: 'Unidade', width: 166 }, { header: 'Região', width: 128 }, ...moneyColumns]
    : [{ header: 'Região', width: 180 }, ...moneyColumns];
}

const moneyCells = (values: Pick<AdminMovementRow, (typeof MOVEMENT_MONEY_COLUMNS)[number]['key']>) =>
  MOVEMENT_MONEY_COLUMNS.map((column) => movementBrl(values[column.key]));

/** Células de uma linha, na ordem de movementPdfColumns. */
export const movementPdfRow = (row: AdminMovementRow, mode: MovementReportMode): string[] =>
  mode === 'analytic'
    ? [row.unit ? movementUnitText(row.unit) : '—', regionLabel(row.region), ...moneyCells(row)]
    : [regionLabel(row.region), ...moneyCells(row)];

export interface MovementPdfData {
  tenantName: string;
  query: Pick<MovementQuery, 'from' | 'to' | 'mode' | 'region'>;
  /** Totais e contagem do filtro inteiro (da primeira página da API). */
  report: Pick<AdminMovementReport, 'total' | 'totals'>;
  /** Linhas buscadas (até MOVEMENT_PDF_MAX_ROWS). */
  items: AdminMovementRow[];
  /** "09/10/2026 14:30" */
  generatedAt: string;
}

/** Conteúdo do PDF do Movimento Geral: os mesmos filtros, colunas e totais da tela. */
export function movementPdfContent(data: MovementPdfData): TablePdfInput {
  const { query, report } = data;
  const totalsText = (start: number, end: number) =>
    MOVEMENT_MONEY_COLUMNS.slice(start, end)
      .map((column) => `${column.label}: ${movementBrl(report.totals[column.key])}`)
      .join(' · ');
  const regionText = movementRegionFilterText(query.region);
  const lines = [
    data.tenantName,
    `Período: ${periodText(query.from, query.to)} · Região: ${regionText} · Modo: ${MOVEMENT_MODE_LABELS[query.mode]}`,
    // Em duas linhas: numa só, valores grandes passariam da largura da página.
    totalsText(0, 3),
    totalsText(3, 6),
    'Total = Vendas - Comissão + Débitos - Créditos - Prêmios. Vendas pela data da venda, prêmios pela apuração, lançamentos pela data.',
  ];
  if (report.total > data.items.length) {
    lines.push(`Mostrando as primeiras ${data.items.length} de ${report.total} linhas.`);
  }
  const columns = movementPdfColumns(query.mode);
  const rows = data.items.map((row) => movementPdfRow(row, query.mode));
  if (rows.length > 0) {
    const label = query.mode === 'analytic' ? ['TOTAL', ''] : ['TOTAL'];
    rows.push([...label, ...moneyCells(report.totals)]);
  }
  return {
    title: 'Movimento Geral',
    lines,
    columns,
    rows,
    emptyText: 'Nenhum movimento no período.',
    footer: `Gerado em ${data.generatedAt}`,
  };
}
