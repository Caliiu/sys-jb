import type { AdminDepositListItem, AdminWithdrawalListItem } from '@sysjb/contracts';
import { describe, expect, it } from 'vitest';
import { CONTENT_WIDTH, buildTablePdf } from './table-pdf';
import {
  depositPayerText,
  formatDocument,
  formatPixKey,
  walletExportHref,
  walletFilterParts,
  walletTotalPages,
  walletUnitText,
  withdrawalHolderName,
} from './wallet-movements-format';
import { parseWalletMovementsQuery } from './wallet-movements-query';
import {
  DEPOSITS_PDF_COLUMNS,
  WITHDRAWALS_PDF_COLUMNS,
  depositPdfRow,
  depositsCsv,
  depositsPdfContent,
  withdrawalPdfRow,
  withdrawalsCsv,
  withdrawalsPdfContent,
} from './wallet-movements-report';

const NOW = '2026-10-09T15:00:00.000Z';
const USER = { id: '11111111-1111-4111-8111-111111111111', displayId: 1020, name: 'José Ávila' };

const deposit = (over: Partial<AdminDepositListItem> = {}): AdminDepositListItem => ({
  id: 'd1',
  createdAt: '2026-10-09T12:05:00.000Z',
  paidAt: '2026-10-09T12:06:00.000Z',
  user: { ...USER, document: '12345678901' },
  gateway: 'MISTICPAY',
  destination: 'LOTTERIES',
  amountCents: 5000,
  status: 'PAID',
  providerTransactionId: 'E2E123456',
  payer: null,
  payerMatches: true,
  reviewReason: null,
  reviewedBy: null,
  reviewedAt: null,
  ...over,
});

const withdrawal = (over: Partial<AdminWithdrawalListItem> = {}): AdminWithdrawalListItem => ({
  id: 'w1',
  createdAt: '2026-10-09T12:05:00.000Z',
  paidAt: null,
  user: USER,
  amountCents: 10000,
  feeCents: 150,
  costCents: 10150,
  fromPrizesJbCents: 10000,
  fromPrizesGamesCents: 0,
  keyType: 'PHONE',
  keyValue: '11987654321',
  status: 'PAID',
  gateway: 'MISTICPAY',
  providerTransactionId: 'TX-9',
  failureReason: null,
  note: null,
  reviewedBy: null,
  reviewedAt: null,
  resolvedBy: null,
  resolvedAt: null,
  beneficiary: null,
  beneficiaryMatches: null,
  resolvable: false,
  ...over,
});

const base = {
  tenantName: 'Banca Teste',
  query: parseWalletMovementsQuery('deposits', { de: '2026-10-01', ate: '2026-10-09', status: 'pago' }, NOW),
  labels: { promoterLabel: null, playerLabel: null },
  generatedAt: '09/10/2026 12:00',
};

describe('wallet-movements-format', () => {
  it('documentos, chave Pix, unidade, titular, pagador e páginas', () => {
    expect(formatDocument('12345678901')).toBe('123.456.789-01');
    expect(formatDocument('12345678000199')).toBe('12.345.678/0001-99');
    expect(formatPixKey({ keyType: 'CPF', keyValue: '12345678901' })).toBe('123.456.789-01');
    expect(formatPixKey({ keyType: 'PHONE', keyValue: '11987654321' })).toBe('(11) 98765-4321');
    expect(formatPixKey({ keyType: 'EMAIL', keyValue: 'a@b.com' })).toBe('a@b.com');
    expect(walletUnitText(USER)).toBe('1020 | JOSÉ ÁVILA');
    expect(withdrawalHolderName(withdrawal())).toBe('José Ávila');
    expect(withdrawalHolderName(withdrawal({ beneficiary: { name: 'Outro', document: '1' } }))).toBe('Outro');
    expect(depositPayerText(deposit())).toBeNull();
    expect(depositPayerText(deposit({ payer: { name: 'Ana', document: '98765432100' } }))).toBe('Ana · 987.654.321-00');
    expect(depositPayerText(deposit({ payer: { name: null, document: '98765432100' } }))).toBe('987.654.321-00');
    expect(walletTotalPages(0, 25)).toBe(1);
    expect(walletTotalPages(51, 25)).toBe(3);
  });

  it('links do PDF e do CSV: filtros e pesquisa, sem a paginação', () => {
    const query = parseWalletMovementsQuery(
      'withdrawals',
      { de: '2026-10-01', ate: '2026-10-09', status: 'pago', search: 'TX', page: '3', pageSize: '50' },
      NOW,
    );
    expect(walletExportHref('withdrawals', query, 'pdf')).toBe(
      '/saques/pdf?de=2026-10-01&ate=2026-10-09&status=pago&search=TX',
    );
    expect(walletExportHref('deposits', query, 'csv')).toBe(
      '/depositos/exportar?de=2026-10-01&ate=2026-10-09&status=pago&search=TX',
    );
  });

  it('filtros por extenso (com nomes; sem eles, "filtrado")', () => {
    const query = parseWalletMovementsQuery(
      'deposits',
      { de: '2026-10-09', ate: '2026-10-09', apostador: USER.id, promotor: USER.id, search: 'abc' },
      NOW,
    );
    expect(walletFilterParts('deposits', query, { promoterLabel: '7 · Ana', playerLabel: null })).toEqual([
      'Período: 09/10/2026',
      'Unidade: Unidade filtrada',
      'Promotor: 7 · Ana',
      'Status: Todos',
      'Pesquisa: "abc"',
    ]);
  });
});

describe('CSV', () => {
  it('recargas: BOM, ";", CRLF, valores sem "R$", pagador e célula perigosa neutralizada', () => {
    const csv = depositsCsv([
      deposit(),
      deposit({
        id: 'd2',
        paidAt: null,
        status: 'REVIEW',
        user: { ...USER, name: '=HYPERLINK("x")', document: '12345678901' },
        reviewReason: 'PAYER_MISMATCH',
        payer: { name: 'Ana; Lima', document: '98765432100' },
        payerMatches: false,
        providerTransactionId: null,
        destination: 'GAMES',
      }),
    ]);
    expect(csv.startsWith('﻿ID;Data/Hora;Pago em;Unidade ID;Unidade;CPF;Valor;TxID;Origem;Gateway;Status')).toBe(true);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe(
      'd1;09/10/2026 09:05;09/10/2026 09:06;1020;José Ávila;123.456.789-01;50,00;E2E123456;Loterias;MisticPay;Pago;;;;',
    );
    expect(lines[2]).toContain(`;"'=HYPERLINK(""x"")";`);
    expect(lines[2]).toContain(';Games;MisticPay;Em análise;Pagador diferente do titular;"Ana; Lima";987.654.321-00;');
    expect(lines[3]).toBe('');
  });

  it('saques: titular, tipo e chave, valores, falha e motivo', () => {
    const csv = withdrawalsCsv([
      withdrawal({
        status: 'REJECTED',
        note: 'Conta divergente',
        reviewedBy: { id: 'o', name: 'Maria' },
        failureReason: 'GATEWAY_REJECTED',
      }),
    ]);
    const [header, row] = csv.replace('﻿', '').split('\r\n');
    expect(header!.split(';')).toEqual(expect.arrayContaining(['Valor', 'Taxa (custo da banca)', 'Custo total']));
    expect(header).not.toMatch(/líquido/i);
    expect(row).toBe(
      [
        'w1',
        '09/10/2026 09:05',
        '',
        '1020',
        'José Ávila',
        'José Ávila',
        '',
        'Celular',
        '(11) 98765-4321',
        'TX-9',
        'MisticPay',
        '100,00',
        '1,50',
        '101,50',
        '100,00',
        '0,00',
        'Recusado',
        'O gateway recusou o envio',
        'Conta divergente',
        'Maria',
        '',
      ].join(';'),
    );
  });
});

describe('PDF', () => {
  it('colunas cabem na página', () => {
    const sum = (columns: { width: number }[]) => columns.reduce((total, c) => total + c.width, 0);
    expect(sum(DEPOSITS_PDF_COLUMNS)).toBeLessThanOrEqual(CONTENT_WIDTH);
    expect(sum(WITHDRAWALS_PDF_COLUMNS)).toBeLessThanOrEqual(CONTENT_WIDTH);
  });

  it('recargas: filtros, total pago, linha de total e aviso de corte', () => {
    expect(depositPdfRow(deposit())).toEqual([
      '09/10/26 09:05',
      '1020 | JOSÉ ÁVILA',
      '123.456.789-01',
      'R$ 50,00',
      'E2E123456',
      'Loterias',
      'MisticPay',
      'Pago',
    ]);
    const content = depositsPdfContent({ ...base, totals: { total: 3, paidTotalCents: 5000 }, items: [deposit()] });
    expect(content.title).toBe('Recargas');
    expect(content.lines).toEqual([
      'Banca Teste',
      'Período: 01/10/2026 a 09/10/2026 · Unidade: Todas · Promotor: Todos',
      'Status: Pago',
      'Recargas: 3 · Total pago: R$ 50,00',
      'Mostrando as primeiras 1 de 3 linhas (mais recentes).',
    ]);
    expect(content.rows.at(-1)).toEqual(['TOTAL PAGO', '', '', 'R$ 50,00', '', '', '', '']);
    const empty = depositsPdfContent({ ...base, totals: { total: 0, paidTotalCents: 0 }, items: [] });
    expect(empty.rows).toEqual([]);
    expect(empty.emptyText).toBe('Nenhuma recarga no período com esses filtros.');
    expect(new TextDecoder('latin1').decode(buildTablePdf(content).slice(0, 8))).toBe('%PDF-1.4');
  });

  it('saques: conta, valores e totais pagos (valor, taxa, custo total)', () => {
    expect(withdrawalPdfRow(withdrawal())).toEqual([
      '09/10/26 09:05',
      '1020 | JOSÉ ÁVILA',
      'José Ávila · Celular (11) 98765-4321',
      'TX-9',
      'MisticPay',
      'R$ 100,00',
      'R$ 1,50',
      'R$ 101,50',
      'Pago',
    ]);
    expect(withdrawalPdfRow(withdrawal({ gateway: null, providerTransactionId: null }))[3]).toBe('—');
    const content = withdrawalsPdfContent({
      ...base,
      query: { ...base.query, status: 'nao-pago', search: 'TX' },
      labels: { promoterLabel: null, playerLabel: '1020 | José Ávila' },
      totals: { total: 1, paidTotalCents: 10000, paidFeesCents: 150, paidCostCents: 10150 },
      items: [withdrawal()],
    });
    expect(content.title).toBe('Saques');
    expect(content.lines.slice(2)).toEqual([
      'Status: Não pago · Pesquisa: "TX"',
      'Saques: 1 · Pagos: valor R$ 100,00 · taxa (custo da banca) R$ 1,50 · custo total R$ 101,50',
    ]);
    expect(content.rows.at(-1)).toEqual(['TOTAL PAGO', '', '', '', '', 'R$ 100,00', 'R$ 1,50', 'R$ 101,50', '']);
  });
});
