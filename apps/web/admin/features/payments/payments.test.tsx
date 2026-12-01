import type { AdminPaymentGateway, AdminPaymentSettings, WithdrawalSettings } from '@sysjb/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/configuracoes/gateway-pagamento',
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const toast = { success: vi.fn(), error: vi.fn() };
vi.mock('sonner', () => ({ toast }));

const actions = {
  savePaymentGatewayAction: vi.fn(),
  setPaymentGatewayActiveAction: vi.fn(),
  testPaymentGatewayAction: vi.fn(),
  saveWithdrawalSettingsAction: vi.fn(),
};
vi.mock('@/app/admin/actions', () => ({
  savePaymentGatewayAction: (...args: unknown[]) => actions.savePaymentGatewayAction(...args),
  setPaymentGatewayActiveAction: (...args: unknown[]) => actions.setPaymentGatewayActiveAction(...args),
  testPaymentGatewayAction: (...args: unknown[]) => actions.testPaymentGatewayAction(...args),
  saveWithdrawalSettingsAction: (...args: unknown[]) => actions.saveWithdrawalSettingsAction(...args),
}));

const gate = { ok: true as const, session: { operator: { permissions: [] as string[] } } };
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { getPaymentSettings: vi.fn(), getWithdrawalSettings: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { PaymentGateways } = await import('./index');
const { default: GatewayPage } = await import('@/app/admin/(panel)/configuracoes/gateway-pagamento/page');

const MISTIC: AdminPaymentGateway = {
  gateway: 'MISTICPAY',
  configured: true,
  active: false,
  credentialsHint: 'pk_…ab12',
  updatedAt: '2026-10-01T15:00:00.000Z',
  updatedBy: { id: 'op-1', name: 'Gerente Ana' },
};
const settingsWith = (gateway: Partial<AdminPaymentGateway> = {}): AdminPaymentSettings => ({
  available: true,
  gateways: [{ ...MISTIC, ...gateway }],
});
const WITHDRAWALS: WithdrawalSettings = {
  enabled: true,
  minCents: 2000,
  maxCents: 500000,
  dailyCount: 3,
  autoLimitCents: 0,
  feeFixedCents: 50,
  feePercentBps: 150,
};

const renderPage = (props: Partial<Parameters<typeof PaymentGateways>[0]> = {}) =>
  render(<PaymentGateways settings={settingsWith()} withdrawals={WITHDRAWALS} canManage {...props} />);
const card = () => screen.getByRole('group', { name: 'MisticPay' });
const clientIdField = () => screen.getByLabelText('Client ID (pk_…)');
const secretField = () => screen.getByLabelText('Client Secret (sk_…)');
const saveCredentials = () => screen.getByRole('button', { name: 'Salvar credenciais' });
const saveWithdrawals = () => screen.getByRole('button', { name: 'Salvar saques' });

beforeEach(() => {
  vi.clearAllMocks();
  gate.session.operator.permissions = [];
});

describe('Gateway de Pagamento: gateway', () => {
  it('mostra título, situação (Configurado / Ativo / Sem credenciais) e nunca preenche as credenciais', () => {
    const { unmount } = renderPage();
    expect(screen.getByRole('heading', { name: 'Gateway de Pagamento', level: 1 })).toBeInTheDocument();
    expect(within(card()).getByText('Configurado')).toBeInTheDocument();
    expect(within(card()).queryByText('Ativo')).toBeNull();
    expect(within(card()).getByText('pk_…ab12')).toBeInTheDocument();
    expect(clientIdField()).toHaveValue('');
    expect(clientIdField()).toHaveAttribute('placeholder', '•••• salvo');
    expect(secretField()).toHaveValue('');
    expect(secretField()).toHaveAttribute('type', 'password');
    expect(secretField()).toHaveAttribute('placeholder', '•••• salvo');
    expect(screen.getByText(/Nenhum gateway ativo/)).toBeInTheDocument();
    unmount();

    const { unmount: unmount2 } = renderPage({ settings: settingsWith({ active: true }) });
    expect(within(card()).getByText('Ativo')).toBeInTheDocument();
    expect(within(card()).getByRole('button', { name: 'Desativar' })).toBeInTheDocument();
    unmount2();

    renderPage({
      settings: settingsWith({ configured: false, credentialsHint: null, updatedAt: null, updatedBy: null }),
    });
    expect(within(card()).getByText('Sem credenciais')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Testar conexão' })).toBeNull();
    expect(secretField()).not.toHaveAttribute('placeholder');
  });

  it('mostrar/ocultar o segredo; em branco mantém as salvas (não envia); trocar exige as duas', async () => {
    renderPage();
    expect(saveCredentials()).toBeDisabled();
    await userEvent.type(secretField(), 'sk_segredo123');
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(secretField()).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }));
    expect(secretField()).toHaveAttribute('type', 'password');

    await userEvent.click(saveCredentials());
    expect(screen.getByText('Informe o Client ID (pk_…).')).toBeInTheDocument();
    expect(actions.savePaymentGatewayAction).not.toHaveBeenCalled();
  });

  it('salva as credenciais (sem espaços nas pontas), limpa os campos e atualiza a situação', async () => {
    actions.savePaymentGatewayAction.mockResolvedValue({ ok: true, data: settingsWith({ active: true }) });
    renderPage();
    await userEvent.type(clientIdField(), '  pk_cliente123 ');
    await userEvent.type(secretField(), 'sk_segredo123');
    await userEvent.click(screen.getByLabelText('Tornar ativo ao salvar'));
    await userEvent.click(screen.getByLabelText('Tornar ativo ao salvar'));
    await userEvent.click(saveCredentials());

    expect(actions.savePaymentGatewayAction).toHaveBeenCalledExactlyOnceWith('MISTICPAY', {
      clientId: 'pk_cliente123',
      clientSecret: 'sk_segredo123',
      activate: true,
    });
    expect(toast.success).toHaveBeenCalledWith('Credenciais salvas. Use "Testar conexão" para conferir.');
    expect(router.refresh).toHaveBeenCalled();
    expect(clientIdField()).toHaveValue('');
    expect(secretField()).toHaveValue('');
    expect(within(card()).getByText('Ativo')).toBeInTheDocument();
    expect(screen.queryByText('sk_segredo123')).toBeNull();
  });

  it('erro da API nas credenciais aparece no campo', async () => {
    actions.savePaymentGatewayAction.mockResolvedValue({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { clientSecret: 'Client Secret inválido (8 a 256 caracteres, sem espaços).' },
    });
    renderPage();
    await userEvent.type(clientIdField(), 'pk_cliente123');
    await userEvent.type(secretField(), 'sk_segredo123');
    await userEvent.click(saveCredentials());
    expect(screen.getByText('Client Secret inválido (8 a 256 caracteres, sem espaços).')).toBeInTheDocument();
    expect(screen.getByText('Corrija os campos destacados.')).toBeInTheDocument();
  });

  it('testar conexão: mostra ok (com saldo) ou erro com a mensagem', async () => {
    actions.testPaymentGatewayAction.mockResolvedValueOnce({
      ok: true,
      data: { ok: true, message: 'Conexão ok.', balanceCents: 12345 },
    });
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Testar conexão' }));
    expect(actions.testPaymentGatewayAction).toHaveBeenCalledExactlyOnceWith('MISTICPAY');
    expect(screen.getByText('Conexão ok')).toBeInTheDocument();
    expect(screen.getByText('Conexão ok. Saldo na conta: R$ 123,45.')).toBeInTheDocument();

    actions.testPaymentGatewayAction.mockResolvedValueOnce({
      ok: true,
      data: { ok: false, message: 'Credenciais recusadas pelo gateway.', balanceCents: null },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Testar conexão' }));
    expect(screen.getByText('Erro na conexão')).toBeInTheDocument();
    expect(screen.getByText('Credenciais recusadas pelo gateway.')).toBeInTheDocument();
  });

  it('tornar ativo pede confirmação; cancelar não chama a API', async () => {
    actions.setPaymentGatewayActiveAction.mockResolvedValue({ ok: true, data: settingsWith({ active: true }) });
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Tornar ativo' }));
    let dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Tornar MisticPay o gateway ativo?')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(actions.setPaymentGatewayActiveAction).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Tornar ativo' }));
    dialog = screen.getByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Tornar ativo' }));
    expect(actions.setPaymentGatewayActiveAction).toHaveBeenCalledExactlyOnceWith('MISTICPAY', true);
    expect(toast.success).toHaveBeenCalledWith('MisticPay agora é o gateway ativo.');
    expect(within(card()).getByText('Ativo')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('sessão encerrada volta ao login', async () => {
    actions.testPaymentGatewayAction.mockResolvedValue({
      ok: false,
      code: 'SESSION_INVALID',
      message: 'Sessão encerrada. Entre novamente.',
    });
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Testar conexão' }));
    expect(router.replace).toHaveBeenCalledWith('/login');
  });

  it('servidor sem chave de pagamentos: avisa e não mostra o formulário', () => {
    renderPage({ settings: { ...settingsWith(), available: false } });
    expect(screen.getByText('Pagamentos desligados neste servidor')).toBeInTheDocument();
    expect(screen.queryByLabelText('Client Secret (sk_…)')).toBeNull();
  });
});

describe('Gateway de Pagamento: saques', () => {
  it('mostra os limites e a taxa (custo da banca) com o exemplo', async () => {
    renderPage();
    expect(screen.getByRole('switch', { name: 'Saques liberados' })).toBeChecked();
    expect(screen.getByLabelText('Mínimo por saque')).toHaveValue('20,00');
    expect(screen.getByLabelText('Máximo por saque')).toHaveValue('5.000,00');
    expect(screen.getByLabelText('Saques por dia')).toHaveValue('3');
    expect(screen.getByLabelText('Limite automático')).toHaveValue('0,00');
    expect(screen.getByText(/R\$ 0,00 = todos os saques vão para análise/)).toBeInTheDocument();
    expect(screen.getByText('Taxa do gateway (custo da banca)')).toBeInTheDocument();
    expect(screen.getByText('O cliente recebe o valor cheio')).toBeInTheDocument();
    expect(screen.getByLabelText('Taxa fixa por saque')).toHaveValue('0,50');
    expect(screen.getByLabelText('Taxa percentual')).toHaveValue('1,5');
    // R$ 100: 0,50 + 1,5% = R$ 2,00.
    expect(screen.getByLabelText('Exemplo da taxa')).toHaveTextContent(
      'Exemplo: saque de R$ 100,00 → banca paga R$ 2,00 ao gateway; o cliente recebe R$ 100,00.',
    );
    expect(saveWithdrawals()).toBeDisabled();

    await userEvent.clear(screen.getByLabelText('Taxa percentual'));
    await userEvent.type(screen.getByLabelText('Taxa percentual'), '2');
    expect(screen.getByLabelText('Exemplo da taxa')).toHaveTextContent('banca paga R$ 2,50 ao gateway');
  });

  it('valida como a API (mínimo ≤ máximo, saques por dia, limite automático, %) sem chamar a action', async () => {
    renderPage();
    const min = screen.getByLabelText('Mínimo por saque');
    await userEvent.clear(min);
    await userEvent.type(min, '600000');
    const daily = screen.getByLabelText('Saques por dia');
    await userEvent.clear(daily);
    await userEvent.type(daily, '51');
    const auto = screen.getByLabelText('Limite automático');
    await userEvent.type(auto, '9000000');
    const pct = screen.getByLabelText('Taxa percentual');
    await userEvent.clear(pct);
    await userEvent.type(pct, '101');
    await userEvent.click(saveWithdrawals());

    expect(screen.getByText('O mínimo não pode passar do máximo.')).toBeInTheDocument();
    expect(screen.getByText('De 1 a 50 saques por dia.')).toBeInTheDocument();
    expect(screen.getByText('O limite automático não pode passar do máximo.')).toBeInTheDocument();
    expect(screen.getByText('Entre 0% e 100%, com até 2 casas decimais.')).toBeInTheDocument();
    expect(actions.saveWithdrawalSettingsAction).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Descartar alterações' }));
    expect(min).toHaveValue('20,00');
    expect(screen.queryByText('De 1 a 50 saques por dia.')).toBeNull();
  });

  it('salva com a taxa no payload; erros de campo da API aparecem', async () => {
    const saved = { ...WITHDRAWALS, enabled: false, dailyCount: 5, autoLimitCents: 10000, feePercentBps: 200 };
    actions.saveWithdrawalSettingsAction.mockResolvedValueOnce({ ok: true, data: saved });
    renderPage();
    await userEvent.click(screen.getByRole('switch', { name: 'Saques liberados' }));
    const daily = screen.getByLabelText('Saques por dia');
    await userEvent.clear(daily);
    await userEvent.type(daily, '5');
    await userEvent.type(screen.getByLabelText('Limite automático'), '10000');
    const pct = screen.getByLabelText('Taxa percentual');
    await userEvent.clear(pct);
    await userEvent.type(pct, '2');
    await userEvent.click(saveWithdrawals());

    expect(actions.saveWithdrawalSettingsAction).toHaveBeenCalledExactlyOnceWith(saved);
    expect(toast.success).toHaveBeenCalledWith('Limites de saque salvos.');
    expect(router.refresh).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Salvar saques' })).toBeDisabled();

    actions.saveWithdrawalSettingsAction.mockResolvedValueOnce({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { feeFixedCents: 'Taxa fixa de até R$ 1.000,00.' },
    });
    await userEvent.type(screen.getByLabelText('Taxa fixa por saque'), '1');
    await userEvent.click(saveWithdrawals());
    expect(screen.getByText('Taxa fixa de até R$ 1.000,00.')).toBeInTheDocument();
    expect(screen.getByText('Corrija os campos destacados.')).toBeInTheDocument();
  });
});

describe('Gateway de Pagamento: somente consulta', () => {
  it('sem payments.manage: sem formulário de credenciais nem botões; saques desabilitados', () => {
    renderPage({ canManage: false });
    expect(screen.getByText(/Somente consulta/)).toBeInTheDocument();
    expect(within(card()).getByText('Configurado')).toBeInTheDocument();
    expect(screen.queryByLabelText('Client Secret (sk_…)')).toBeNull();
    for (const name of [
      'Salvar credenciais',
      'Testar conexão',
      'Tornar ativo',
      'Salvar saques',
      'Descartar alterações',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.getByRole('switch', { name: 'Saques liberados' })).toBeDisabled();
    expect(screen.getByLabelText('Mínimo por saque')).toBeDisabled();
    expect(screen.getByLabelText('Taxa percentual')).toBeDisabled();
  });
});

describe('Gateway de Pagamento: página (servidor)', () => {
  const ok = <T,>(data: T) => ({ ok: true, status: 200, data });

  it('sem payments.read: 403, sem consultar a API', async () => {
    gate.session.operator.permissions = ['users.read'];
    render(await GatewayPage());
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(api.getPaymentSettings).not.toHaveBeenCalled();
    expect(api.getWithdrawalSettings).not.toHaveBeenCalled();
  });

  it('payments.read consulta; payments.manage edita', async () => {
    api.getPaymentSettings.mockResolvedValue(ok(settingsWith()));
    api.getWithdrawalSettings.mockResolvedValue(ok(WITHDRAWALS));
    gate.session.operator.permissions = ['payments.read'];
    const { unmount } = render(await GatewayPage());
    expect(api.getPaymentSettings).toHaveBeenCalledExactlyOnceWith(gate.session);
    expect(screen.getByLabelText('Mínimo por saque')).toHaveValue('20,00');
    expect(screen.queryByRole('button', { name: 'Salvar saques' })).toBeNull();
    unmount();

    gate.session.operator.permissions = ['payments.read', 'payments.manage'];
    render(await GatewayPage());
    expect(saveWithdrawals()).toBeInTheDocument();
    expect(saveCredentials()).toBeInTheDocument();
  });

  it('falhas: gateway mostra o erro; saques sozinhos mostram o erro na seção; sessão inválida chama unauthorized', async () => {
    gate.session.operator.permissions = ['payments.read'];
    const fail = (status: number, code: string) => ({
      ok: false,
      status,
      error: { statusCode: status, code, message: 'x' },
    });
    api.getPaymentSettings.mockResolvedValue(ok(settingsWith()));
    api.getWithdrawalSettings.mockResolvedValue(fail(500, 'INTERNAL'));
    const { unmount } = render(await GatewayPage());
    expect(screen.getByText('Não foi possível carregar os limites de saque')).toBeInTheDocument();
    expect(card()).toBeInTheDocument();
    unmount();

    api.getPaymentSettings.mockResolvedValue(fail(500, 'INTERNAL'));
    render(await GatewayPage());
    expect(screen.getByText('Não foi possível carregar o gateway de pagamento')).toBeInTheDocument();

    api.getPaymentSettings.mockResolvedValue(fail(401, 'SESSION_INVALID'));
    await expect(GatewayPage()).rejects.toThrow('unauthorized');
  });
});
