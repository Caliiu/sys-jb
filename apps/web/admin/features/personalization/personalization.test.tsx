import { type AdminBranding, DEFAULT_HOME_LAYOUT, type HomeLayout, ROLE_PERMISSIONS } from '@sysjb/contracts';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/configuracoes/personalizacao',
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const toast = { success: vi.fn(), error: vi.fn() };
vi.mock('sonner', () => ({ toast }));

const actions = { saveBrandingAction: vi.fn(), saveHomeLayoutAction: vi.fn(), setReferralRateAction: vi.fn() };
vi.mock('@/app/admin/actions', () => ({
  saveBrandingAction: (...args: unknown[]) => actions.saveBrandingAction(...args),
  saveHomeLayoutAction: (...args: unknown[]) => actions.saveHomeLayoutAction(...args),
  setReferralRateAction: (...args: unknown[]) => actions.setReferralRateAction(...args),
}));

const gate = {
  ok: true as const,
  session: {
    operator: { permissions: [] as string[] },
    tenant: { primaryColor: '#111111', secondaryColor: '#EEEEEE' },
  },
};
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { getBranding: vi.fn(), getHomeLayout: vi.fn(), getCommissionSettings: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { Personalization } = await import('./index');
const { validateBrandingForm } = await import('./components/branding-form');
const { personalizationTabsFor, resolvePersonalizationTab } = await import('./tabs');
const { default: PersonalizationPage } = await import('@/app/admin/(panel)/configuracoes/personalizacao/page');

const BRANDING: AdminBranding = {
  name: 'Trevo da Sorte',
  primaryColor: '#DF2120',
  secondaryColor: '#F4F1EA',
  inviteBarText: 'Indique um amigo e ganhe bônus',
  inviteBarEnabled: true,
  supportPhone: '11987654321',
  logoUrl: '/marca/logo?v=abc',
  hasCustomLogo: true,
};
const COLORS = { primaryColor: '#DF2120', secondaryColor: '#F4F1EA' };
const ALL_TABS = ['identidade-visual', 'cards-inicio', 'valores'] as const;

type Overrides = Partial<Parameters<typeof Personalization>[0]>;
const renderTabs = (overrides: Overrides = {}) =>
  render(
    <Personalization
      tabs={[...ALL_TABS]}
      active="identidade-visual"
      branding={{ data: BRANDING }}
      homeLayout={{ data: DEFAULT_HOME_LAYOUT }}
      commissions={{ data: { referralCommissionBps: 300 } }}
      canManageBranding
      canManageCommissions
      colors={COLORS}
      {...overrides}
    />,
  );

const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);
const brandingForm = () => screen.getByRole('form', { name: 'Identidade visual' });
const preview = () => screen.getByTestId('branding-preview');
const homePreviewBlocks = () =>
  [...screen.getByTestId('home-layout-preview').querySelectorAll('[data-block]')].map((el) =>
    el.getAttribute('data-block'),
  );
const confirmDialog = () => screen.getByRole('alertdialog');

beforeEach(() => {
  vi.clearAllMocks();
  gate.session.operator.permissions = [];
  window.history.replaceState(null, '', '/configuracoes/personalizacao');
  URL.createObjectURL = vi.fn(() => 'blob:logo');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe('Personalização: abas', () => {
  it('abas por permissão e aba aberta: a da URL se permitida, senão a primeira', () => {
    expect(personalizationTabsFor(ROLE_PERMISSIONS.MANAGER)).toEqual([...ALL_TABS]);
    expect(personalizationTabsFor(ROLE_PERMISSIONS.FINANCE)).toEqual(['valores']);
    expect(personalizationTabsFor(['branding.read'])).toEqual(['identidade-visual', 'cards-inicio']);
    expect(personalizationTabsFor(ROLE_PERMISSIONS.SUPPORT)).toEqual([]);
    expect(resolvePersonalizationTab(undefined, [...ALL_TABS])).toBe('identidade-visual');
    expect(resolvePersonalizationTab('valores', [...ALL_TABS])).toBe('valores');
    expect(resolvePersonalizationTab(['cards-inicio', 'valores'], [...ALL_TABS])).toBe('cards-inicio');
    expect(resolvePersonalizationTab('cards-inicio', ['valores'])).toBe('valores');
    expect(resolvePersonalizationTab('xyz', ['valores'])).toBe('valores');
    expect(resolvePersonalizationTab('valores', [])).toBeNull();
  });

  it('troca de aba e atualiza o link (?aba=) sem recarregar', async () => {
    renderTabs();
    expect(tabNames()).toEqual(['Identidade visual', 'Cards do início', 'Valores']);
    expect(screen.getByRole('tab', { name: 'Identidade visual' })).toHaveAttribute('aria-selected', 'true');
    expect(brandingForm()).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Valores' }));
    expect(screen.getByRole('group', { name: 'Indique e ganhe' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Identidade visual' })).toBeNull();
    expect(window.location.pathname + window.location.search).toBe('/configuracoes/personalizacao?aba=valores');

    await userEvent.click(screen.getByRole('tab', { name: 'Cards do início' }));
    expect(screen.getByRole('list', { name: 'Blocos do início' })).toBeInTheDocument();
    expect(window.location.search).toBe('?aba=cards-inicio');
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('só as abas permitidas aparecem; erro de carga fica na aba', () => {
    renderTabs({ tabs: ['valores'], active: 'valores', branding: null, homeLayout: null });
    expect(tabNames()).toEqual(['Valores']);

    renderTabs({ active: 'cards-inicio', homeLayout: { error: 'Serviço indisponível.' } });
    expect(screen.getByText('Não foi possível carregar os cards do início')).toBeInTheDocument();
    expect(screen.getByText('Serviço indisponível.')).toBeInTheDocument();
  });
});

describe('Personalização: Identidade visual', () => {
  it('mostra os dados salvos e a pré-visualização acompanha o formulário', async () => {
    renderTabs();
    const form = brandingForm();
    expect(within(form).getByLabelText('Nome da banca')).toHaveValue('Trevo da Sorte');
    expect(within(form).getByLabelText('WhatsApp do suporte')).toHaveValue('(11) 98765-4321');
    expect(within(form).getByText('Logo enviada pelo painel')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Salvar identidade visual' })).toBeDisabled();

    await userEvent.clear(within(form).getByLabelText('Nome da banca'));
    await userEvent.type(within(form).getByLabelText('Nome da banca'), 'Sorte Grande');
    await userEvent.clear(within(form).getByLabelText('Texto da barra de convite'));
    await userEvent.type(within(form).getByLabelText('Texto da barra de convite'), 'Convide e ganhe');
    await userEvent.clear(within(form).getByLabelText('Cor principal'));
    await userEvent.type(within(form).getByLabelText('Cor principal'), '0a7c3e');

    expect(within(form).getByLabelText('Cor principal')).toHaveValue('#0A7C3E');
    expect(preview()).toHaveTextContent('Sorte Grande');
    expect(preview()).toHaveTextContent('Convide e ganhe');
    expect(preview().style.getPropertyValue('--brand-primary')).toBe('#0A7C3E');

    // Desligar a barra tira o texto da pré-visualização.
    await userEvent.click(within(form).getByRole('switch', { name: 'Barra de convite' }));
    expect(within(form).getByText(/Desligada: não aparece/)).toBeInTheDocument();
    expect(preview()).not.toHaveTextContent('Convide e ganhe');
  });

  it('salva depois de confirmar: FormData com os campos e a logo nova; avisa e recarrega', async () => {
    const upload = vi.fn().mockResolvedValue(Response.json({ ok: true, data: { ...BRANDING, name: 'Sorte Grande' } }));
    vi.stubGlobal('fetch', upload);
    renderTabs();
    const form = brandingForm();
    await userEvent.clear(within(form).getByLabelText('Nome da banca'));
    await userEvent.type(within(form).getByLabelText('Nome da banca'), ' Sorte Grande ');
    fireEvent.change(within(form).getByLabelText('Escolher a cor secundária'), { target: { value: '#00ff00' } });
    fireEvent.change(within(form).getByLabelText('Escolher a cor dos botões'), { target: { value: '#b45309' } });
    expect(preview().style.getPropertyValue('--brand-button')).toBe('#B45309');
    await userEvent.click(within(form).getByRole('switch', { name: 'Barra de convite' }));
    await userEvent.clear(within(form).getByLabelText('WhatsApp do suporte'));
    const png = new File([new Uint8Array([0x89, 0x50])], 'logo.png', { type: 'image/png' });
    await userEvent.upload(within(form).getByLabelText('Logo'), png);
    expect(within(form).getByText('logo.png')).toBeInTheDocument();
    expect(preview().querySelector('img')).toHaveAttribute('src', 'blob:logo');

    await userEvent.click(within(form).getByRole('button', { name: 'Salvar identidade visual' }));
    expect(upload).not.toHaveBeenCalled();
    expect(confirmDialog()).toHaveTextContent('Salvar a identidade visual?');
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Salvar' }));

    expect(upload).toHaveBeenCalledExactlyOnceWith('/configuracoes/personalizacao/logo', {
      method: 'POST', body: expect.any(FormData),
    });
    const sent = upload.mock.calls[0]![1].body as FormData;
    expect(Object.fromEntries([...sent.entries()].filter(([key]) => key !== 'logo'))).toEqual({
      name: 'Sorte Grande',
      primaryColor: '#DF2120',
      secondaryColor: '#00FF00',
      buttonColor: '#B45309',
      inviteBarText: 'Indique um amigo e ganhe bônus',
      inviteBarEnabled: '0',
      supportPhone: '',
    });
    expect((sent.get('logo') as File).name).toBe('logo.png');
    expect(toast.success).toHaveBeenCalledWith('Identidade visual salva. Os jogadores já veem a nova versão.');
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('mantém a logo selecionada se o envio falhar antes de confirmar o salvamento', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Cloudflare</html>', { status: 403 })));
    renderTabs();
    const form = brandingForm();
    await userEvent.upload(within(form).getByLabelText('Logo'), new File(['png'], 'logo.png', { type: 'image/png' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar identidade visual' }));
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText(/Não foi possível confirmar o salvamento/)).toBeInTheDocument();
    expect(within(form).getByText('logo.png')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Salvar identidade visual' })).toBeEnabled();
  });

  it('remove a logo enviada (volta à padrão) e descarta alterações', async () => {
    actions.saveBrandingAction.mockResolvedValue({ ok: true, data: { ...BRANDING, hasCustomLogo: false } });
    renderTabs();
    const form = brandingForm();
    await userEvent.click(within(form).getByRole('button', { name: 'Remover a logo enviada' }));
    expect(within(form).getByText(/volta à padrão ao salvar/)).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Descartar alterações' }));
    expect(within(form).getByText('Logo enviada pelo painel')).toBeInTheDocument();

    await userEvent.click(within(form).getByRole('button', { name: 'Remover a logo enviada' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar identidade visual' }));
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Salvar' }));
    const sent = actions.saveBrandingAction.mock.calls[0]![0] as FormData;
    expect(sent.get('removeLogo')).toBe('1');
    expect(sent.has('logo')).toBe(false);
  });

  it('valida antes de enviar: nome, cores, texto da barra, telefone e formato da logo', async () => {
    expect(
      validateBrandingForm({
        name: ' A ',
        primaryColor: '#12',
        secondaryColor: '#GGGGGG',
        inviteBarText: '   ',
        inviteBarEnabled: true,
        supportPhone: '(11) 1234',
      }),
    ).toEqual({
      name: 'No mínimo 2 caracteres.',
      primaryColor: 'Cor principal: use o formato #RRGGBB.',
      secondaryColor: 'Cor secundária: use o formato #RRGGBB.',
      inviteBarText: 'Informe o texto da barra.',
      supportPhone: 'Informe DDD + número (10 ou 11 dígitos).',
    });

    renderTabs();
    const form = brandingForm();
    await userEvent.clear(within(form).getByLabelText('Nome da banca'));
    await userEvent.type(within(form).getByLabelText('Nome da banca'), 'A');
    await userEvent.clear(within(form).getByLabelText('Texto da barra de convite'));
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar identidade visual' }));
    expect(within(form).getByText('No mínimo 2 caracteres.')).toBeInTheDocument();
    expect(within(form).getByText('Informe o texto da barra.')).toBeInTheDocument();
    expect(within(form).getByLabelText('Nome da banca')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alertdialog')).toBeNull();

    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    await userEvent.setup({ applyAccept: false }).upload(within(form).getByLabelText('Logo'), svg);
    expect(within(form).getByText('Use uma imagem PNG, JPG ou WebP.')).toBeInTheDocument();
    const big = new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'grande.png', { type: 'image/png' });
    await userEvent.upload(within(form).getByLabelText('Logo'), big);
    expect(within(form).getByText('Logo acima de 3 MB.')).toBeInTheDocument();
    expect(actions.saveBrandingAction).not.toHaveBeenCalled();
  });

  it('erro da API: mensagem e erro de campo; sessão encerrada volta ao login', async () => {
    actions.saveBrandingAction.mockResolvedValue({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { name: 'Nome já usado por outra banca.' },
    });
    renderTabs();
    const form = brandingForm();
    await userEvent.type(within(form).getByLabelText('Nome da banca'), 'x');
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar identidade visual' }));
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Nome já usado por outra banca.')).toBeInTheDocument();
    expect(within(form).getByText('Corrija os campos destacados.')).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();

    actions.saveBrandingAction.mockResolvedValue({ ok: false, code: 'SESSION_INVALID', message: 'Sessão encerrada.' });
    await userEvent.click(await within(form).findByRole('button', { name: 'Salvar identidade visual' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });

  it('sem branding.manage: somente consulta', () => {
    renderTabs({ canManageBranding: false });
    const form = brandingForm();
    expect(within(form).getByText(/Somente consulta/)).toBeInTheDocument();
    expect(within(form).getByLabelText('Nome da banca')).toBeDisabled();
    expect(within(form).getByLabelText('Cor principal')).toBeDisabled();
    expect(within(form).getByRole('switch', { name: 'Barra de convite' })).toBeDisabled();
    expect(within(form).getByLabelText('Logo')).toBeDisabled();
    expect(within(form).queryByRole('button')).toBeNull();
  });
});

describe('Personalização: Cards do início', () => {
  const blockNames = () =>
    within(screen.getByRole('list', { name: 'Blocos do início' }))
      .getAllByRole('listitem')
      .filter((item) => item.parentElement?.getAttribute('aria-label') === 'Blocos do início')
      .map((item) => item.querySelector('span.flex-1')?.textContent);

  it('lista os blocos na ordem, com os cards; reordena, esconde e salva; a pré-visualização acompanha', async () => {
    const saved: HomeLayout = { blocks: [...DEFAULT_HOME_LAYOUT.blocks] };
    actions.saveHomeLayoutAction.mockImplementation(async (layout: HomeLayout) => ({ ok: true, data: layout }));
    renderTabs({ active: 'cards-inicio', homeLayout: { data: saved } });
    expect(blockNames()).toEqual([
      'Próximo sorteio',
      'Loterias e Fazendinha',
      'Atalhos',
      'Cassino',
      'Raspadinha e Bingo',
      'Atendimento',
    ]);
    expect(
      within(screen.getByRole('list', { name: 'Cards de Atalhos' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Horóscopo', 'Calcular', 'Sonhos', 'Atrasados']);
    expect(homePreviewBlocks()).toEqual(['draw', 'primary', 'utility', 'casino', 'games', 'support']);
    expect(screen.getByRole('button', { name: 'Salvar cards do início' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Subir Próximo sorteio' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Subir Cassino' }));
    await userEvent.click(screen.getByRole('button', { name: 'Descer Loterias' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Mostrar Atendimento' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Mostrar Bingo' }));
    expect(blockNames().slice(0, 4)).toEqual(['Próximo sorteio', 'Loterias e Fazendinha', 'Cassino', 'Atalhos']);
    expect(homePreviewBlocks()).toEqual(['draw', 'primary', 'casino', 'utility', 'games']);
    expect(screen.getByTestId('home-layout-preview')).toHaveTextContent('FAZENDINHA');
    expect(screen.getByTestId('home-layout-preview')).not.toHaveTextContent('BINGO');

    await userEvent.click(screen.getByRole('button', { name: 'Salvar cards do início' }));
    const sent = actions.saveHomeLayoutAction.mock.calls[0]![0] as HomeLayout;
    expect(sent.blocks.map((block) => [block.id, block.visible])).toEqual([
      ['draw', true],
      ['primary', true],
      ['casino', true],
      ['utility', true],
      ['games', true],
      ['support', false],
    ]);
    expect(sent.blocks[1]!.cards).toEqual([
      { id: 'fazendinha', visible: true },
      { id: 'loterias', visible: true },
    ]);
    expect(sent.blocks[4]!.cards).toEqual([
      { id: 'raspadinha', visible: true },
      { id: 'bingo', visible: false },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Cards do início salvos. Os jogadores já veem a nova ordem.');
    expect(router.refresh).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Salvar cards do início' })).toBeDisabled();
  });

  it('arrasta um bloco para outra posição; um card não pode ir para outro bloco', () => {
    renderTabs({ active: 'cards-inicio' });
    const rows = screen
      .getAllByRole('listitem')
      .filter((item) => item.parentElement?.getAttribute('aria-label') === 'Blocos do início');
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (k: string, v: string) => data.set(k, v),
      getData: (k: string) => data.get(k) ?? '',
      effectAllowed: '',
    };
    fireEvent.dragStart(rows[5]!, { dataTransfer });
    fireEvent.dragOver(rows[0]!, { dataTransfer });
    fireEvent.drop(rows[0]!, { dataTransfer });
    expect(blockNames()[0]).toBe('Atendimento');

    const loterias = within(screen.getByRole('list', { name: 'Cards de Loterias e Fazendinha' })).getAllByRole(
      'listitem',
    )[0]!;
    const horoscopo = within(screen.getByRole('list', { name: 'Cards de Atalhos' })).getAllByRole('listitem')[0]!;
    fireEvent.dragStart(loterias, { dataTransfer });
    fireEvent.drop(horoscopo, { dataTransfer });
    expect(
      within(screen.getByRole('list', { name: 'Cards de Atalhos' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Horóscopo', 'Calcular', 'Sonhos', 'Atrasados']);
  });

  it('descarta e restaura a ordem padrão; erro da API aparece', async () => {
    const custom: HomeLayout = { blocks: [...DEFAULT_HOME_LAYOUT.blocks].reverse() };
    actions.saveHomeLayoutAction.mockResolvedValue({ ok: false, code: 'VALIDATION_ERROR', message: 'Corrija.' });
    renderTabs({ active: 'cards-inicio', homeLayout: { data: custom } });
    expect(blockNames()[0]).toBe('Atendimento');
    await userEvent.click(screen.getByRole('button', { name: 'Restaurar ordem padrão' }));
    expect(blockNames()[0]).toBe('Próximo sorteio');
    await userEvent.click(screen.getByRole('button', { name: 'Descartar alterações' }));
    expect(blockNames()[0]).toBe('Atendimento');

    await userEvent.click(screen.getByRole('button', { name: 'Restaurar ordem padrão' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar cards do início' }));
    expect(actions.saveHomeLayoutAction).toHaveBeenCalledWith(DEFAULT_HOME_LAYOUT);
    expect(screen.getByText('Corrija.')).toBeInTheDocument();
  });

  it('sem branding.manage: somente consulta', () => {
    renderTabs({ active: 'cards-inicio', canManageBranding: false });
    expect(screen.getByText(/Somente consulta: seu perfil não altera os cards/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Subir|Descer|Salvar|Restaurar/ })).toBeNull();
    for (const toggle of screen.getAllByRole('switch')) expect(toggle).toBeDisabled();
  });
});

describe('Personalização: Valores', () => {
  const rate = () => screen.getByLabelText('Percentual (%)');

  it('mostra o percentual e explica a regra (indicação + promotor, paga na apuração, só dinheiro)', async () => {
    renderTabs({ active: 'valores' });
    expect(rate()).toHaveValue('3');
    const rules = screen.getByRole('group', { name: 'Como funciona' });
    expect(rules).toHaveTextContent('quem indicou ganha 3%');
    expect(rules).toHaveTextContent('3% + 7% = 10%');
    expect(rules).toHaveTextContent('paga na apuração');
    expect(rules).toHaveTextContent('só a parte da aposta paga com dinheiro');
    await userEvent.clear(rate());
    await userEvent.type(rate(), '2,5');
    expect(rules).toHaveTextContent('2,5% + 7% = 9,5%');
  });

  it('valida, confirma e salva em centésimos de %', async () => {
    actions.setReferralRateAction.mockResolvedValue({ ok: true, data: { referralCommissionBps: 250 } });
    renderTabs({ active: 'valores' });
    expect(screen.getByRole('button', { name: 'Salvar percentual' })).toBeDisabled();
    await userEvent.clear(rate());
    await userEvent.type(rate(), '101');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar percentual' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Entre 0% e 100%, com até 2 casas decimais (0% desliga).');
    expect(rate()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alertdialog')).toBeNull();

    await userEvent.clear(rate());
    await userEvent.type(rate(), '2,5');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar percentual' }));
    expect(confirmDialog()).toHaveTextContent('De 3% para 2,5%');
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Alterar' }));
    expect(actions.setReferralRateAction).toHaveBeenCalledExactlyOnceWith(250);
    expect(toast.success).toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalled();
    expect(rate()).toHaveValue('2,5');
  });

  it('erro da API aparece; sem commissions.manage: só o percentual', async () => {
    actions.setReferralRateAction.mockResolvedValue({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { referralCommissionBps: 'O percentual máximo é 100%.' },
    });
    const { unmount } = renderTabs({ active: 'valores' });
    await userEvent.clear(rate());
    await userEvent.type(rate(), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar percentual' }));
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Alterar' }));
    expect(screen.getByText('O percentual máximo é 100%.')).toBeInTheDocument();
    expect(screen.getByText('Corrija os campos destacados.')).toBeInTheDocument();
    unmount();

    renderTabs({ active: 'valores', canManageCommissions: false });
    expect(screen.getByText(/Percentual atual/)).toHaveTextContent('Percentual atual: 3%');
    expect(screen.queryByLabelText('Percentual (%)')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Salvar percentual' })).toBeNull();
  });
});

describe('Personalização: página (servidor)', () => {
  const ok = <T,>(data: T) => ({ ok: true, status: 200, data });
  const params = (raw: Record<string, string> = {}) => ({ searchParams: Promise.resolve(raw) });

  beforeEach(() => {
    api.getBranding.mockResolvedValue(ok(BRANDING));
    api.getHomeLayout.mockResolvedValue(ok(DEFAULT_HOME_LAYOUT));
    api.getCommissionSettings.mockResolvedValue(ok({ referralCommissionBps: 300 }));
  });

  it('sem branding.read nem commissions.read: 403, sem consultar a API', async () => {
    gate.session.operator.permissions = ['users.read'];
    render(await PersonalizationPage(params()));
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(api.getBranding).not.toHaveBeenCalled();
    expect(api.getCommissionSettings).not.toHaveBeenCalled();
  });

  it('Gerente: as 3 abas, abre a da URL; edita tudo', async () => {
    gate.session.operator.permissions = [...ROLE_PERMISSIONS.MANAGER];
    render(await PersonalizationPage(params({ aba: 'valores' })));
    expect(tabNames()).toEqual(['Identidade visual', 'Cards do início', 'Valores']);
    expect(screen.getByRole('tab', { name: 'Valores' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Salvar percentual' })).toBeInTheDocument();
    expect(api.getBranding).toHaveBeenCalledExactlyOnceWith(gate.session);
    expect(api.getHomeLayout).toHaveBeenCalledExactlyOnceWith(gate.session);
    expect(api.getCommissionSettings).toHaveBeenCalledExactlyOnceWith(gate.session);
  });

  it('Financeiro (commissions.read): só Valores, somente consulta, mesmo pedindo outra aba', async () => {
    gate.session.operator.permissions = [...ROLE_PERMISSIONS.FINANCE];
    render(await PersonalizationPage(params({ aba: 'identidade-visual' })));
    expect(tabNames()).toEqual(['Valores']);
    expect(screen.getByText(/Percentual atual/)).toHaveTextContent('3%');
    expect(api.getBranding).not.toHaveBeenCalled();
    expect(api.getHomeLayout).not.toHaveBeenCalled();
  });

  it('só branding.read: Identidade visual (padrão) e Cards do início, somente consulta', async () => {
    gate.session.operator.permissions = ['branding.read'];
    render(await PersonalizationPage(params()));
    expect(tabNames()).toEqual(['Identidade visual', 'Cards do início']);
    expect(screen.getByRole('tab', { name: 'Identidade visual' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Nome da banca')).toBeDisabled();
    expect(api.getCommissionSettings).not.toHaveBeenCalled();
  });

  it('falha ao carregar uma aba: mostra o erro nela; sessão inválida chama unauthorized', async () => {
    gate.session.operator.permissions = [...ROLE_PERMISSIONS.MANAGER];
    api.getBranding.mockResolvedValue({
      ok: false,
      status: 500,
      error: { statusCode: 500, code: 'INTERNAL', message: 'x' },
    });
    render(await PersonalizationPage(params()));
    expect(screen.getByText('Não foi possível carregar a identidade visual')).toBeInTheDocument();

    api.getCommissionSettings.mockResolvedValue({
      ok: false,
      status: 401,
      error: { statusCode: 401, code: 'SESSION_INVALID', message: 'x' },
    });
    await expect(PersonalizationPage(params())).rejects.toThrow('unauthorized');
  });
});
