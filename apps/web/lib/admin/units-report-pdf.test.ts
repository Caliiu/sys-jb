import type { AdminUserListItem } from '@sysjb/contracts';
import { describe, expect, it } from 'vitest';
import { CONTENT_WIDTH, buildTablePdf } from './table-pdf';
import { parseUnitsQuery, unitsFilterParts, unitsPdfHref, unitsPromoterLabel } from './units';
import { UNITS_PDF_COLUMNS, unitPdfRow, unitsPdfContent } from './units-report-pdf';

const PROMOTER = '33333333-3333-4333-8333-333333333333';

const unit = (over: Partial<AdminUserListItem> = {}): AdminUserListItem => ({
  id: '11111111-1111-4111-8111-111111111111',
  displayId: 1020,
  name: 'José Ávila',
  document: '12345678909',
  phone: '21999990000',
  status: 'ACTIVE',
  createdAt: '2026-01-10T12:00:00.000Z',
  referredBy: null,
  promoter: null,
  region: 'RJ',
  unitCommissionBps: 1250,
  quoteTable: { id: 't1', name: 'Tabela VIP', label: '900/1/9000', isDefault: false, own: true },
  giftMilharEnabled: true,
  retainPrizes: false,
  dailyLimitEnabled: true,
  dailyLimitCents: 50000,
  ...over,
});

const base = {
  tenantName: 'Banca Teste',
  query: parseUnitsQuery({}),
  promoterLabel: null,
  total: 1,
  items: [unit()],
  generatedAt: '09/10/2026 14:30',
};

describe('conteúdo do PDF das unidades', () => {
  it('cabeçalho com banca, filtros e total; linhas como a tela', () => {
    const content = unitsPdfContent(base);
    expect(content.title).toBe('Unidades');
    expect(content.lines).toEqual(['Banca Teste', 'Situação: Ativas · Promotor: Todos os promotores', 'Unidades: 1']);
    expect(content.footer).toBe('Gerado em 09/10/2026 14:30');
    expect(content.rows).toEqual([
      ['1020 | JOSÉ ÁVILA', 'Ativa', 'RJ', '900/1/9000, 12,5%', '—', 'Ligado', 'Não', 'R$ 500,00'],
    ]);
  });

  it('bloqueada, sem região, com promotor e sem limite', () => {
    const row = unitPdfRow(
      unit({
        status: 'BLOCKED',
        region: null,
        promoter: { id: PROMOTER, displayId: 7, name: 'Ana Souza', commissionBps: 700 },
        giftMilharEnabled: false,
        retainPrizes: true,
        dailyLimitEnabled: false,
      }),
    );
    expect(row.slice(1)).toEqual([
      'Bloqueada',
      '—',
      '900/1/9000, 12,5%',
      'ANA SOUZA (7%)',
      'Desligado',
      'Sim',
      'Sem limite',
    ]);
  });

  it('busca, situação, promotor e corte de linhas entram no cabeçalho', () => {
    const content = unitsPdfContent({
      ...base,
      query: parseUnitsQuery({ search: 'jo', situacao: 'todas', promotor: PROMOTER }),
      promoterLabel: '7 · Ana',
      total: 6000,
      items: Array.from({ length: 5000 }, () => unit()),
    });
    expect(content.lines).toContain('Busca: jo · Situação: Todas · Promotor: 7 · Ana');
    expect(content.lines).toContain('Mostrando as primeiras 5000 de 6000 unidades.');
  });

  it('as colunas cabem no A4 deitado e o PDF é gerado', () => {
    expect(UNITS_PDF_COLUMNS.reduce((sum, c) => sum + c.width, 0)).toBeLessThanOrEqual(CONTENT_WIDTH);
    const text = new TextDecoder('latin1').decode(buildTablePdf(unitsPdfContent(base)));
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('Unidades');
  });
});

describe('filtros das unidades no papel e no PDF', () => {
  it('link do PDF leva os filtros, sem paginação', () => {
    expect(unitsPdfHref(parseUnitsQuery({}))).toBe('/unidades/pdf');
    expect(
      unitsPdfHref(
        parseUnitsQuery({ search: 'ana', situacao: 'bloqueadas', promotor: PROMOTER, page: '3', pageSize: '50' }),
      ),
    ).toBe(`/unidades/pdf?search=ana&situacao=bloqueadas&promotor=${PROMOTER}`);
  });

  it('nome do promotor: das opções, "Promotor filtrado" sem elas, null sem filtro', () => {
    const options = [{ id: PROMOTER, displayId: 7, name: 'Ana' }];
    expect(unitsPromoterLabel(PROMOTER, options)).toBe('7 · Ana');
    expect(unitsPromoterLabel(PROMOTER, null)).toBe('Promotor filtrado');
    expect(unitsPromoterLabel('', options)).toBeNull();
    expect(unitsFilterParts(parseUnitsQuery({ situacao: 'bloqueadas' }), null)).toEqual([
      'Situação: Bloqueadas',
      'Promotor: Todos os promotores',
    ]);
  });
});
