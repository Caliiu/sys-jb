import type { AdminMovementReport, AdminMovementRow } from '@sysjb/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMovementQuery } from '@/lib/admin/movement-query';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() };
const redirect = vi.fn((href: string) => {
  throw new Error(`redirect:${href}`);
});
vi.mock('@/app/admin/actions', () => ({ searchPlayersAction: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/relatorios/movimento-geral',
  redirect: (href: string) => redirect(href),
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const gate = { ok: true as const, session: { operator: { permissions: ['operation.read'] } } };
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { movementReport: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { Movement, movementPdfHref, showingText } = await import('./index');
const { default: MovementPage } = await import('@/app/admin/(panel)/relatorios/movimento-geral/page');

const NOW = '2026-10-09T15:00:00.000Z';
const TODAY = '2026-10-09';
const BASE = '/relatorios/movimento-geral';
const UNIT_ID = '11111111-1111-4111-8111-111111111111';

const money = (over: Partial<AdminMovementRow> = {}): AdminMovementRow => ({
  region: 'SP',
  unit: null,
  salesCents: 100000,
  commissionCents: 10000,
  debitsCents: 500,
  creditsCents: 2000,
  prizesCents: 30000,
  totalCents: 58500,
  ...over,
});

const SYNTHETIC = [
  money(),
  money({
    region: null,
    salesCents: 1000,
    commissionCents: 100,
    debitsCents: 0,
    creditsCents: 0,
    prizesCents: 5000,
    totalCents: -4100,
  }),
];

const ANALYTIC = [money({ region: 'RJ', unit: { id: UNIT_ID, displayId: 1020, name: 'José Ávila' } })];

const report = (over: Partial<AdminMovementReport> = {}): AdminMovementReport => ({
  items: SYNTHETIC,
  page: 1,
  pageSize: 10,
  total: 2,
  totalPages: 1,
  from: TODAY,
  to: TODAY,
  mode: 'synthetic',
  region: null,
  totals: {
    salesCents: 101000,
    commissionCents: 10100,
    debitsCents: 500,
    creditsCents: 2000,
    prizesCents: 35000,
    totalCents: 54400,
  },
  regions: ['RJ', 'SP', null],
  ...over,
});

function renderMovement(raw: Record<string, string> = {}, over: Partial<AdminMovementReport> = {}) {
  const query = parseMovementQuery(raw, NOW);
  return render(<Movement query={query} nowIso={NOW} today={TODAY} report={report(over)} />);
}

const table = () => screen.getByRole('table', { name: 'Movimento geral' });
const headers = () =>
  within(table())
    .getAllByRole('columnheader')
    .map((h) => h.textContent);
const rowCells = (row: HTMLElement) => within(row).getAllByRole('cell');
const bodyRows = () => within(table()).getAllByRole('row').slice(1, -1);
const footerRow = () => within(table()).getByRole('row', { name: 'Total do período' });

beforeEach(() => {
  vi.clearAllMocks();
  gate.session.operator.permissions = ['operation.read'];
});

describe('Movimento Geral: filtros', () => {
  it('mostra os filtros da URL e Pesquisar navega com eles, desde a primeira página, mantendo ordem e tamanho', async () => {
    renderMovement({
      de: '2026-10-01',
      ate: '2026-10-08',
      regiao: 'sp',
      ordem: 'total',
      dir: 'asc',
      pageSize: '25',
      page: '3',
    });
    const filters = screen.getByRole('form', { name: 'Filtros' });
    expect(within(filters).getByRole('button', { name: 'Período' })).toHaveTextContent('01/10/2026 a 08/10/2026');
    expect(within(filters).getByRole('combobox', { name: 'Região' })).toHaveTextContent('SP · São Paulo');
    expect(within(filters).getByRole('combobox', { name: 'Modo' })).toHaveTextContent('Sintético');

    await userEvent.click(within(filters).getByRole('combobox', { name: 'Modo' }));
    await userEvent.click(screen.getByRole('option', { name: 'Analítico' }));
    await userEvent.click(within(filters).getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith(
      `${BASE}?de=2026-10-01&ate=2026-10-08&regiao=SP&modo=analitico&ordem=total&dir=asc&pageSize=25`,
    );
    expect(within(filters).getByRole('link', { name: 'Limpar' })).toHaveAttribute('href', BASE);
  });

  it('regiões: todas, as do relatório (com o nome da UF) e Sem região', async () => {
    renderMovement();
    const filters = screen.getByRole('form', { name: 'Filtros' });
    expect(within(filters).getByRole('combobox', { name: 'Região' })).toHaveTextContent('Todas as regiões');
    await userEvent.click(within(filters).getByRole('combobox', { name: 'Região' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Todas as regiões',
      'RJ · Rio de Janeiro',
      'SP · São Paulo',
      'Sem região',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Sem região' }));
    await userEvent.click(within(filters).getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith(`${BASE}?de=2026-10-09&ate=2026-10-09&regiao=sem`);
  });

  it('UF da URL sem movimento continua escolhível', async () => {
    renderMovement({ regiao: 'BA' }, { regions: ['SP'], items: [], total: 0, totalPages: 0 });
    const region = screen.getByRole('combobox', { name: 'Região' });
    expect(region).toHaveTextContent('BA · Bahia');
  });

  it('atalhos de período (7D) preenchem o intervalo', async () => {
    renderMovement();
    const filters = screen.getByRole('form', { name: 'Filtros' });
    await userEvent.click(
      within(filters).getByRole('button', { name: '7D' }),
    );
    await userEvent.click(within(filters).getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith(`${BASE}?de=2026-10-03&ate=2026-10-09`);
  });
});

describe('Movimento Geral: tabela', () => {
  it('sintético: região e valores; comissão, créditos e prêmios em vermelho; total negativo em vermelho', () => {
    renderMovement();
    expect(headers()).toEqual(['Região', 'Vendas', 'Comissão', 'Débitos', 'Créditos', 'Prêmios', 'Total']);
    const [sp, none] = bodyRows();
    const cells = rowCells(sp!);
    expect(cells.map((c) => c.textContent)).toEqual([
      'SP · São Paulo',
      'R$ 1.000,00',
      'R$ 100,00',
      'R$ 5,00',
      'R$ 20,00',
      'R$ 300,00',
      'R$ 585,00',
    ]);
    const red = (cell: HTMLElement) => cell.querySelector('.text-destructive') !== null;
    expect(cells.map(red)).toEqual([false, false, true, false, true, true, false]);
    const noneCells = rowCells(none!);
    expect(noneCells[0]).toHaveTextContent('Sem região');
    expect(noneCells[6]).toHaveTextContent('-R$ 41,00');
    expect(red(noneCells[6]!)).toBe(true);
    // Zero não fica vermelho (créditos R$ 0,00).
    expect(noneCells[4]).toHaveTextContent('R$ 0,00');
    expect(red(noneCells[4]!)).toBe(false);
  });

  it('linha de totais com os totais do filtro inteiro (não só da página)', () => {
    renderMovement({}, { total: 30, totalPages: 3 });
    expect(rowCells(footerRow()).map((c) => c.textContent)).toEqual([
      'Total do período (todas as linhas)',
      'R$ 1.010,00',
      'R$ 101,00',
      'R$ 5,00',
      'R$ 20,00',
      'R$ 350,00',
      'R$ 544,00',
    ]);
  });

  it('analítico: unidade com link para a unidade, região e valores; total ocupa duas colunas', () => {
    renderMovement({ modo: 'analitico' }, { mode: 'analytic', items: ANALYTIC, total: 1 });
    expect(headers()).toEqual(['Unidade', 'Região', 'Vendas', 'Comissão', 'Débitos', 'Créditos', 'Prêmios', 'Total']);
    const [row] = bodyRows();
    expect(within(row!).getByRole('link', { name: '1020 | José Ávila' })).toHaveAttribute(
      'href',
      `/unidades?unidade=${UNIT_ID}`,
    );
    expect(rowCells(row!)[1]).toHaveTextContent('RJ · Rio de Janeiro');
    expect(rowCells(footerRow())[0]).toHaveAttribute('colspan', '2');
  });

  it('cabeçalhos ordenam pela URL: outra coluna começa decrescente; a mesma inverte', () => {
    renderMovement({ ordem: 'vendas', dir: 'desc', page: '2' }, { page: 2, totalPages: 3, total: 25 });
    expect(screen.getByRole('link', { name: 'Ordenar por Vendas, decrescente' })).toHaveAttribute(
      'href',
      `${BASE}?de=2026-10-09&ate=2026-10-09&ordem=vendas&dir=asc`,
    );
    expect(screen.getByRole('link', { name: 'Ordenar por Total' })).toHaveAttribute(
      'href',
      `${BASE}?de=2026-10-09&ate=2026-10-09&ordem=total&dir=desc`,
    );
  });

  it('financeiro exibe saldo anterior e final nas últimas colunas', () => {
    const query = { ...parseMovementQuery({ modo: 'analitico' }, NOW), unitFinance: true };
    const items = [{ ...ANALYTIC[0]!, openingBalanceCents: -345, closingBalanceCents: 0 }];
    render(<Movement query={query} nowIso={NOW} today={TODAY} report={report({ mode: 'analytic', items, total: 1 })} />);
    const finance = within(screen.getByRole('table', { name: 'Financeiro das unidades' }));
    expect(finance.getAllByRole('columnheader').slice(-2).map((cell) => cell.textContent)).toEqual(['Saldo Ant.', 'Saldo']);
    const cells = rowCells(finance.getAllByRole('row')[1]!);
    expect(cells.at(-2)).toHaveTextContent(/R\$\s*-3,45/);
    expect(cells.at(-1)).toHaveTextContent(/R\$\s*0,00/);
  });

  it('pesquisa filtra só a página aberta; sem movimento avisa', async () => {
    const { unmount } = renderMovement();
    expect(screen.getByText('Mostrando 1 até 2 de 2 registros')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Pesquisar nesta página' }), 'paulo');
    expect(bodyRows()).toHaveLength(1);
    // Com pesquisa, a contagem é a da página filtrada; os totais continuam os do período.
    expect(screen.getByText('1 de 2 desta página (filtro da pesquisa)')).toBeInTheDocument();
    expect(screen.queryByText(/Mostrando/)).not.toBeInTheDocument();
    expect(rowCells(footerRow())[1]).toHaveTextContent('R$ 1.010,00');
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Pesquisar nesta página' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Pesquisar nesta página' }), 'xyz');
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma linha desta página bate com a pesquisa.');
    unmount();

    renderMovement({}, { items: [], total: 0, totalPages: 0 });
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum movimento no período.');
    expect(within(table()).queryByRole('row', { name: 'Total do período' })).not.toBeInTheDocument();
  });

  it('Imprimir e PDF com os filtros (sem paginação); explica a fórmula do total', () => {
    renderMovement(
      { regiao: 'sem', modo: 'analitico', ordem: 'premios', dir: 'asc', pageSize: '50', page: '2' },
      { page: 2, totalPages: 3 },
    );
    expect(screen.getByRole('button', { name: 'Imprimir' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute(
      'href',
      `${BASE}/pdf?de=2026-10-09&ate=2026-10-09&regiao=sem&modo=analitico&ordem=premios&dir=asc`,
    );
    expect(screen.getByText(/Total = Vendas − Comissão \+ Débitos − Créditos − Prêmios/)).toHaveTextContent(
      'prêmios pela data da apuração',
    );
  });
});

describe('Movimento Geral: impressão', () => {
  it('linha só da impressão com período, região, modo e quando foi gerado; ícones de ordenação somem', () => {
    const { container } = renderMovement({ de: '2026-10-01', ate: '2026-10-08', regiao: 'sem', modo: 'analitico' });
    const header = container.querySelector('[data-print-header]')!;
    expect(header).toHaveClass('hidden', 'print:block');
    expect(header).toHaveTextContent(
      'Período: 01/10/2026 a 08/10/2026 · Região: Sem região · Modo: Analítico · Gerado em 09/10/2026 12:00',
    );
    const icons = within(table())
      .getAllByRole('columnheader')
      .flatMap((h) => [...h.querySelectorAll('svg')]);
    expect(icons.length).toBe(6);
    for (const icon of icons) expect(icon).toHaveClass('print:hidden');
  });
});

describe('Movimento Geral: paginação', () => {
  it('"Mostrando X até Y de Z registros"', () => {
    expect(showingText(1, 10, 0)).toBe('Nenhum registro');
    expect(showingText(1, 10, 1)).toBe('Mostrando 1 até 1 de 1 registro');
    expect(showingText(3, 10, 25)).toBe('Mostrando 21 até 25 de 25 registros');
  });

  it('links das páginas com os filtros e resultados por página na barra (10/25/50/100)', async () => {
    renderMovement({ regiao: 'SP', page: '2' }, { page: 2, totalPages: 3, total: 25 });
    expect(screen.getByText('Mostrando 11 até 20 de 25 registros')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Paginação' });
    expect(within(nav).getByRole('link', { name: 'Próxima página' })).toHaveAttribute(
      'href',
      `${BASE}?de=2026-10-09&ate=2026-10-09&regiao=SP&page=3`,
    );
    expect(within(nav).queryByRole('combobox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Resultados por página' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['10', '25', '50', '100']);
    await userEvent.click(screen.getByRole('option', { name: '50' }));
    expect(router.push).toHaveBeenCalledWith(`${BASE}?de=2026-10-09&ate=2026-10-09&regiao=SP&pageSize=50`);
  });

  it('link do PDF ignora página e tamanho', () => {
    const query = parseMovementQuery({ de: TODAY, ate: TODAY, page: '4', pageSize: '100' }, NOW);
    expect(movementPdfHref(query)).toBe(`${BASE}/pdf?de=2026-10-09&ate=2026-10-09`);
  });
});

describe('Movimento Geral: página do servidor', () => {
  // A página lê o relógio do servidor; congela Date (só ele) para "hoje" não depender do dia em que roda.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const searchParams = (raw: Record<string, string>) => Promise.resolve(raw);

  it('sem operation.read: 403 do template, sem consultar a API', async () => {
    gate.session.operator.permissions = ['users.read', 'tickets.read'];
    render(await MovementPage({ searchParams: searchParams({}) }));
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(api.movementReport).not.toHaveBeenCalled();
  });

  it('padrão: hoje, sintético, 10 por página', async () => {
    api.movementReport.mockResolvedValue({ ok: true, data: report() });
    render(await MovementPage({ searchParams: searchParams({}) }));
    expect(api.movementReport).toHaveBeenCalledWith(gate.session, {
      from: TODAY,
      to: TODAY,
      region: '',
      mode: 'synthetic',
      page: 1,
      pageSize: 10,
      sort: '',
      dir: 'desc',
    });
    expect(screen.getByRole('heading', { name: 'Movimento Geral' })).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(2);
  });

  it('página além do fim leva à última; 403 da API mostra o 403; outra falha avisa', async () => {
    api.movementReport.mockResolvedValue({ ok: true, data: report({ page: 9, totalPages: 4 }) });
    await expect(MovementPage({ searchParams: searchParams({ de: TODAY, ate: TODAY, page: '9' }) })).rejects.toThrow(
      `redirect:${BASE}?de=2026-10-09&ate=2026-10-09&page=4`,
    );

    api.movementReport.mockResolvedValue({ ok: false, status: 403, error: { code: 'FORBIDDEN', message: 'x' } });
    const forbidden = render(await MovementPage({ searchParams: searchParams({}) }));
    expect(screen.getByText('403')).toBeInTheDocument();
    forbidden.unmount();

    api.movementReport.mockResolvedValue({ ok: false, status: 503, error: { code: 'UNAUTHORIZED', message: 'x' } });
    render(await MovementPage({ searchParams: searchParams({}) }));
    expect(screen.getByText('Não foi possível carregar o movimento geral')).toBeInTheDocument();
  });
});
