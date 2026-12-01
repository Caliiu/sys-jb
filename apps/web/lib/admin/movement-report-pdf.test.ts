import type { AdminMovementRow, MovementTotals } from '@sysjb/contracts';
import { describe, expect, it } from 'vitest';
import { movementPdfColumns, movementPdfContent } from './movement-report-pdf';
import { CONTENT_WIDTH, buildTablePdf } from './table-pdf';

const TOTALS: MovementTotals = {
  salesCents: 101000,
  commissionCents: 10100,
  debitsCents: 500,
  creditsCents: 2000,
  prizesCents: 135000,
  totalCents: -45600,
};

const row = (over: Partial<AdminMovementRow> = {}): AdminMovementRow => ({
  region: 'SP',
  unit: null,
  ...TOTALS,
  ...over,
});

const base = {
  tenantName: 'Banca Aurora',
  query: { from: '2026-10-01', to: '2026-10-08', mode: 'synthetic' as const, region: '' as const },
  report: { total: 2, totals: TOTALS },
  generatedAt: '09/10/2026 14:30',
};

describe('PDF do Movimento Geral', () => {
  it('colunas cabem na página nos dois modos', () => {
    for (const mode of ['synthetic', 'analytic'] as const) {
      const width = movementPdfColumns(mode).reduce((sum, column) => sum + column.width, 0);
      expect(width).toBeLessThanOrEqual(CONTENT_WIDTH);
    }
  });

  it('sintético: filtros, totais, fórmula, linhas e a linha TOTAL', () => {
    const content = movementPdfContent({ ...base, items: [row(), row({ region: null })] });
    expect(content.title).toBe('Movimento Geral');
    expect(content.lines).toEqual([
      'Banca Aurora',
      'Período: 01/10/2026 a 08/10/2026 · Região: Todas as regiões · Modo: Sintético',
      'Vendas: R$ 1.010,00 · Comissão: R$ 101,00 · Débitos: R$ 5,00',
      'Créditos: R$ 20,00 · Prêmios: R$ 1.350,00 · Total: -R$ 456,00',
      expect.stringContaining('Total = Vendas - Comissão + Débitos - Créditos - Prêmios.'),
    ]);
    expect(content.columns.map((c) => c.header)).toEqual([
      'Região',
      'Vendas',
      'Comissão',
      'Débitos',
      'Créditos',
      'Prêmios',
      'Total',
    ]);
    expect(content.rows).toEqual([
      ['SP · São Paulo', 'R$ 1.010,00', 'R$ 101,00', 'R$ 5,00', 'R$ 20,00', 'R$ 1.350,00', '-R$ 456,00'],
      ['Sem região', 'R$ 1.010,00', 'R$ 101,00', 'R$ 5,00', 'R$ 20,00', 'R$ 1.350,00', '-R$ 456,00'],
      ['TOTAL', 'R$ 1.010,00', 'R$ 101,00', 'R$ 5,00', 'R$ 20,00', 'R$ 1.350,00', '-R$ 456,00'],
    ]);
    expect(content.footer).toBe('Gerado em 09/10/2026 14:30');
  });

  it('analítico: unidade e região; filtro Sem região; avisa quando corta as linhas', () => {
    const content = movementPdfContent({
      ...base,
      query: { ...base.query, mode: 'analytic', region: 'none' },
      report: { total: 7000, totals: TOTALS },
      items: [row({ region: null, unit: { id: 'u1', displayId: 1020, name: 'José Ávila' } })],
    });
    expect(content.lines[1]).toBe('Período: 01/10/2026 a 08/10/2026 · Região: Sem região · Modo: Analítico');
    expect(content.lines.at(-1)).toBe('Mostrando as primeiras 1 de 7000 linhas.');
    expect(content.rows[0]!.slice(0, 2)).toEqual(['1020 | JOSÉ ÁVILA', 'Sem região']);
    expect(content.rows[1]!.slice(0, 3)).toEqual(['TOTAL', '', 'R$ 1.010,00']);
  });

  it('sem linhas: sem a linha TOTAL; o PDF é gerado', () => {
    const content = movementPdfContent({ ...base, report: { total: 0, totals: TOTALS }, items: [] });
    expect(content.rows).toEqual([]);
    expect(content.emptyText).toBe('Nenhum movimento no período.');
    const pdf = new TextDecoder('latin1').decode(buildTablePdf(content));
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toContain('Movimento Geral');
  });
});
