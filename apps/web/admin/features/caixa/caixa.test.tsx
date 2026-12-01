import { type AdminCaixaGame, type AdminCaixaOverview } from '@sysjb/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCaixaNumbers } from '@/lib/admin/caixa';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/configuracoes/concursos-caixa',
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const toast = { success: vi.fn(), error: vi.fn() };
vi.mock('sonner', () => ({ toast }));

const actions = { saveCaixaResultAction: vi.fn(), cancelCaixaContestAction: vi.fn(), syncCaixaAction: vi.fn() };
vi.mock('@/app/admin/actions', () => ({
  saveCaixaResultAction: (...args: unknown[]) => actions.saveCaixaResultAction(...args),
  cancelCaixaContestAction: (...args: unknown[]) => actions.cancelCaixaContestAction(...args),
  syncCaixaAction: (...args: unknown[]) => actions.syncCaixaAction(...args),
}));

const gate = { ok: true as const, session: { operator: { permissions: [] as string[] } } };
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { getCaixa: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { Caixa } = await import('./index');
const { default: CaixaPage } = await import('@/app/admin/(panel)/configuracoes/concursos-caixa/page');

const QUININHA: AdminCaixaGame = {
  game: 'quininha',
  next: { contest: 6891, date: '2026-10-19', syncedAt: '2026-10-19T12:00:00.000Z' },
  sale: {
    open: true,
    contest: 6891,
    drawDate: '2026-10-19',
    drawAt: '2026-10-20T00:00:00.000Z',
    closesAt: '2026-10-19T23:30:00.000Z',
    provisional: false,
  },
  closedReason: null,
  results: [
    {
      game: 'quininha',
      contest: 6890,
      drawDate: '2026-10-18',
      numbers: ['05', '12', '33', '47', '71'],
      source: 'CAIXA',
      revision: 1,
      receivedAt: '2026-10-19T00:40:00.000Z',
      updatedAt: '2026-10-19T00:40:00.000Z',
    },
  ],
  pending: [{ contest: 6889, drawDate: '2026-10-17', tickets: 3, totalCents: 1500 }],
  cancellations: [],
};
const DATA: AdminCaixaOverview = {
  syncEnabled: true,
  clock: { weekdayHour: 21, sundayHour: 11, cutoffMinutes: 30 },
  games: [
    QUININHA,
    { ...QUININHA, game: 'seninha', next: null, sale: null, closedReason: 'UNAVAILABLE', results: [], pending: [] },
    { ...QUININHA, game: 'super15', next: null, sale: null, closedReason: 'UNAVAILABLE', results: [], pending: [] },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  gate.session.operator.permissions = [];
});

describe('Concursos Caixa (painel)', () => {
  it('sem draws.read: proibido; com ela: carrega e mostra só consulta', async () => {
    render(await CaixaPage());
    expect(screen.getByText(/Acesso negado|permissão/i)).toBeInTheDocument();
    gate.session.operator.permissions = ['draws.read'];
    api.getCaixa.mockResolvedValue({ ok: true, data: DATA });
    render(await CaixaPage());
    expect(screen.getByRole('heading', { name: 'Concursos Caixa' })).toBeInTheDocument();
    expect(screen.getByText(/Somente consulta/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Lançar resultado/ })).not.toBeInTheDocument();
  });

  it('mostra o próximo concurso, a venda, os pendentes e os resultados', () => {
    render(<Caixa data={DATA} canManage />);
    expect(screen.getAllByText('Concurso 6891').length).toBeGreaterThan(0);
    const pending = screen.getByRole('region', { name: 'Concursos com pules Quininha' });
    expect(within(pending).getByText('6889')).toBeInTheDocument();
    expect(within(pending).getByText('R$ 15,00')).toBeInTheDocument();
    const results = screen.getByRole('region', { name: 'Resultados Quininha' });
    expect(results).toHaveTextContent('05 12 33 47 71');
    expect(results).toHaveTextContent('Caixa');
  });

  it('lança o resultado manual (dezenas conferidas na tela) e cancela concurso com motivo', async () => {
    actions.saveCaixaResultAction.mockResolvedValue({ ok: true, data: DATA });
    actions.cancelCaixaContestAction.mockResolvedValue({ ok: true, data: { refundedCount: 3, refundedCents: 1500 } });
    render(<Caixa data={DATA} canManage />);

    await userEvent.click(screen.getByRole('button', { name: /Lançar resultado/ }));
    const numbers = screen.getByLabelText(/Dezenas sorteadas/);
    await userEvent.type(numbers, '5 12 33 47');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar resultado' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe 5 dezenas diferentes, de 01 a 80.');
    expect(actions.saveCaixaResultAction).not.toHaveBeenCalled();
    await userEvent.type(numbers, ' 71');
    await userEvent.click(screen.getByRole('button', { name: 'Lançar resultado' }));
    expect(actions.saveCaixaResultAction).toHaveBeenCalledWith({
      game: 'quininha',
      contest: 6889,
      drawDate: '2026-10-17',
      numbers: ['05', '12', '33', '47', '71'],
    });

    await userEvent.click(screen.getByRole('button', { name: /Cancelar concurso/ }));
    const dialog = screen.getByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Cancelar concurso' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Motivo/), 'Cancelado pela Caixa');
    await userEvent.click(confirm);
    expect(actions.cancelCaixaContestAction).toHaveBeenCalledWith({
      game: 'quininha',
      contest: 6889,
      reason: 'Cancelado pela Caixa',
    });
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('3 pule(s)'));
  });
});

describe('parseCaixaNumbers', () => {
  it('aceita separadores e zeros à esquerda; confere quantidade e faixa do jogo', () => {
    expect(parseCaixaNumbers('quininha', '71, 5;12-33 47')).toEqual({
      ok: true,
      numbers: ['05', '12', '33', '47', '71'],
    });
    expect(parseCaixaNumbers('quininha', '5 12 33 47 81').ok).toBe(false);
    expect(parseCaixaNumbers('quininha', '5 5 33 47 71').ok).toBe(false);
    expect(parseCaixaNumbers('seninha', '1 2 3 4 5').ok).toBe(false);
    expect(parseCaixaNumbers('super15', '1 2 3 4 5 6 7 8 9 10 11 12 13 14 25').ok).toBe(true);
  });
});
