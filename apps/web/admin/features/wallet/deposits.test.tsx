import type { AdminDepositList, AdminDepositListItem } from '@sysjb/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseWalletMovementsQuery } from '@/lib/admin/wallet-movements-query';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
const redirect = vi.fn((href: string) => {
  throw new Error(`redirect:${href}`);
});
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/depositos',
  redirect: (href: string) => redirect(href),
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const actions = { searchPlayersAction: vi.fn(), reviewDepositAction: vi.fn() };
vi.mock('@/app/admin/actions', () => ({
  searchPlayersAction: (...args: unknown[]) => actions.searchPlayersAction(...args),
  reviewDepositAction: (...args: unknown[]) => actions.reviewDepositAction(...args),
}));

const gate = { ok: true as const, session: { operator: { permissions: ['users.read'] } } };
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { listDeposits: vi.fn(), listPromoterOptions: vi.fn(), getUser: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { Deposits } = await import('./deposits');
const { default: DepositsPage } = await import('@/app/admin/(panel)/depositos/page');

const NOW = '2026-10-09T15:00:00.000Z';
const TODAY = '2026-10-09';
const PLAYER = { id: '11111111-1111-4111-8111-111111111111', displayId: 1020, name: 'José Ávila' };
const PROMOTER = { id: '33333333-3333-4333-8333-333333333333', displayId: 7, name: 'Ana Promo' };
const REVIEW_ID = '55555555-5555-4555-8555-555555555555';

const deposit = (over: Partial<AdminDepositListItem> = {}): AdminDepositListItem => ({
  id: '44444444-4444-4444-8444-444444444444',
  createdAt: '2026-10-09T12:05:00.000Z',
  paidAt: '2026-10-09T12:06:00.000Z',
  user: { ...PLAYER, document: '12345678901' },
  gateway: 'MISTICPAY',
  destination: 'LOTTERIES',
  amountCents: 5000,
  status: 'PAID',
  providerTransactionId: 'E2E00001234567890ABCDEF',
  payer: null,
  payerMatches: true,
  reviewReason: null,
  reviewedBy: null,
  reviewedAt: null,
  ...over,
});

const ITEMS = [
  deposit(),
  deposit({
    id: REVIEW_ID,
    status: 'REVIEW',
    paidAt: null,
    destination: 'GAMES',
    amountCents: 2000,
    reviewReason: 'PAYER_MISMATCH',
    payer: { name: 'Carlos Pagador', document: '98765432100' },
    payerMatches: false,
  }),
  deposit({
    id: '66666666-6666-4666-8666-666666666666',
    status: 'PENDING',
    paidAt: null,
    providerTransactionId: null,
  }),
];

const list = (over: Partial<AdminDepositList> = {}): AdminDepositList => ({
  items: ITEMS,
  total: 3,
  page: 1,
  pageSize: 25,
  paidTotalCents: 5000,
  ...over,
});

function renderDeposits(raw: Record<string, string> = {}, data: AdminDepositList = list(), canManage = false) {
  return render(
    <Deposits
      query={parseWalletMovementsQuery('deposits', raw, NOW)}
      nowIso={NOW}
      today={TODAY}
      promoters={[PROMOTER]}
      player={raw.apostador ? PLAYER : null}
      list={data}
      canManage={canManage}
    />,
  );
}

const table = () => screen.getByRole('table', { name: 'Recargas' });
const bodyRows = () => within(table()).getAllByRole('row').slice(1, -1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((c) => c.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  gate.session.operator.permissions = ['users.read'];
});

describe('Recargas: filtros', () => {
  it('mostra os filtros da URL; Pesquisar navega com eles (mantendo a pesquisa e o tamanho)', async () => {
    renderDeposits({
      de: '2026-10-01',
      ate: '2026-10-08',
      promotor: PROMOTER.id,
      apostador: PLAYER.id,
      status: 'em-analise',
      search: 'E2E',
      page: '2',
      pageSize: '50',
    });
    const filters = screen.getByRole('form', { name: 'Filtros' });
    expect(within(filters).getByRole('button', { name: 'Período' })).toHaveTextContent('01/10/2026 a 08/10/2026');
    expect(within(filters).getByRole('combobox', { name: 'Unidades' })).toHaveTextContent('1020 | José Ávila');
    expect(within(filters).getByRole('combobox', { name: 'Cobradores' })).toHaveTextContent('7 · Ana Promo');
    expect(within(filters).getByRole('combobox', { name: 'Status' })).toHaveTextContent('Em análise');

    await userEvent.click(within(filters).getByRole('combobox', { name: 'Status' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Todos',
      'Pendente',
      'Em análise',
      'Pago',
      'Expirado',
      'Cancelado',
      'Recusado',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Pago' }));
    await userEvent.click(within(filters).getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith(
      `/depositos?de=2026-10-01&ate=2026-10-08&apostador=${PLAYER.id}&status=pago&search=E2E&promotor=${PROMOTER.id}&pageSize=50`,
    );
    expect(within(filters).getByRole('link', { name: 'Limpar' })).toHaveAttribute('href', '/depositos');
  });

  it('período: atalhos e unidade "todas" por padrão', async () => {
    renderDeposits();
    const filters = screen.getByRole('form', { name: 'Filtros' });
    expect(within(filters).getByRole('combobox', { name: 'Unidades' })).toHaveTextContent('Todas as unidades');
    await userEvent.click(within(filters).getByRole('button', { name: 'Período' }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Atalhos de período' })).getByText('7D'));
    await userEvent.click(within(filters).getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith('/depositos?de=2026-10-03&ate=2026-10-09');
  });
});

describe('Recargas: tabela', () => {
  it('colunas, unidade com CPF, TxID cortado com copiar, origem, gateway, status e motivo da análise', async () => {
    const user = userEvent.setup();
    renderDeposits();
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Data/Hora', 'Unidade', 'Valor', 'TxID', 'Origem', 'Gateway', 'Status']);
    const [paid, review, pending] = bodyRows();
    expect(cells(paid!)).toEqual([
      '09/10/26 09:05',
      '1020 | José Ávila123.456.789-01',
      'R$ 50,00',
      'E2E00001234567890ABCDEF',
      'Loterias',
      'MisticPay',
      'Pago',
    ]);
    expect(within(paid!).getByRole('link', { name: /José Ávila/ })).toHaveAttribute(
      'href',
      `/unidades?unidade=${PLAYER.id}`,
    );
    expect(within(paid!).getByText('E2E00001234567890ABCDEF')).toHaveAttribute('title', 'E2E00001234567890ABCDEF');
    await user.click(within(paid!).getByRole('button', { name: 'Copiar TxID' }));
    expect(await navigator.clipboard.readText()).toBe('E2E00001234567890ABCDEF');

    expect(cells(review!)[4]).toBe('Games');
    expect(cells(review!)[6]).toBe('Em análisePagador diferente do titularPagador: Carlos Pagador · 987.654.321-00');
    expect(cells(pending!)[3]).toBe('—');
    expect(cells(pending!)[6]).toBe('Pendente');
    // Sem payments.manage: sem as ações.
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
  });

  it('pagador oculto para o perfil (payer null): só o motivo; quem decidiu aparece', () => {
    renderDeposits(
      {},
      list({
        items: [
          deposit({ status: 'REVIEW', reviewReason: 'PAYER_UNKNOWN', payer: null, payerMatches: null }),
          deposit({
            id: REVIEW_ID,
            status: 'REJECTED',
            reviewReason: 'PAYER_MISMATCH',
            payerMatches: false,
            reviewedBy: { id: 'o1', name: 'Maria' },
            reviewedAt: '2026-10-09T13:00:00.000Z',
          }),
        ],
        total: 2,
      }),
    );
    const [unknown, rejected] = bodyRows();
    expect(cells(unknown!)[6]).toBe('Em análisePagador desconhecido (o gateway não informou)');
    expect(cells(rejected!)[6]).toBe('RecusadoPagador diferente do titularRecusada por Maria em 09/10/26 10:00');
  });

  it('total pago do período no rodapé e "Mostrando X até Y de Z registros"', () => {
    renderDeposits({ page: '2' }, list({ page: 2, total: 28, paidTotalCents: 123456 }));
    const footer = screen.getByRole('row', { name: 'Total pago do período' });
    expect(cells(footer)).toEqual(['Total pago do período', 'R$ 1.234,56', '']);
    expect(screen.getByText('Mostrando 26 até 28 de 28 registros')).toBeInTheDocument();
  });

  it('sem recargas: aviso e sem rodapé', () => {
    renderDeposits({}, list({ items: [], total: 0, paidTotalCents: 0 }));
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma recarga no período com esses filtros.');
    expect(screen.queryByRole('row', { name: 'Total pago do período' })).not.toBeInTheDocument();
    expect(screen.getByText('Nenhum registro')).toBeInTheDocument();
  });

  it('impressão: período, unidade, promotor, status e quando foi gerado', () => {
    const { container } = renderDeposits({
      de: '2026-10-09',
      ate: '2026-10-09',
      apostador: PLAYER.id,
      promotor: PROMOTER.id,
    });
    expect(container.querySelector('[data-print-header]')).toHaveTextContent(
      'Período: 09/10/2026 · Unidade: 1020 | José Ávila · Promotor: 7 · Ana Promo · Status: Todos · Gerado em 09/10/2026 12:00',
    );
  });
});

describe('Recargas: barra e paginação', () => {
  it('pesquisa no servidor (Enter), contagem e limpar pesquisa', async () => {
    renderDeposits({ de: TODAY, ate: TODAY, search: 'E2E', page: '2' }, list({ total: 1 }));
    expect(screen.getByText(/1 resultado/)).toHaveTextContent('1 resultado para “E2E”');
    expect(screen.getByRole('link', { name: 'Limpar pesquisa' })).toHaveAttribute(
      'href',
      '/depositos?de=2026-10-09&ate=2026-10-09',
    );
    const input = screen.getByRole('searchbox', { name: 'Pesquisar' });
    expect(input).toHaveValue('E2E');
    await userEvent.clear(input);
    await userEvent.type(input, ' José {Enter}');
    expect(router.push).toHaveBeenCalledWith('/depositos?de=2026-10-09&ate=2026-10-09&search=Jos%C3%A9');
  });

  it('pesquisa sem resultado: texto próprio', () => {
    renderDeposits({ search: 'zzz' }, list({ items: [], total: 0 }));
    expect(screen.getByRole('status')).toHaveTextContent('Nada encontrado para essa pesquisa.');
  });

  it('Imprimir, PDF e CSV levam os filtros (sem paginação)', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderDeposits({ de: TODAY, ate: TODAY, status: 'pago', page: '2', pageSize: '50' });
    await userEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
    expect(print).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute(
      'href',
      '/depositos/pdf?de=2026-10-09&ate=2026-10-09&status=pago',
    );
    expect(screen.getByRole('link', { name: 'CSV' })).toHaveAttribute(
      'href',
      '/depositos/exportar?de=2026-10-09&ate=2026-10-09&status=pago',
    );
  });

  it('páginas com os filtros; resultados por página (10/25/50/100) voltam à primeira', async () => {
    renderDeposits({ de: TODAY, ate: TODAY, status: 'pago', page: '3' }, list({ page: 3, total: 200 }));
    const nav = screen.getByRole('navigation', { name: 'Paginação' });
    expect(within(nav).getByRole('link', { name: 'Página anterior' })).toHaveAttribute(
      'href',
      '/depositos?de=2026-10-09&ate=2026-10-09&status=pago&page=2',
    );
    expect(within(nav).getByRole('link', { name: 'Última página' })).toHaveAttribute(
      'href',
      '/depositos?de=2026-10-09&ate=2026-10-09&status=pago&page=8',
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Resultados por página' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['10', '25', '50', '100']);
    await userEvent.click(screen.getByRole('option', { name: '100' }));
    expect(router.push).toHaveBeenCalledWith('/depositos?de=2026-10-09&ate=2026-10-09&status=pago&pageSize=100');
  });
});

describe('Recargas: análise (Gerente)', () => {
  it('Aprovar pede confirmação, chama a ação e recarrega a lista', async () => {
    actions.reviewDepositAction.mockResolvedValue({ ok: true, data: {} });
    renderDeposits({}, list(), true);
    const review = bodyRows()[1]!;
    expect(within(bodyRows()[0]!).queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    await userEvent.click(within(review).getByRole('button', { name: 'Aprovar' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Aprovar a recarga?' });
    expect(dialog).toHaveTextContent('R$ 20,00 entram na carteira de José Ávila');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    expect(actions.reviewDepositAction).toHaveBeenCalledWith(REVIEW_ID, true);
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('Recusar: falha fica no diálogo; Cancelar não chama nada; sessão encerrada vai ao login', async () => {
    renderDeposits({}, list(), true);
    const review = bodyRows()[1]!;
    await userEvent.click(within(review).getByRole('button', { name: 'Recusar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(actions.reviewDepositAction).not.toHaveBeenCalled();

    actions.reviewDepositAction.mockResolvedValueOnce({ ok: false, code: 'CONFLICT', message: 'Já foi analisada.' });
    await userEvent.click(within(review).getByRole('button', { name: 'Recusar' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Recusar a recarga?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    expect(actions.reviewDepositAction).toHaveBeenCalledWith(REVIEW_ID, false);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Já foi analisada.');
    expect(router.refresh).not.toHaveBeenCalled();

    actions.reviewDepositAction.mockResolvedValueOnce({ ok: false, code: 'SESSION_INVALID', message: 'x' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    expect(router.replace).toHaveBeenCalledWith('/login');
  });
});

describe('Recargas: página do servidor', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    api.listPromoterOptions.mockResolvedValue({ ok: true, data: [PROMOTER] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const searchParams = (raw: Record<string, string>) => Promise.resolve(raw);

  it('sem users.read: 403, sem consultar a API', async () => {
    gate.session.operator.permissions = ['tickets.read'];
    render(await DepositsPage({ searchParams: searchParams({}) }));
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(api.listDeposits).not.toHaveBeenCalled();
  });

  it('sem período na URL: as recargas de hoje; ações só com payments.manage', async () => {
    api.listDeposits.mockResolvedValue({ ok: true, data: list() });
    const { unmount } = render(await DepositsPage({ searchParams: searchParams({ search: 'E2E' }) }));
    expect(screen.getByRole('heading', { name: 'Recargas' })).toBeInTheDocument();
    expect(api.listDeposits).toHaveBeenCalledWith(gate.session, {
      from: TODAY,
      to: TODAY,
      page: 1,
      pageSize: 25,
      search: 'E2E',
    });
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    unmount();

    gate.session.operator.permissions = ['users.read', 'payments.manage'];
    render(await DepositsPage({ searchParams: searchParams({ status: 'em-analise', apostador: PLAYER.id }) }));
    expect(api.listDeposits).toHaveBeenLastCalledWith(
      gate.session,
      expect.objectContaining({ status: 'REVIEW', userId: PLAYER.id }),
    );
    expect(api.getUser).toHaveBeenCalledWith(gate.session, PLAYER.id);
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
  });

  it('página além do fim leva à última; falha da API mostra o aviso; FORBIDDEN vira 403', async () => {
    api.listDeposits.mockResolvedValue({ ok: true, data: list({ page: 9, total: 30 }) });
    await expect(DepositsPage({ searchParams: searchParams({ de: TODAY, ate: TODAY, page: '9' }) })).rejects.toThrow(
      'redirect:/depositos?de=2026-10-09&ate=2026-10-09&page=2',
    );

    api.listDeposits.mockResolvedValue({ ok: false, status: 500, error: { code: 'INTERNAL', message: 'x' } });
    const { unmount } = render(await DepositsPage({ searchParams: searchParams({}) }));
    expect(screen.getByText('Não foi possível carregar as recargas')).toBeInTheDocument();
    unmount();

    api.listDeposits.mockResolvedValue({ ok: false, status: 403, error: { code: 'FORBIDDEN', message: 'x' } });
    render(await DepositsPage({ searchParams: searchParams({}) }));
    expect(screen.getByText('403')).toBeInTheDocument();
  });
});
