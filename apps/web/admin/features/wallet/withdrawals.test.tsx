import type { AdminWithdrawalList, AdminWithdrawalListItem } from '@sysjb/contracts';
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
  usePathname: () => '/saques',
  redirect: (href: string) => redirect(href),
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const actions = {
  searchPlayersAction: vi.fn(),
  reviewWithdrawalAction: vi.fn(),
  resolveWithdrawalAction: vi.fn(),
};
vi.mock('@/app/admin/actions', () => ({
  searchPlayersAction: (...args: unknown[]) => actions.searchPlayersAction(...args),
  reviewWithdrawalAction: (...args: unknown[]) => actions.reviewWithdrawalAction(...args),
  resolveWithdrawalAction: (...args: unknown[]) => actions.resolveWithdrawalAction(...args),
}));

const gate = { ok: true as const, session: { operator: { permissions: ['users.read'] } } };
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { listWithdrawals: vi.fn(), listPromoterOptions: vi.fn(), getUser: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { Withdrawals } = await import('./withdrawals');
const { default: WithdrawalsPage } = await import('@/app/admin/(panel)/saques/page');

const NOW = '2026-10-09T15:00:00.000Z';
const TODAY = '2026-10-09';
const PLAYER = { id: '11111111-1111-4111-8111-111111111111', displayId: 1020, name: 'José Ávila' };
const PROMOTER = { id: '33333333-3333-4333-8333-333333333333', displayId: 7, name: 'Ana Promo' };
const REVIEW_ID = '55555555-5555-4555-8555-555555555555';
const STUCK_ID = '66666666-6666-4666-8666-666666666666';

const withdrawal = (over: Partial<AdminWithdrawalListItem> = {}): AdminWithdrawalListItem => ({
  id: '44444444-4444-4444-8444-444444444444',
  createdAt: '2026-10-09T12:05:00.000Z',
  paidAt: '2026-10-09T12:07:00.000Z',
  user: PLAYER,
  amountCents: 10000,
  feeCents: 150,
  costCents: 10150,
  fromPrizesJbCents: 10000,
  fromPrizesGamesCents: 0,
  keyType: 'CPF',
  keyValue: '12345678901',
  status: 'PAID',
  gateway: 'MISTICPAY',
  providerTransactionId: 'TX-ABC-123',
  failureReason: null,
  note: null,
  reviewedBy: null,
  reviewedAt: null,
  resolvedBy: null,
  resolvedAt: null,
  beneficiary: { name: 'José Ávila', document: '12345678901' },
  beneficiaryMatches: true,
  resolvable: false,
  ...over,
});

const ITEMS = [
  withdrawal(),
  withdrawal({
    id: REVIEW_ID,
    status: 'REVIEW',
    paidAt: null,
    keyType: 'PHONE',
    keyValue: '11987654321',
    gateway: null,
    providerTransactionId: null,
    beneficiary: null,
    beneficiaryMatches: null,
    amountCents: 50000,
  }),
  withdrawal({
    id: STUCK_ID,
    status: 'SENDING',
    paidAt: null,
    resolvable: true,
    beneficiary: null,
    beneficiaryMatches: null,
  }),
  withdrawal({
    id: '77777777-7777-4777-8777-777777777777',
    status: 'PAID',
    beneficiary: { name: 'Outra Pessoa', document: '98765432100' },
    beneficiaryMatches: false,
    keyType: 'EMAIL',
    keyValue: 'outra@pessoa.com',
  }),
];

const list = (over: Partial<AdminWithdrawalList> = {}): AdminWithdrawalList => ({
  items: ITEMS,
  total: 4,
  page: 1,
  pageSize: 25,
  paidTotalCents: 20000,
  paidFeesCents: 300,
  paidCostCents: 20300,
  ...over,
});

function renderWithdrawals(raw: Record<string, string> = {}, data: AdminWithdrawalList = list(), canManage = false) {
  return render(
    <Withdrawals
      query={parseWalletMovementsQuery('withdrawals', raw, NOW)}
      nowIso={NOW}
      today={TODAY}
      promoters={[PROMOTER]}
      player={raw.apostador ? PLAYER : null}
      list={data}
      canManage={canManage}
    />,
  );
}

const table = () => screen.getByRole('table', { name: 'Saques' });
const bodyRows = () => within(table()).getAllByRole('row').slice(1, -1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((c) => c.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  gate.session.operator.permissions = ['users.read'];
});

describe('Saques: filtros', () => {
  it('status com todos os do saque; Pesquisar navega com os filtros', async () => {
    renderWithdrawals({ de: '2026-10-08', ate: '2026-10-09', status: 'nao-pago' });
    const filters = screen.getByRole('form', { name: 'Filtros' });
    const status = within(filters).getByRole('combobox', { name: 'Status' });
    expect(status).toHaveTextContent('Não pago');
    await userEvent.click(status);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Todos',
      'Em análise',
      'Na fila',
      'Enviando',
      'Processando',
      'Pago',
      'Não pago',
      'Recusado',
      'Cancelado',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Em análise' }));
    await userEvent.click(within(filters).getByRole('combobox', { name: 'Cobradores' }));
    await userEvent.click(screen.getByRole('option', { name: '7 · Ana Promo' }));
    await userEvent.click(within(filters).getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith(
      `/saques?de=2026-10-08&ate=2026-10-09&status=em-analise&promotor=${PROMOTER.id}`,
    );
    expect(within(filters).getByRole('link', { name: 'Limpar' })).toHaveAttribute('href', '/saques');
  });
});

describe('Saques: tabela', () => {
  it('colunas, conta (titular, Pix, chave com copiar), TxId, banco, valores e status', async () => {
    const user = userEvent.setup();
    renderWithdrawals();
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Data/Hora',
      'Unidade',
      'Conta',
      'TxID',
      'Banco',
      'Valor',
      'Taxa (custo da banca)',
      'Custo total',
      'Status',
    ]);
    const [paid, review, stuck, other] = bodyRows();
    expect(cells(paid!)).toEqual([
      '09/10/26 09:05',
      '1020 | José Ávila',
      'José Ávila123.456.789-01PIX · CPF123.456.789-01',
      'TX-ABC-123',
      'MisticPay',
      'R$ 100,00',
      'R$ 1,50',
      'R$ 101,50',
      'Pago',
    ]);
    await user.click(within(paid!).getByRole('button', { name: 'Copiar chave Pix' }));
    expect(await navigator.clipboard.readText()).toBe('12345678901');
    await user.click(within(paid!).getByRole('button', { name: 'Copiar TxID' }));
    expect(await navigator.clipboard.readText()).toBe('TX-ABC-123');

    // Sem beneficiário (perfil sem payments.read ou ainda não informado): o titular é o apostador.
    expect(cells(review!)[2]).toBe('José ÁvilaPIX · Celular(11) 98765-4321');
    expect(cells(review!)[3]).toBe('—');
    expect(cells(review!)[4]).toBe('—');
    expect(cells(stuck!)[8]).toBe('Enviando');
    expect(cells(other!)[2]).toBe('Outra Pessoa987.654.321-00PIX · E-mailoutra@pessoa.com Pago a outro titular');
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Marcar como pago' })).not.toBeInTheDocument();
  });

  it('histórico curto: falha, motivo, quem decidiu e quem concluiu; envio sem resposta', () => {
    renderWithdrawals(
      {},
      list({
        items: [
          withdrawal({
            status: 'REJECTED',
            note: 'Conta divergente',
            reviewedBy: { id: 'o', name: 'Maria' },
            reviewedAt: '2026-10-09T13:00:00.000Z',
          }),
          withdrawal({
            id: STUCK_ID,
            status: 'FAILED',
            failureReason: 'MANUAL_NOT_PAID',
            resolvedBy: { id: 'o', name: 'Maria' },
            resolvedAt: '2026-10-09T14:00:00.000Z',
          }),
          withdrawal({ id: REVIEW_ID, status: 'SENDING', resolvable: false }),
        ],
        total: 3,
      }),
    );
    const [rejected, failed, sending] = bodyRows();
    expect(cells(rejected!)[8]).toBe('RecusadoMotivo: Conta divergenteRecusado por Maria em 09/10/26 10:00');
    expect(cells(failed!)[8]).toBe('Não pagoConcluído à mão: não pagoConcluído à mão por Maria em 09/10/26 11:00');
    expect(cells(sending!)[8]).toBe('EnviandoSem resposta do gateway: procurando automaticamente.');
  });

  it('totais pagos do período (valor, taxa, custo total) e contagem', () => {
    renderWithdrawals({}, list({ total: 4 }));
    expect(cells(screen.getByRole('row', { name: 'Total pago do período' }))).toEqual([
      'Total pago do período',
      'R$ 200,00',
      'R$ 3,00',
      'R$ 203,00',
      '',
    ]);
    expect(screen.getByText('Mostrando 1 até 4 de 4 registros')).toBeInTheDocument();
  });

  it('pesquisa no servidor e exportações (PDF e CSV) com os filtros', async () => {
    renderWithdrawals({ de: TODAY, ate: TODAY, search: 'TX', pageSize: '10' }, list({ total: 4 }));
    expect(screen.getByText(/4 resultados/)).toHaveTextContent('4 resultados para “TX”');
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute(
      'href',
      '/saques/pdf?de=2026-10-09&ate=2026-10-09&search=TX',
    );
    expect(screen.getByRole('link', { name: 'CSV' })).toHaveAttribute(
      'href',
      '/saques/exportar?de=2026-10-09&ate=2026-10-09&search=TX',
    );
    const input = screen.getByRole('searchbox', { name: 'Pesquisar' });
    await userEvent.clear(input);
    await userEvent.type(input, '{Enter}');
    expect(router.push).toHaveBeenCalledWith('/saques?de=2026-10-09&ate=2026-10-09&pageSize=10');
  });
});

describe('Saques: ações do Gerente', () => {
  it('Aprovar: confirma e envia', async () => {
    actions.reviewWithdrawalAction.mockResolvedValue({ ok: true, data: {} });
    renderWithdrawals({}, list(), true);
    const review = bodyRows()[1]!;
    expect(within(bodyRows()[0]!).queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    await userEvent.click(within(review).getByRole('button', { name: 'Aprovar' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Aprovar o saque?' });
    expect(dialog).toHaveTextContent('O saque de R$ 500,00 de José Ávila vai para o gateway agora.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    expect(actions.reviewWithdrawalAction).toHaveBeenCalledWith(REVIEW_ID, true);
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('Recusar exige motivo de 3 a 200 caracteres', async () => {
    actions.reviewWithdrawalAction.mockResolvedValue({ ok: true, data: {} });
    renderWithdrawals({}, list(), true);
    await userEvent.click(within(bodyRows()[1]!).getByRole('button', { name: 'Recusar' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Recusar o saque?' });
    const note = within(dialog).getByRole('textbox', { name: 'Motivo da recusa' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('O motivo deve ter de 3 a 200 caracteres.');
    expect(note).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(note, ' ab ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    expect(actions.reviewWithdrawalAction).not.toHaveBeenCalled();
    await userEvent.type(note, 'c');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    expect(actions.reviewWithdrawalAction).toHaveBeenCalledWith(REVIEW_ID, false, 'ab c');
    expect(router.refresh).toHaveBeenCalled();
  });

  it('envio sem resposta: Marcar como pago / não pago, com confirmação e erro no diálogo', async () => {
    renderWithdrawals({}, list(), true);
    const stuck = bodyRows()[2]!;
    expect(stuck).toHaveTextContent('Confira no painel do gateway antes de concluir.');
    actions.resolveWithdrawalAction.mockResolvedValueOnce({ ok: false, code: 'CONFLICT', message: 'Já concluído.' });
    await userEvent.click(within(stuck).getByRole('button', { name: 'Marcar como não pago' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Marcar como não pago?' });
    expect(dialog).toHaveTextContent('(transação TX-ABC-123) NÃO FOI PAGO');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Marcar como não pago' }));
    expect(actions.resolveWithdrawalAction).toHaveBeenCalledWith(STUCK_ID, false);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Já concluído.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    actions.resolveWithdrawalAction.mockResolvedValueOnce({ ok: true, data: {} });
    await userEvent.click(within(stuck).getByRole('button', { name: 'Marcar como pago' }));
    await userEvent.click(
      within(screen.getByRole('alertdialog', { name: 'Marcar como pago?' })).getByRole('button', {
        name: 'Marcar como pago',
      }),
    );
    expect(actions.resolveWithdrawalAction).toHaveBeenLastCalledWith(STUCK_ID, true);
    expect(router.refresh).toHaveBeenCalled();
  });
});

describe('Saques: página do servidor', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    api.listPromoterOptions.mockResolvedValue({ ok: false, status: 500, error: { code: 'INTERNAL', message: 'x' } });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const searchParams = (raw: Record<string, string>) => Promise.resolve(raw);

  it('sem users.read: 403, sem consultar a API', async () => {
    gate.session.operator.permissions = [];
    render(await WithdrawalsPage({ searchParams: searchParams({}) }));
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(api.listWithdrawals).not.toHaveBeenCalled();
  });

  it('saques de hoje; status da URL vai para a API; ações com payments.manage', async () => {
    gate.session.operator.permissions = ['users.read', 'payments.manage'];
    api.listWithdrawals.mockResolvedValue({ ok: true, data: list() });
    render(await WithdrawalsPage({ searchParams: searchParams({ status: 'nao-pago', promotor: PROMOTER.id }) }));
    expect(screen.getByRole('heading', { name: 'Saques' })).toBeInTheDocument();
    expect(api.listWithdrawals).toHaveBeenCalledWith(gate.session, {
      from: TODAY,
      to: TODAY,
      page: 1,
      pageSize: 25,
      status: 'FAILED',
      promoterId: PROMOTER.id,
    });
    // Sem as opções de promotor (falha pontual), o filtro continua marcado.
    expect(screen.getByRole('combobox', { name: 'Cobradores' })).toHaveTextContent('Cobrador filtrado');
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
  });

  it('página além do fim leva à última', async () => {
    api.listWithdrawals.mockResolvedValue({ ok: true, data: list({ page: 5, total: 0, items: [] }) });
    await expect(WithdrawalsPage({ searchParams: searchParams({ page: '5' }) })).rejects.toThrow(
      'redirect:/saques?de=2026-10-09&ate=2026-10-09',
    );
  });
});
