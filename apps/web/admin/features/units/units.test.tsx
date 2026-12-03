import type {
  AdminDraw,
  AdminGiftMilharSettings,
  AdminPromoterOption,
  AdminQuoteTableSummary,
  AdminUserDetail,
  AdminUserListItem,
  Page,
} from '@sysjb/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseUnitsQuery } from '@/lib/admin/units';
import { GiftMilharCard } from './components/gift-milhar-card';
import type { UnitDetailState } from './components/unit-settings-sheet';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
const redirect = vi.fn((href: string) => {
  throw new Error(`redirect:${href}`);
});
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/unidades',
  redirect: (href: string) => redirect(href),
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const updateUnitSettingsAction = vi.fn();
const updateUnitProfileAction = vi.fn();
const setUnitStatusAction = vi.fn();
const saveGiftMilharSettingsAction = vi.fn();
const creditWalletAction = vi.fn();
const debitWalletAction = vi.fn();
vi.mock('@/app/admin/actions', () => ({
  updateUnitSettingsAction: (...args: unknown[]) => updateUnitSettingsAction(...args),
  updateUnitProfileAction: (...args: unknown[]) => updateUnitProfileAction(...args),
  setUnitStatusAction: (...args: unknown[]) => setUnitStatusAction(...args),
  saveGiftMilharSettingsAction: (...args: unknown[]) => saveGiftMilharSettingsAction(...args),
  creditWalletAction: (...args: unknown[]) => creditWalletAction(...args),
  debitWalletAction: (...args: unknown[]) => debitWalletAction(...args),
}));

const gate = { ok: true as const, session: { operator: { permissions: [] as string[] } } };
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = {
  listUsers: vi.fn(),
  getUser: vi.fn(),
  listQuoteTables: vi.fn(),
  getGiftMilharSettings: vi.fn(),
  listPromoterOptions: vi.fn(),
};
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { Units } = await import('./index');
const { default: UnitsPage } = await import('@/app/admin/(panel)/unidades/page');

const UNIT_ID = '11111111-1111-4111-8111-111111111111';
const TABLE_ID = '55555555-5555-4555-8555-555555555555';
const DEFAULT_TABLE_ID = '66666666-6666-4666-8666-666666666666';
const PROMOTER_ID = '33333333-3333-4333-8333-333333333333';
const PROMOTERS = [{ id: PROMOTER_ID, displayId: 7, name: 'Promotor Balthazar' }] as AdminPromoterOption[];

const unitItem = (over: Partial<AdminUserListItem> = {}): AdminUserListItem => ({
  id: UNIT_ID,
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
  quoteTable: { id: TABLE_ID, name: 'Tabela VIP', label: '900/1/9000', isDefault: false, own: true },
  giftMilharEnabled: true,
  retainPrizes: false,
  dailyLimitEnabled: true,
  dailyLimitCents: 50000,
  ...over,
});

const ITEMS = [
  unitItem(),
  unitItem({
    id: '22222222-2222-4222-8222-222222222222',
    displayId: 33,
    name: 'Maria Lima',
    region: null,
    unitCommissionBps: 0,
    promoter: {
      id: '33333333-3333-4333-8333-333333333333',
      displayId: 7,
      name: 'Promotor Balthazar',
      commissionBps: 700,
    },
    quoteTable: { id: DEFAULT_TABLE_ID, name: 'Padrão', label: '800/1/8000', isDefault: true, own: false },
    giftMilharEnabled: false,
    retainPrizes: true,
    dailyLimitEnabled: false,
    dailyLimitCents: 20000,
  }),
];

const page = (over: Partial<Page<AdminUserListItem>> = {}): Page<AdminUserListItem> => ({
  items: ITEMS,
  page: 1,
  pageSize: 25,
  total: 2,
  totalPages: 1,
  ...over,
});

const detailUnit = (over: Partial<AdminUserDetail> = {}): AdminUserDetail =>
  ({
    ...unitItem(),
    email: null,
    birthDate: '1990-01-01',
    inviteCode: 'ABC123',
    lastLoginAt: null,
    wallet: {
      balanceJb: 5000,
      bonusJb: 700,
      prizesJb: 12000,
      balanceGames: 300,
      bonusGames: 0,
      prizesGames: 0,
      withdrawable: 12000,
      totalAvailableJb: 17700,
      totalAvailableGames: 300,
    },
    promoterCommissionBps: null,
    casinoCommissionBps: 0,
    todaySpentCents: 12345,
    ...over,
  }) as AdminUserDetail;

const TABLES: AdminQuoteTableSummary[] = [
  { id: DEFAULT_TABLE_ID, name: 'Padrão', isDefault: true, usersCount: 10, updatedAt: '2026-01-01T00:00:00.000Z' },
  { id: TABLE_ID, name: 'Tabela VIP', isDefault: false, usersCount: 1, updatedAt: '2026-01-01T00:00:00.000Z' },
];

const GIFT: AdminGiftMilharSettings = { enabled: true, minPuleCents: 1000, stakeCents: 10, placement: 'p1' };

const opened = (unit: AdminUserDetail): UnitDetailState => ({ id: unit.id, status: 'ok', unit });

function renderUnits({
  raw = {},
  detail = null,
  manageUnits = true,
  updateProfile = false,
  changeStatus = false,
  draws = null,
  manageQuotes = true,
  quoteTables = TABLES,
  adjustWallet = false,
  promoters = PROMOTERS,
  result = page(),
}: {
  raw?: Record<string, string>;
  detail?: UnitDetailState | null;
  manageUnits?: boolean;
  updateProfile?: boolean;
  changeStatus?: boolean;
  draws?: AdminDraw[] | null;
  manageQuotes?: boolean;
  quoteTables?: AdminQuoteTableSummary[] | null;
  adjustWallet?: boolean;
  promoters?: AdminPromoterOption[] | null;
  result?: Page<AdminUserListItem>;
} = {}) {
  return render(
    <Units
      query={parseUnitsQuery(raw)}
      result={result}
      promoters={promoters}
      detail={detail}
      quoteTables={quoteTables}
      draws={draws}
      permissions={{ manageUnits, manageQuotes, adjustWallet, updateProfile, changeStatus }}
    />,
  );
}

const table = () => screen.getByRole('table', { name: 'Unidades' });
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((c) => c.textContent);
const giftCard = () => screen.getByText('Milhar Brinde da banca').closest('[data-slot="card"]') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  api.listPromoterOptions.mockResolvedValue({ ok: true, status: 200, data: PROMOTERS });
  gate.session.operator.permissions = [];
});

describe('Unidades: lista', () => {
  it('colunas: unidade, situação, região, comissão (cotação, %), promotor, brinde, reter prêmios e limite', () => {
    renderUnits({ result: page({ items: [ITEMS[0]!, { ...ITEMS[1]!, status: 'BLOCKED' }] }) });
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Unidade',
      'Situação',
      'Região',
      'Comissão',
      'Promotor',
      'Milhar Brinde',
      'Reter prêmios',
      'Limite diário',
    ]);
    const [first, second] = within(table()).getAllByRole('row').slice(1);
    // Comissão = cotação em uso + % da unidade; o nome da tabela fica na dica.
    expect(within(first!).getByText('900/1/9000').parentElement).toHaveAttribute('title', 'Tabela: Tabela VIP');
    expect(within(second!).getByText('800/1/8000').parentElement).toHaveAttribute('title', 'Padrão da banca: Padrão');
    expect(cells(first!)).toEqual([
      '1020 | José Ávila',
      'Ativa',
      'RJ',
      '900/1/9000, 12,5%',
      '—',
      'Ligado',
      'Não',
      'R$ 500,00',
    ]);
    expect(cells(second!)).toEqual([
      '33 | Maria Lima',
      'Bloqueada',
      '—',
      '800/1/8000, 0%',
      'Promotor Balthazar7%',
      'Desligado',
      'Sim',
      'Sem limite',
    ]);
  });

  it('busca navega para a primeira página; edição usa navegação completa sem abrir carregamento otimista', async () => {
    renderUnits({ raw: { page: '2', pageSize: '50' } });
    const search = screen.getByRole('searchbox', { name: 'Nome, CPF, telefone ou número' });
    await userEvent.type(search, ' maria ');
    await userEvent.click(screen.getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith('/unidades?search=maria&pageSize=50');

    const link = screen.getByRole('link', { name: 'Configurar a unidade 1020 José Ávila' });
    expect(link).toHaveAttribute('href', `/unidades?pageSize=50&page=2&unidade=${UNIT_ID}`);
    await userEvent.click(link);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Carregando unidade…')).not.toBeInTheDocument();
  });
});

describe('Unidades: filtros', () => {
  const filters = () => screen.getByRole('form', { name: 'Filtros' });

  it('padrão: ativas e todos os promotores; Pesquisar leva à página 1 com busca, filtros e tamanho', async () => {
    renderUnits({ raw: { page: '3', pageSize: '50', search: 'jo' } });
    expect(within(filters()).getByRole('combobox', { name: 'Situação' })).toHaveTextContent('Ativas');
    expect(within(filters()).getByRole('combobox', { name: 'Cobradores' })).toHaveTextContent('Todos os cobradores');
    expect(within(filters()).getByRole('link', { name: 'Limpar' })).toHaveAttribute('href', '/unidades');

    await userEvent.click(within(filters()).getByRole('combobox', { name: 'Situação' }));
    await userEvent.click(screen.getByRole('option', { name: 'Bloqueadas' }));
    await userEvent.click(within(filters()).getByRole('combobox', { name: 'Cobradores' }));
    await userEvent.click(screen.getByRole('option', { name: '7 · Promotor Balthazar' }));
    await userEvent.click(within(filters()).getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith(
      `/unidades?search=jo&situacao=bloqueadas&promotor=${PROMOTER_ID}&pageSize=50`,
    );
  });

  it('filtros da URL ficam escolhidos e seguem no link da gaveta', () => {
    renderUnits({ raw: { situacao: 'todas', promotor: PROMOTER_ID } });
    expect(within(filters()).getByRole('combobox', { name: 'Situação' })).toHaveTextContent('Todas');
    expect(within(filters()).getByRole('combobox', { name: 'Cobradores' })).toHaveTextContent('7 · Promotor Balthazar');
    expect(screen.getByRole('link', { name: 'Configurar a unidade 1020 José Ávila' })).toHaveAttribute(
      'href',
      `/unidades?situacao=todas&promotor=${PROMOTER_ID}&unidade=${UNIT_ID}`,
    );
  });

  it('sem as opções de promotor o filtro some, mas o promotor da URL continua valendo', async () => {
    renderUnits({ raw: { promotor: PROMOTER_ID }, promoters: null });
    expect(within(filters()).queryByRole('combobox', { name: 'Cobradores' })).not.toBeInTheDocument();
    await userEvent.click(within(filters()).getByRole('button', { name: 'Pesquisar' }));
    expect(router.push).toHaveBeenCalledWith(`/unidades?promotor=${PROMOTER_ID}`);
  });

  it('Imprimir abre a impressão; PDF leva os filtros (sem paginação); o papel diz os filtros', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderUnits({ raw: { search: 'jo', situacao: 'bloqueadas', promotor: PROMOTER_ID, page: '2', pageSize: '50' } });
    await userEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
    expect(print).toHaveBeenCalledOnce();
    const pdf = screen.getByRole('link', { name: 'PDF' });
    expect(pdf).toHaveAttribute('href', `/unidades/pdf?search=jo&situacao=bloqueadas&promotor=${PROMOTER_ID}`);
    expect(pdf).toHaveAttribute('target', '_blank');
    expect(screen.queryByRole('searchbox', { name: 'Pesquisar nesta página' })).not.toBeInTheDocument();
    expect(document.querySelector('[data-print-header]')).toHaveTextContent(
      'Busca: jo · Situação: Bloqueadas · Promotor: 7 · Promotor Balthazar',
    );
  });

  it('a lista vazia explica conforme o filtro', () => {
    const { unmount } = renderUnits({ result: page({ items: [], total: 0 }) });
    expect(screen.getByText('Nenhuma unidade ativa.')).toBeInTheDocument();
    unmount();
    renderUnits({ raw: { search: 'x' }, result: page({ items: [], total: 0 }) });
    expect(screen.getByText('Nenhuma unidade encontrada para esses filtros.')).toBeInTheDocument();
  });
});

const openSettingsTab = (name: string) => userEvent.click(within(screen.getByRole('dialog')).getByRole('tab', { name }));

describe('Unidades: configurações da unidade', () => {
  it('salva cobrador, base líquida e taxa específica da Fazendinha', async () => {
    const saved = {
      collectorId: PROMOTER_ID,
      collectorCommissionBps: 750,
      collectorCommissionBase: 'net',
      fazendinhaCollectorCommissionBps: 275,
    } as const;
    updateUnitSettingsAction.mockResolvedValueOnce({ ok: true, data: detailUnit(saved) });
    renderUnits({ detail: opened(detailUnit()) });
    const sheet = within(screen.getByRole('dialog'));
    await openSettingsTab('Cobrador');
    await userEvent.click(sheet.getByRole('combobox', { name: 'Cobrador' }));
    await userEvent.click(screen.getByRole('option', { name: /Promotor Balthazar/ }));
    await userEvent.type(sheet.getByLabelText('Comissão do cobrador (%)'), '7,5');
    await userEvent.click(sheet.getByRole('combobox', { name: 'Comissão sobre' }));
    await userEvent.click(screen.getByRole('option', { name: 'Líquido' }));
    await openSettingsTab('Fazendinha');
    await userEvent.type(sheet.getByLabelText('Comissão do cobrador na Fazendinha (%)'), '2,75');
    await userEvent.click(sheet.getByRole('button', { name: 'Salvar Unidade' }));
    expect(updateUnitSettingsAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, saved);
  });

  it('salva comissão por modalidade e permissões de Cassino e Fazendinha', async () => {
    const saved = { unitModalityCommissionBps: { centena: 400 }, casinoEnabled: false, fazendinhaEnabled: false };
    updateUnitSettingsAction.mockResolvedValueOnce({ ok: true, data: detailUnit(saved) });
    renderUnits({ detail: opened(detailUnit()) });
    const sheet = within(screen.getByRole('dialog'));
    await openSettingsTab('Cotação');
    await userEvent.selectOptions(sheet.getByLabelText('Modalidade'), 'centena');
    await userEvent.type(sheet.getByLabelText('Comissão (%)'), '4');
    await userEvent.click(sheet.getByRole('button', { name: 'Adicionar comissão' }));
    await openSettingsTab('Loterias');
    await userEvent.click(sheet.getByRole('switch', { name: 'Cassino' }));
    await openSettingsTab('Fazendinha');
    await userEvent.click(sheet.getByRole('switch', { name: 'Fazendinha' }));
    await userEvent.click(sheet.getByRole('button', { name: 'Salvar Unidade' }));
    expect(updateUnitSettingsAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, saved);
  });

  it('só bloqueia após confirmação e oferece desbloqueio ao concluir', async () => {
    setUnitStatusAction.mockResolvedValueOnce({ ok: true, data: detailUnit({ status: 'BLOCKED' }) });
    renderUnits({ detail: opened(detailUnit()), changeStatus: true });
    const sheet = within(screen.getByRole('dialog'));
    await userEvent.click(sheet.getByRole('button', { name: 'Bloquear' }));
    expect(setUnitStatusAction).not.toHaveBeenCalled();
    const confirmation = within(screen.getByRole('alertdialog'));
    await userEvent.click(confirmation.getByRole('button', { name: 'Confirmar bloqueio' }));
    expect(setUnitStatusAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, 'BLOCKED');
    expect(await sheet.findByRole('button', { name: 'Desbloquear' })).toBeInTheDocument();
  });

  it('salva apenas os dados editados no Perfil', async () => {
    const unit = detailUnit();
    updateUnitProfileAction.mockResolvedValueOnce({
      ok: true,
      data: { ...unit, name: 'José Martins', unitNotes: 'Revisar cadastro', unitType: 'REGION_MANAGER' },
    });
    renderUnits({ detail: opened(unit), updateProfile: true });
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Perfil', 'Carteira', 'Cobrador', 'Cotação', 'Loterias', 'Fazendinha', 'Web',
    ]);
    const input = sheet.getByLabelText('Nome da unidade');
    await userEvent.clear(input);
    await userEvent.type(input, 'José Martins');
    await userEvent.type(sheet.getByLabelText('Observações'), 'Revisar cadastro');
    await userEvent.click(sheet.getByRole('combobox', { name: 'Tipo' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Unidade', 'Promotor', 'Gerente de Região',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Gerente de Região' }));
    await userEvent.click(sheet.getByRole('button', { name: 'Salvar Unidade' }));
    expect(updateUnitProfileAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, {
      name: 'José Martins',
      unitNotes: 'Revisar cadastro',
      unitType: 'REGION_MANAGER',
    });
  });

  it('salva o acesso Web e limpa o campo de senha após a alteração', async () => {
    const unit = detailUnit();
    updateUnitProfileAction.mockResolvedValueOnce({ ok: true, data: { ...unit, webAccessEnabled: false } });
    renderUnits({ detail: opened(unit), updateProfile: true, changeStatus: true });
    await openSettingsTab('Web');
    const sheet = within(screen.getByRole('dialog'));
    const access = sheet.getByRole('switch', { name: 'Ativar acesso Web' });
    const password = sheet.getByLabelText('Nova senha');
    await userEvent.click(access);
    await userEvent.type(password, 'Senha-nova-123');
    await userEvent.click(sheet.getByRole('button', { name: 'Salvar acesso Web' }));
    expect(updateUnitProfileAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, {
      webAccessEnabled: false,
      password: 'Senha-nova-123',
    });
    expect(access).not.toBeChecked();
    expect(password).toHaveValue('');
  });

  it('exibe as extrações apenas em Loterias e salva a restrição', async () => {
    const draw: AdminDraw = {
      id: '99999999-9999-4999-8999-999999999999',
      code: 'LT01',
      name: 'Extração de teste',
      group: 'Grupo',
      hour: 10,
      drawTime: '10:00',
      closesAt: '09:45',
      weekdays: [1],
      games: ['lotteries', 'fazendinha'],
      result: null,
      active: true,
      sortOrder: 1,
      hasBets: false,
    };
    const unit = detailUnit();
    updateUnitSettingsAction.mockResolvedValueOnce({ ok: true, data: { ...unit, disabledDrawIds: [draw.id] } });
    renderUnits({ detail: opened(unit), draws: [draw] });
    const sheet = within(screen.getByRole('dialog'));
    const checkbox = () => sheet.getByRole('checkbox', { name: /Extração de teste/ });
    await openSettingsTab('Loterias');
    expect(checkbox()).toBeChecked();
    await userEvent.click(checkbox());
    await openSettingsTab('Fazendinha');
    expect(sheet.queryByRole('group', { name: 'Extrações permitidas' })).not.toBeInTheDocument();
    await userEvent.click(sheet.getByRole('button', { name: 'Salvar Unidade' }));
    expect(updateUnitSettingsAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, { disabledDrawIds: [draw.id] });
    await openSettingsTab('Loterias');
    expect(checkbox()).not.toBeChecked();
    expect(sheet.getByRole('button', { name: 'Salvar Unidade' })).toBeDisabled();
  });

  it('mostra o apostado hoje e o limite; salva só o que mudou', async () => {
    updateUnitSettingsAction.mockResolvedValue({
      ok: true,
      data: detailUnit({ unitCommissionBps: 1000, giftMilharEnabled: false }),
    });
    renderUnits({ detail: opened(detailUnit()) });
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByRole('heading', { name: '1020 | JOSÉ ÁVILA' })).toBeInTheDocument();
    await openSettingsTab('Carteira');
    expect(sheet).toHaveTextContent('Apostado hojeR$ 123,45');
    expect(sheet).toHaveTextContent('Limite diárioR$ 500,00');

    const save = within(sheet).getByRole('button', { name: 'Salvar Unidade' });
    expect(save).toBeDisabled();

    await openSettingsTab('Cotação');
    const commission = within(sheet).getByLabelText('Comissão da unidade (%)');
    expect(commission).toHaveValue('12,5');
    await userEvent.clear(commission);
    await userEvent.type(commission, '10');
    await openSettingsTab('Perfil');
    await userEvent.click(within(sheet).getByRole('switch', { name: 'Milhar Brinde' }));
    await userEvent.click(save);

    expect(updateUnitSettingsAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, {
      unitCommissionBps: 1000,
      giftMilharEnabled: false,
    });
    expect(router.refresh).toHaveBeenCalled();
    expect(within(sheet).getByRole('switch', { name: 'Milhar Brinde' })).not.toBeChecked();
    expect(await within(sheet).findByRole('button', { name: 'Salvar Unidade' })).toBeDisabled();
  });

  it('limite diário: ligar exige valor; o valor vai em centavos', async () => {
    updateUnitSettingsAction.mockResolvedValue({ ok: true, data: detailUnit() });
    renderUnits({ detail: opened(detailUnit({ dailyLimitEnabled: false, dailyLimitCents: null })) });
    const sheet = screen.getByRole('dialog');
    await openSettingsTab('Carteira');
    expect(sheet).toHaveTextContent('Limite diárioSem limite');
    await openSettingsTab('Loterias');
    expect(within(sheet).queryByLabelText('Valor do limite diário')).not.toBeInTheDocument();

    await userEvent.click(within(sheet).getByRole('switch', { name: 'Limite diário de apostas' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar Unidade' }));
    expect(within(sheet).getByRole('alert')).toHaveTextContent('Informe o limite diário para ligá-lo.');
    expect(updateUnitSettingsAction).not.toHaveBeenCalled();

    await userEvent.type(within(sheet).getByLabelText('Valor do limite diário'), '25000');
    expect(within(sheet).getByLabelText('Valor do limite diário')).toHaveValue('250,00');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar Unidade' }));
    expect(updateUnitSettingsAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, {
      dailyLimitEnabled: true,
      dailyLimitCents: 25000,
    });
  });

  it('comissão inválida avisa no campo; erros da API aparecem nos campos e na mensagem', async () => {
    updateUnitSettingsAction.mockResolvedValue({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { retainPrizes: 'Não dá para reter agora.' },
    });
    renderUnits({ detail: opened(detailUnit()) });
    const sheet = screen.getByRole('dialog');
    await openSettingsTab('Cotação');
    const commission = within(sheet).getByLabelText('Comissão da unidade (%)');
    await userEvent.clear(commission);
    await userEvent.type(commission, '150');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar Unidade' }));
    expect(within(sheet).getByRole('alert')).toHaveTextContent('Entre 0% e 100%');
    expect(commission).toHaveAttribute('aria-invalid', 'true');
    expect(updateUnitSettingsAction).not.toHaveBeenCalled();

    await userEvent.clear(commission);
    await userEvent.type(commission, '12,5');
    await openSettingsTab('Perfil');
    await userEvent.click(within(sheet).getByRole('switch', { name: 'Reter prêmios' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar Unidade' }));
    expect(updateUnitSettingsAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, { retainPrizes: true });
    expect(sheet).toHaveTextContent('Não dá para reter agora.');
    expect(sheet).toHaveTextContent('Corrija os campos destacados.');
  });

  it('sem units.manage: somente consulta (campos desabilitados, sem salvar)', async () => {
    renderUnits({ detail: opened(detailUnit()), manageUnits: false });
    const sheet = screen.getByRole('dialog');
    expect(sheet).toHaveTextContent('Somente consulta');
    expect(within(sheet).getByRole('switch', { name: 'Milhar Brinde' })).toBeDisabled();
    await openSettingsTab('Cobrador');
    expect(within(sheet).getByRole('combobox', { name: 'Região' })).toBeDisabled();
    await openSettingsTab('Cotação');
    expect(within(sheet).getByLabelText('Comissão da unidade (%)')).toBeDisabled();
    expect(within(sheet).getByRole('combobox', { name: 'Tabela de cotação' })).toHaveTextContent('Tabela VIP');
    expect(within(sheet).queryByRole('button', { name: 'Salvar Unidade' })).not.toBeInTheDocument();
  });

  it('a tabela padrão aparece uma vez só ("Padrão da banca"); presa nela, a unidade ainda vê a opção fixa', async () => {
    const defaultTable = { id: DEFAULT_TABLE_ID, name: 'Padrão', label: '800/1/8000', isDefault: true };
    const options = () => screen.getAllByRole('option').map((option) => option.textContent);
    const quoteSelect = () => within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Tabela de cotação' });

    const { unmount } = renderUnits({ detail: opened(detailUnit({ quoteTable: { ...defaultTable, own: false } })) });
    await openSettingsTab('Cotação');
    await userEvent.click(quoteSelect());
    expect(options()).toEqual(['Padrão da banca (Padrão)', 'Tabela VIP']);
    unmount();

    renderUnits({ detail: opened(detailUnit({ quoteTable: { ...defaultTable, own: true } })) });
    await openSettingsTab('Cotação');
    await userEvent.click(quoteSelect());
    expect(options()).toEqual(['Padrão da banca (Padrão)', 'Padrão (fixa nesta unidade)', 'Tabela VIP']);
  });

  it('unidade sem tabela própria mostra a padrão da banca; não encontrada e erro avisam', async () => {
    const { unmount } = renderUnits({
      detail: opened(
        detailUnit({
          quoteTable: { id: DEFAULT_TABLE_ID, name: 'Padrão', label: '800/1/8000', isDefault: true, own: false },
        }),
      ),
    });
    await openSettingsTab('Cotação');
    expect(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Tabela de cotação' })).toHaveTextContent(
      'Padrão da banca (Padrão)',
    );
    unmount();
    const other = renderUnits({ detail: { id: UNIT_ID, status: 'not-found' } });
    expect(screen.getByRole('heading', { name: 'Unidade não encontrada' })).toBeInTheDocument();
    other.unmount();
    renderUnits({ detail: { id: UNIT_ID, status: 'error', message: 'Serviço indisponível.' } });
    expect(screen.getByRole('dialog')).toHaveTextContent('Serviço indisponível.');
  });

  it('fechar a gaveta volta para a lista com os filtros', async () => {
    renderUnits({ raw: { search: 'jose' }, detail: opened(detailUnit()) });
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Fechar' }));
    expect(router.push).toHaveBeenCalledWith('/unidades?search=jose', { scroll: false });
  });
});

describe('Unidades: carteira (crédito e débito manual)', () => {
  const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const sheet = () => screen.getByRole('dialog');
  const balances = () => within(sheet()).getByLabelText('Saldos da carteira');
  const walletForm = () => within(sheet()).getByRole('form', { name: 'Lançamento manual' });
  const submitButton = (name: string) => within(walletForm()).getByRole('button', { name: name === 'Debitar' ? 'Revisar débito' : 'Revisar crédito' });
  const keyOf = (call: unknown[]) => (call[1] as { idempotencyKey: string }).idempotencyKey;

  async function fillDebit(amountDigits: string, note: string) {
    await userEvent.click(within(walletForm()).getByRole('button', { name: 'Debitar' }));
    await userEvent.click(within(walletForm()).getByRole('combobox', { name: /Debitar de|Creditar em/ }));
    await userEvent.click(screen.getByRole('option', { name: 'Prêmios (saque)' }));
    await userEvent.type(within(walletForm()).getByLabelText('Valor'), amountDigits);
    await userEvent.type(within(walletForm()).getByLabelText('Motivo'), note);
  }

  it('sem wallet.adjust: só os saldos, sem Creditar nem Debitar', async () => {
    renderUnits({ detail: opened(detailUnit()) });
    await openSettingsTab('Carteira');
    expect(balances()).toHaveTextContent('SaldoR$ 50,00');
    expect(balances()).toHaveTextContent('BônusR$ 7,00');
    expect(balances()).toHaveTextContent('Prêmios (saque)R$ 120,00');
    expect(balances()).toHaveTextContent('GamesR$ 3,00');
    expect(within(sheet()).queryByRole('form', { name: 'Lançamento manual' })).not.toBeInTheDocument();
    expect(within(sheet()).queryByRole('button', { name: 'Debitar' })).not.toBeInTheDocument();
  });

  it('bolsas: crédito em Saldo/Bônus/Games; débito em Saldo/Prêmios (saque)/Games', async () => {
    renderUnits({ detail: opened(detailUnit()), adjustWallet: true });
    await openSettingsTab('Carteira');
    await userEvent.click(within(walletForm()).getByRole('combobox', { name: /Debitar de|Creditar em/ }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Saldo', 'Bônus', 'Games']);
    await userEvent.click(screen.getByRole('option', { name: 'Bônus' }));
    await userEvent.click(within(walletForm()).getByRole('button', { name: 'Debitar' }));
    expect(within(walletForm()).getByRole('button', { name: 'Debitar', pressed: true })).toBeInTheDocument();
    // Bônus não é debitável: volta para Saldo.
    expect(within(walletForm()).getByRole('combobox', { name: /Debitar de|Creditar em/ })).toHaveTextContent('Saldo');
    expect(walletForm()).toHaveTextContent('Disponível: R$ 50,00');
    await userEvent.click(within(walletForm()).getByRole('combobox', { name: /Debitar de|Creditar em/ }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Saldo', 'Prêmios (saque)', 'Games', 'Prêmios de Games',
    ]);
  });

  it('valor e motivo obrigatórios: avisa nos campos, sem confirmar nem chamar a ação', async () => {
    renderUnits({ detail: opened(detailUnit()), adjustWallet: true });
    await openSettingsTab('Carteira');
    await userEvent.click(within(walletForm()).getByRole('button', { name: 'Debitar' }));
    await userEvent.type(within(walletForm()).getByLabelText('Motivo'), 'ab');
    await userEvent.click(submitButton('Debitar'));
    expect(walletForm()).toHaveTextContent('Informe o valor.');
    expect(walletForm()).toHaveTextContent('Informe o motivo (de 3 a 200 caracteres).');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(debitWalletAction).not.toHaveBeenCalled();
  });

  it('débito acima do disponível da bolsa (última leitura): avisa no campo, sem confirmar', async () => {
    renderUnits({ detail: opened(detailUnit()), adjustWallet: true });
    await openSettingsTab('Carteira');
    await fillDebit('12001', 'ajuste');
    expect(walletForm()).toHaveTextContent('Disponível: R$ 120,00');
    await userEvent.click(submitButton('Debitar'));
    expect(walletForm()).toHaveTextContent('Maior que o disponível em Prêmios (saque) (R$ 120,00 na última leitura).');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(debitWalletAction).not.toHaveBeenCalled();
    // Crédito não tem esse limite.
    await userEvent.click(within(walletForm()).getByRole('button', { name: 'Creditar' }));
    await userEvent.click(submitButton('Creditar'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Confirmar crédito');
  });

  it('débito: confirma (destrutivo), envia a chave e atualiza os saldos', async () => {
    debitWalletAction.mockResolvedValue({
      ok: true,
      data: detailUnit({ wallet: { ...detailUnit().wallet, prizesJb: 10500 } }),
    });
    renderUnits({ detail: opened(detailUnit()), adjustWallet: true });
    await openSettingsTab('Carteira');
    await fillDebit('1500', '  estorno de prêmio ');
    await userEvent.click(submitButton('Debitar'));
    const confirm = screen.getByRole('alertdialog');
    expect(confirm).toHaveTextContent('Confirmar débito');
    expect(confirm).toHaveTextContent('Debitar R$ 15,00 de Prêmios (saque) de 1020 | JOSÉ ÁVILA?');
    const button = within(confirm).getByRole('button', { name: 'Debitar' });
    expect(button).toHaveClass('bg-destructive');
    await userEvent.click(button);
    expect(debitWalletAction).toHaveBeenCalledExactlyOnceWith(UNIT_ID, {
      idempotencyKey: expect.stringMatching(KEY_RE),
      bucket: 'prizes',
      amountCents: 1500,
      note: 'estorno de prêmio',
    });
    expect(creditWalletAction).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(balances()).toHaveTextContent('Prêmios (saque)R$ 105,00');
    expect(within(walletForm()).getByLabelText('Valor')).toHaveValue('');
  });

  it('falha: tentar de novo reenvia a mesma chave; mudar o lançamento gera outra', async () => {
    debitWalletAction.mockResolvedValueOnce({
      ok: false,
      code: 'INSUFFICIENT_FUNDS',
      message: 'Saldo insuficiente na bolsa escolhida.',
    });
    debitWalletAction.mockRejectedValueOnce(new Error('rede'));
    renderUnits({ detail: opened(detailUnit()), adjustWallet: true });
    await openSettingsTab('Carteira');
    await fillDebit('10000', 'ajuste');
    await userEvent.click(submitButton('Debitar'));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Debitar' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'Saldo insuficiente em Prêmios (saque): disponível R$ 120,00 na última leitura.',
    );
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Debitar' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Não foi possível concluir. Tente novamente.');
    const [first, second] = debitWalletAction.mock.calls.map(keyOf);
    expect(first).toMatch(KEY_RE);
    expect(second).toBe(first);
    expect(router.refresh).not.toHaveBeenCalled();

    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));
    await userEvent.type(within(walletForm()).getByLabelText('Valor'), '{Backspace}');
    debitWalletAction.mockResolvedValueOnce({ ok: true, data: detailUnit() });
    await userEvent.click(submitButton('Debitar'));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Debitar' }));
    expect(debitWalletAction).toHaveBeenCalledTimes(3);
    expect(debitWalletAction.mock.calls[2]![1]).toMatchObject({ amountCents: 1000 });
    expect(keyOf(debitWalletAction.mock.calls[2]!)).not.toBe(first);
  });

  it('crédito: confirmação sem destaque destrutivo; sessão encerrada vai ao login', async () => {
    creditWalletAction.mockResolvedValue({ ok: false, code: 'SESSION_INVALID', message: 'x' });
    renderUnits({ detail: opened(detailUnit()), adjustWallet: true });
    await openSettingsTab('Carteira');
    await userEvent.click(within(walletForm()).getByRole('combobox', { name: /Debitar de|Creditar em/ }));
    await userEvent.click(screen.getByRole('option', { name: 'Bônus' }));
    await userEvent.type(within(walletForm()).getByLabelText('Valor'), '500');
    await userEvent.type(within(walletForm()).getByLabelText('Motivo'), 'cortesia');
    await userEvent.click(submitButton('Creditar'));
    const confirm = screen.getByRole('alertdialog');
    expect(confirm).toHaveTextContent('Creditar R$ 5,00 em Bônus de 1020 | JOSÉ ÁVILA?');
    const button = within(confirm).getByRole('button', { name: 'Creditar' });
    expect(button).not.toHaveClass('bg-destructive');
    await userEvent.click(button);
    expect(creditWalletAction).toHaveBeenCalledWith(
      UNIT_ID,
      expect.objectContaining({ bucket: 'bonus', amountCents: 500, note: 'cortesia' }),
    );
    expect(router.replace).toHaveBeenCalledWith('/login');
  });
});

describe('Milhar Brinde da banca', () => {
  it('explica que vale só com a banca e a unidade ligadas; salva a configuração inteira', async () => {
    saveGiftMilharSettingsAction.mockResolvedValue({ ok: true, data: { ...GIFT, stakeCents: 50, enabled: false } });
    render(<GiftMilharCard state={{ status: 'ok', settings: GIFT }} canManage />);
    const card = giftCard();
    expect(card).toHaveTextContent('aqui na banca e na unidade');
    expect(within(card).getByLabelText('Mínimo do pule')).toHaveValue('10,00');
    expect(within(card).getByLabelText('Valor do brinde')).toHaveValue('0,10');
    expect(within(card).getByRole('combobox', { name: 'Colocação' })).toHaveTextContent('1 PRÊMIO');
    const save = within(card).getByRole('button', { name: 'Salvar Milhar Brinde' });
    expect(save).toBeDisabled();

    await userEvent.click(within(card).getByRole('switch', { name: 'Brinde na banca' }));
    await userEvent.type(within(card).getByLabelText('Valor do brinde'), '0');
    expect(within(card).getByLabelText('Valor do brinde')).toHaveValue('1,00');
    await userEvent.click(save);
    expect(saveGiftMilharSettingsAction).toHaveBeenCalledExactlyOnceWith({
      enabled: false,
      minPuleCents: 1000,
      stakeCents: 100,
      placement: 'p1',
    });
    expect(within(card).getByLabelText('Valor do brinde')).toHaveValue('0,50');
    expect(router.refresh).toHaveBeenCalled();
  });

  it('valor fora do limite avisa na tela; erro da API aparece no campo', async () => {
    saveGiftMilharSettingsAction.mockResolvedValue({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { minPuleCents: 'Mínimo muito alto.' },
    });
    render(<GiftMilharCard state={{ status: 'ok', settings: GIFT }} canManage />);
    const card = giftCard();
    const stake = within(card).getByLabelText('Valor do brinde');
    await userEvent.clear(stake);
    await userEvent.click(within(card).getByRole('button', { name: 'Salvar Milhar Brinde' }));
    expect(within(card).getByRole('alert')).toHaveTextContent('Entre R$ 0,01 e R$ 100,00.');
    expect(saveGiftMilharSettingsAction).not.toHaveBeenCalled();

    await userEvent.type(stake, '25');
    await userEvent.click(within(card).getByRole('button', { name: 'Salvar Milhar Brinde' }));
    expect(card).toHaveTextContent('Mínimo muito alto.');
    expect(card).toHaveTextContent('Corrija os campos destacados.');
  });

  it('só quotes.read: somente consulta', () => {
    render(<GiftMilharCard state={{ status: 'ok', settings: GIFT }} canManage={false} />);
    const card = giftCard();
    expect(within(card).getByRole('switch', { name: 'Brinde na banca' })).toBeDisabled();
    expect(within(card).getByLabelText('Mínimo do pule')).toBeDisabled();
    expect(within(card).queryByRole('button', { name: 'Salvar Milhar Brinde' })).not.toBeInTheDocument();
    expect(card).toHaveTextContent('Somente consulta');
  });
});

describe('Unidades: página (servidor)', () => {
  const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data });

  it('sem users.read: 403, sem consultar a API', async () => {
    render(await UnitsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(api.listUsers).not.toHaveBeenCalled();
  });

  it('Gerente: lista, tabelas e unidade da URL sem o cartão de Milhar Brinde', async () => {
    gate.session.operator.permissions = ['users.read', 'units.manage', 'quotes.read', 'quotes.manage', 'wallet.adjust'];
    api.listUsers.mockResolvedValue(ok(page()));
    api.getUser.mockResolvedValue(ok(detailUnit()));
    api.listQuoteTables.mockResolvedValue(ok(TABLES));
    render(await UnitsPage({ searchParams: Promise.resolve({ search: 'jo', unidade: UNIT_ID.toUpperCase() }) }));
    expect(api.listUsers).toHaveBeenCalledWith(gate.session, {
      page: 1,
      pageSize: 25,
      search: 'jo',
      status: 'ACTIVE',
      promoterId: '',
    });
    expect(screen.getByRole('combobox', { name: 'Cobradores', hidden: true })).toBeInTheDocument();
    expect(api.getUser).toHaveBeenCalledWith(gate.session, UNIT_ID);
    expect(screen.queryByText('Milhar Brinde da banca')).not.toBeInTheDocument();
    expect(api.getGiftMilharSettings).not.toHaveBeenCalled();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar Unidade' })).toBeInTheDocument();
    await openSettingsTab('Carteira');
    expect(within(screen.getByRole('dialog')).getByRole('form', { name: 'Lançamento manual' })).toBeInTheDocument();
  });

  it('filtros da URL vão para a API; falha nas opções de promotor só esconde o filtro', async () => {
    gate.session.operator.permissions = ['users.read'];
    api.listUsers.mockResolvedValue(ok(page()));
    api.listPromoterOptions.mockResolvedValue({ ok: false, status: 503, error: { code: 'X', message: 'x' } });
    render(await UnitsPage({ searchParams: Promise.resolve({ situacao: 'bloqueadas', promotor: PROMOTER_ID }) }));
    expect(api.listUsers).toHaveBeenCalledWith(gate.session, {
      page: 1,
      pageSize: 25,
      search: '',
      status: 'BLOCKED',
      promoterId: PROMOTER_ID,
    });
    expect(table()).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Cobradores' })).not.toBeInTheDocument();
  });

  it('só users.read: sem o card do brinde nem as tabelas; gaveta somente consulta', async () => {
    gate.session.operator.permissions = ['users.read'];
    api.listUsers.mockResolvedValue(ok(page()));
    api.getUser.mockResolvedValue(ok(detailUnit()));
    render(await UnitsPage({ searchParams: Promise.resolve({ unidade: UNIT_ID }) }));
    expect(api.listQuoteTables).not.toHaveBeenCalled();
    expect(api.getGiftMilharSettings).not.toHaveBeenCalled();
    expect(screen.queryByText('Milhar Brinde da banca')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('Somente consulta');
    expect(
      within(screen.getByRole('dialog')).queryByRole('form', { name: 'Lançamento manual' }),
    ).not.toBeInTheDocument();
  });

  it('página além do fim leva à última; falha da lista mostra o aviso', async () => {
    gate.session.operator.permissions = ['users.read'];
    api.listUsers.mockResolvedValue(ok(page({ page: 5, totalPages: 2 })));
    await expect(UnitsPage({ searchParams: Promise.resolve({ page: '5' }) })).rejects.toThrow(
      'redirect:/unidades?page=2',
    );
    api.listUsers.mockResolvedValue({
      ok: false,
      status: 503,
      error: { code: 'UNAUTHORIZED', message: 'x' },
    });
    render(await UnitsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText('Não foi possível carregar as unidades')).toBeInTheDocument();
  });
});
