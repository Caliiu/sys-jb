import type { DepositBonusSettings } from '@sysjb/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/configuracoes/bonus',
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const toast = { success: vi.fn(), error: vi.fn() };
vi.mock('sonner', () => ({ toast }));

const saveDepositBonusSettingsAction = vi.fn();
vi.mock('@/app/admin/actions', () => ({
  saveDepositBonusSettingsAction: (...args: unknown[]) => saveDepositBonusSettingsAction(...args),
}));

const gate = { ok: true as const, session: { operator: { permissions: [] as string[] } } };
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { getDepositBonusSettings: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { DepositBonus } = await import('./index');
const { default: BonusPage } = await import('@/app/admin/(panel)/configuracoes/bonus/page');

const SETTINGS: DepositBonusSettings = {
  minDepositCents: 1000,
  firstDeposit: { enabled: true, bps: 5000, maxCents: 20000 },
  daily: { enabled: true, bps: 1000, maxCents: 5000 },
  federal: { enabled: false, bps: 1250, maxCents: 3000 },
};

const rule = (name: string) => screen.getByRole('group', { name });
const saveButton = () => screen.getByRole('button', { name: 'Salvar bônus' });

beforeEach(() => {
  vi.clearAllMocks();
  gate.session.operator.permissions = [];
});

describe('Bônus: tela', () => {
  it('mostra as 3 regras, a recarga mínima, a simulação (sem o "Como funciona", desativado)', () => {
    render(<DepositBonus settings={SETTINGS} canManage />);
    expect(screen.getByRole('heading', { name: 'Bônus', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('2 de 3 regras ativas')).toBeInTheDocument();

    const first = rule('Primeira recarga');
    expect(within(first).getByRole('switch', { name: 'Regra Primeira recarga ativa' })).toBeChecked();
    expect(within(first).getByLabelText('Bônus (%)')).toHaveValue('50');
    expect(within(first).getByLabelText('Teto do bônus')).toHaveValue('200,00');
    const federal = rule('Recarga em dia de Federal');
    expect(within(federal).getByRole('switch')).not.toBeChecked();
    expect(within(federal).getByLabelText('Bônus (%)')).toHaveValue('12,5');
    expect(within(federal).getByLabelText('Teto do bônus')).toHaveValue('30,00');
    expect(screen.getByLabelText('Recarga mínima para ganhar bônus')).toHaveValue('10,00');

    // R$ 100: primeira da conta = 50% (R$ 50); Federal pausada = só a diária (10% = R$ 10).
    const sim = screen.getByRole('list', { name: 'Bônus simulado' });
    const lines = within(sim).getAllByRole('listitem');
    expect(lines[0]).toHaveTextContent('Primeira recarga da contabônus R$ 50,00Primeira recarga · 50%');
    expect(lines[1]).toHaveTextContent('bônus R$ 10,00Primeira recarga do dia · 10%');
    expect(lines[2]).toHaveTextContent('bônus R$ 10,00Primeira recarga do dia · 10%');

    // "Como funciona" está desativado na página.
    expect(screen.queryByRole('region', { name: 'Como funciona' })).toBeNull();
    expect(saveButton()).toBeDisabled();
  });

  it('simulação: só o maior bônus, limitado ao teto; abaixo do mínimo, sem bônus', async () => {
    render(<DepositBonus settings={SETTINGS} canManage />);
    await userEvent.click(within(rule('Recarga em dia de Federal')).getByRole('switch'));
    const sample = screen.getByLabelText('Valor da recarga');
    await userEvent.clear(sample);
    await userEvent.type(sample, '100000');
    const lines = within(screen.getByRole('list', { name: 'Bônus simulado' })).getAllByRole('listitem');
    // R$ 1.000: 50% = 500, teto 200; Federal 12,5% = 125, teto 30 → diária 10% = 100, teto 50 vence.
    expect(lines[0]).toHaveTextContent('bônus R$ 200,00Primeira recarga · 50%');
    expect(lines[1]).toHaveTextContent('bônus R$ 50,00Primeira recarga do dia · 10%');

    await userEvent.clear(sample);
    await userEvent.type(sample, '999');
    for (const line of within(screen.getByRole('list', { name: 'Bônus simulado' })).getAllByRole('listitem')) {
      expect(line).toHaveTextContent('sem bônus');
    }
  });

  it('edita e salva: manda as 3 regras e o mínimo; avisa, recarrega e trava o botão', async () => {
    const saved: DepositBonusSettings = {
      ...SETTINGS,
      minDepositCents: 2000,
      federal: { enabled: true, bps: 1550, maxCents: 3000 },
      daily: { enabled: false, bps: 1000, maxCents: 5000 },
    };
    saveDepositBonusSettingsAction.mockResolvedValue({ ok: true, data: saved });
    render(<DepositBonus settings={SETTINGS} canManage />);

    const federal = rule('Recarga em dia de Federal');
    await userEvent.click(within(federal).getByRole('switch'));
    const rate = within(federal).getByLabelText('Bônus (%)');
    await userEvent.clear(rate);
    await userEvent.type(rate, '15,5');
    await userEvent.click(within(rule('Primeira recarga do dia')).getByRole('switch'));
    const min = screen.getByLabelText('Recarga mínima para ganhar bônus');
    await userEvent.clear(min);
    await userEvent.type(min, '2000');
    await userEvent.click(saveButton());

    expect(await screen.findByRole('button', { name: 'Salvar bônus' })).toBeDisabled();
    expect(saveDepositBonusSettingsAction).toHaveBeenCalledExactlyOnceWith(saved);
    expect(toast.success).toHaveBeenCalledWith('Bônus de recarga salvo.');
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByText('2 de 3 regras ativas')).toBeInTheDocument();
  });

  it('descartar volta aos valores salvos', async () => {
    render(<DepositBonus settings={SETTINGS} canManage />);
    const rate = within(rule('Primeira recarga')).getByLabelText('Bônus (%)');
    await userEvent.clear(rate);
    await userEvent.type(rate, '20');
    expect(saveButton()).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Descartar alterações' }));
    expect(rate).toHaveValue('50');
    expect(saveButton()).toBeDisabled();
  });

  it('valida antes de enviar: % inválida, regra ativa sem % ou teto, mínimo abaixo de R$ 1,00', async () => {
    render(<DepositBonus settings={SETTINGS} canManage />);
    const first = rule('Primeira recarga');
    const firstRate = within(first).getByLabelText('Bônus (%)');
    await userEvent.clear(firstRate);
    await userEvent.type(firstRate, '100,5');
    const daily = rule('Primeira recarga do dia');
    await userEvent.clear(within(daily).getByLabelText('Bônus (%)'));
    await userEvent.type(within(daily).getByLabelText('Bônus (%)'), '0');
    await userEvent.clear(within(daily).getByLabelText('Teto do bônus'));
    const min = screen.getByLabelText('Recarga mínima para ganhar bônus');
    await userEvent.clear(min);
    await userEvent.type(min, '99');
    // Pausada pode ficar zerada.
    const federal = rule('Recarga em dia de Federal');
    await userEvent.clear(within(federal).getByLabelText('Teto do bônus'));
    await userEvent.click(saveButton());

    expect(within(first).getByRole('alert')).toHaveTextContent('Entre 0% e 100%, com até 2 casas decimais.');
    expect(
      within(daily)
        .getAllByRole('alert')
        .map((alert) => alert.textContent),
    ).toEqual(['Informe a % do bônus para ativar a regra.', 'Informe o teto do bônus para ativar a regra.']);
    expect(within(federal).queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Entre R$ 1,00 e R$ 100.000,00.')).toBeInTheDocument();
    expect(within(first).getByLabelText('Bônus (%)')).toHaveAttribute('aria-invalid', 'true');
    expect(saveDepositBonusSettingsAction).not.toHaveBeenCalled();

    // Corrigir o campo tira o aviso dele.
    await userEvent.clear(firstRate);
    await userEvent.type(firstRate, '40');
    expect(within(first).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('erro do servidor: mostra a mensagem e os campos; sessão encerrada volta ao login', async () => {
    saveDepositBonusSettingsAction.mockResolvedValueOnce({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { 'daily.maxCents': 'Informe o valor máximo do bônus.' },
    });
    render(<DepositBonus settings={SETTINGS} canManage />);
    const rate = within(rule('Primeira recarga')).getByLabelText('Bônus (%)');
    await userEvent.clear(rate);
    await userEvent.type(rate, '40');
    await userEvent.click(saveButton());
    expect(await screen.findByText('Corrija os campos destacados.')).toBeInTheDocument();
    expect(within(rule('Primeira recarga do dia')).getByRole('alert')).toHaveTextContent(
      'Informe o valor máximo do bônus.',
    );
    expect(toast.success).not.toHaveBeenCalled();

    saveDepositBonusSettingsAction.mockResolvedValueOnce({
      ok: false,
      code: 'SESSION_INVALID',
      message: 'Sessão encerrada. Entre novamente.',
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar bônus' }));
    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(router.replace).toHaveBeenCalledWith('/login');
  });

  it('sem commissions.manage: somente consulta', () => {
    render(<DepositBonus settings={SETTINGS} canManage={false} />);
    expect(screen.getByText(/Somente consulta/)).toBeInTheDocument();
    expect(within(rule('Primeira recarga')).getByRole('switch')).toBeDisabled();
    expect(within(rule('Primeira recarga')).getByLabelText('Bônus (%)')).toBeDisabled();
    expect(within(rule('Primeira recarga')).getByLabelText('Teto do bônus')).toBeDisabled();
    expect(screen.getByLabelText('Recarga mínima para ganhar bônus')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Salvar bônus' })).not.toBeInTheDocument();
    // A simulação continua disponível.
    expect(screen.getByLabelText('Valor da recarga')).toBeEnabled();
  });
});

describe('Bônus: página (servidor)', () => {
  it('sem commissions.read: 403, sem consultar a API', async () => {
    gate.session.operator.permissions = ['quotes.read'];
    render(await BonusPage());
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(api.getDepositBonusSettings).not.toHaveBeenCalled();
  });

  it('commissions.read consulta; commissions.manage edita', async () => {
    api.getDepositBonusSettings.mockResolvedValue({ ok: true, status: 200, data: SETTINGS });
    gate.session.operator.permissions = ['commissions.read'];
    const { unmount } = render(await BonusPage());
    expect(api.getDepositBonusSettings).toHaveBeenCalledExactlyOnceWith(gate.session);
    expect(screen.getByLabelText('Recarga mínima para ganhar bônus')).toHaveValue('10,00');
    expect(screen.queryByRole('button', { name: 'Salvar bônus' })).not.toBeInTheDocument();
    unmount();

    gate.session.operator.permissions = ['commissions.read', 'commissions.manage'];
    render(await BonusPage());
    expect(saveButton()).toBeInTheDocument();
  });

  it('falha ao carregar: mostra o erro; sessão inválida chama unauthorized', async () => {
    gate.session.operator.permissions = ['commissions.read'];
    api.getDepositBonusSettings.mockResolvedValue({
      ok: false,
      status: 500,
      error: { statusCode: 500, code: 'INTERNAL', message: 'x' },
    });
    render(await BonusPage());
    expect(screen.getByText('Não foi possível carregar o bônus de recarga')).toBeInTheDocument();

    api.getDepositBonusSettings.mockResolvedValue({
      ok: false,
      status: 401,
      error: { statusCode: 401, code: 'SESSION_INVALID', message: 'x' },
    });
    await expect(BonusPage()).rejects.toThrow('unauthorized');
  });
});
