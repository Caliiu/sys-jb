import type { AdminUserListItem } from '@sysjb/contracts';
import { formatCommission } from './commission';
import type { TablePdfColumn, TablePdfInput } from './table-pdf';
import { type UnitsQuery, dailyLimitText, unitsFilterParts } from './units';

/** Máximo de linhas no PDF (páginas de 100 da API); passando disso, o PDF avisa que mostra só as primeiras. */
export const UNITS_PDF_MAX_ROWS = 5000;

export const UNITS_PDF_COLUMNS: TablePdfColumn[] = [
  { header: 'Unidade', width: 190 },
  { header: 'Situação', width: 60 },
  { header: 'Região', width: 44 },
  { header: 'Comissão', width: 110 },
  { header: 'Promotor', width: 150 },
  { header: 'Milhar Brinde', width: 66 },
  { header: 'Reter prêmios', width: 66 },
  { header: 'Limite diário', width: 80, align: 'right' },
];

export interface UnitsPdfData {
  tenantName: string;
  query: UnitsQuery;
  /** Nome do promotor do filtro; null = todos. */
  promoterLabel: string | null;
  /** Total do filtro inteiro (da primeira página da API). */
  total: number;
  /** Linhas buscadas (até UNITS_PDF_MAX_ROWS). */
  items: AdminUserListItem[];
  /** "09/10/2026 14:30" */
  generatedAt: string;
}

/** Células de uma unidade, na ordem de UNITS_PDF_COLUMNS (como na tela). */
export const unitPdfRow = (unit: AdminUserListItem): string[] => [
  `${unit.displayId} | ${unit.name.toUpperCase()}`,
  unit.status === 'BLOCKED' ? 'Bloqueada' : 'Ativa',
  unit.region ?? '—',
  `${unit.quoteTable.label}, ${formatCommission(unit.unitCommissionBps)}`,
  unit.promoter ? `${unit.promoter.name.toUpperCase()} (${formatCommission(unit.promoter.commissionBps)})` : '—',
  unit.giftMilharEnabled ? 'Ligado' : 'Desligado',
  unit.retainPrizes ? 'Sim' : 'Não',
  dailyLimitText(unit),
];

/** Conteúdo do PDF da tela Unidades: os mesmos filtros e colunas da tela. */
export function unitsPdfContent(data: UnitsPdfData): TablePdfInput {
  const lines = [
    data.tenantName,
    unitsFilterParts(data.query, data.promoterLabel).join(' · '),
    `Unidades: ${data.total}`,
  ];
  if (data.total > data.items.length) {
    lines.push(`Mostrando as primeiras ${data.items.length} de ${data.total} unidades.`);
  }
  return {
    title: 'Unidades',
    lines,
    columns: UNITS_PDF_COLUMNS,
    rows: data.items.map(unitPdfRow),
    emptyText: 'Nenhuma unidade para esses filtros.',
    footer: `Gerado em ${data.generatedAt}`,
  };
}
