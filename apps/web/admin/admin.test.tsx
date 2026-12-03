import { type Permission, ROLE_PERMISSIONS } from '@sysjb/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() };
let pathname = '/';
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => pathname }));

const actions = { adminLoginAction: vi.fn(), adminLogoutAction: vi.fn() };
vi.mock('@/app/admin/actions', () => ({
  adminLoginAction: (...args: unknown[]) => actions.adminLoginAction(...args),
  adminLogoutAction: (...args: unknown[]) => actions.adminLogoutAction(...args),
}));

const { AppHeader } = await import('./components/layout/app-header');
const { AuthenticatedLayout } = await import('./components/layout/authenticated-layout');
const { findNavLink, isNavActive, navGroupsFor } = await import('./components/layout/data/sidebar-data');
const { SessionProvider } = await import('./context/session-provider');
const { ThemeProvider } = await import('./context/theme-provider');
const { UserAuthForm } = await import('./features/auth/sign-in/components/user-auth-form');
const { NotFoundError } = await import('./features/errors/not-found-error');
const { UnauthorizedError } = await import('./features/errors/unauthorized-error');
const { THEME_SCRIPT } = await import('./lib/theme');

function renderPanel(permissions: readonly Permission[] = ROLE_PERMISSIONS.MANAGER, defaultOpen = true) {
  return render(
    <ThemeProvider initialTheme="light">
      <SessionProvider
        user={{
          name: 'Maria Souza',
          email: 'maria@banca.test',
          role: 'Gerente',
          permissions,
          tenant: { name: 'Banca Teste', logoUrl: null },
        }}
      >
        <AuthenticatedLayout defaultOpen={defaultOpen}>
          <AppHeader />
        </AuthenticatedLayout>
      </SessionProvider>
    </ThemeProvider>,
  );
}

const nav = () => screen.getByRole('navigation', { name: 'Menu do painel' });
const groupTitles = (permissions: readonly Permission[]) => navGroupsFor(permissions).map((group) => group.title);

beforeEach(() => {
  vi.clearAllMocks();
  pathname = '/';
  for (const name of ['admin_theme', 'sidebar_state', 'layout_collapsible', 'layout_variant']) {
    document.cookie = `${name}=; max-age=0; path=/`;
  }
  document.documentElement.classList.remove('dark');
});

describe('menu do painel (dados)', () => {
  it('agrupa configurações por assunto e mantém as permissões', () => {
    expect(groupTitles(ROLE_PERMISSIONS.MANAGER)).toEqual([
      undefined,
      'Geral',
      'Operação',
      'Pules',
      'Carteira',
      'Jogos e cotações',
      'Pagamentos e bônus',
      'Comunicação e marca',
    ]);
    expect(groupTitles(ROLE_PERMISSIONS.SUPPORT)).toEqual([undefined, 'Operação', 'Pules', 'Carteira']);
    expect(groupTitles(['users.read'])).toEqual([undefined, 'Operação', 'Carteira']);
    expect(groupTitles(['quotes.read'])).toEqual(['Jogos e cotações']);
    expect(groupTitles(['commissions.read'])).toEqual(['Pagamentos e bônus', 'Comunicação e marca']);
    expect(groupTitles(['draws.read'])).toEqual(['Jogos e cotações']);
    expect(
      navGroupsFor(ROLE_PERMISSIONS.MANAGER)
        .slice(-3)
        .map((group) => group.items.map((item) => item.title)),
    ).toEqual([
      ['Cotações', 'Loterias', 'Concursos Caixa'],
      ['Bônus', 'Gateway de Pagamento'],
      ['Mural', 'Personalização'],
    ]);
    expect(
      navGroupsFor(['murals.read'])
        .at(-1)!
        .items.map((item) => item.title),
    ).toEqual(['Mural']);
    expect(
      navGroupsFor(['quotes.read'])
        .at(-1)!
        .items.map((item) => item.title),
    ).toEqual(['Cotações']);
    expect(
      navGroupsFor(['commissions.read'])
        .at(-1)!
        .items.map((item) => item.title),
    ).toEqual(['Personalização']);
    expect(groupTitles(['branding.read'])).toEqual(['Comunicação e marca']);
    expect(
      navGroupsFor(['branding.read'])
        .at(-1)!
        .items.map((item) => item.title),
    ).toEqual(['Personalização']);
    expect(
      navGroupsFor(['draws.read'])
        .at(-1)!
        .items.map((item) => item.title),
    ).toEqual(['Loterias', 'Concursos Caixa']);
    expect(
      navGroupsFor(['payments.read'])
        .at(-1)!
        .items.map((item) => item.title),
    ).toEqual(['Gateway de Pagamento']);
    expect(groupTitles(['operation.read'])).toEqual(['Geral', 'Operação']);
    expect(navGroupsFor(ROLE_PERMISSIONS.MANAGER)[0]!.items.map((item) => item.title)).toEqual(['Início']);
    expect(navGroupsFor(ROLE_PERMISSIONS.MANAGER)[1]!.items.map((item) => item.title)).toEqual(['Movimento Geral']);
    expect(navGroupsFor(ROLE_PERMISSIONS.SUPPORT)[0]!.items.map((item) => item.title)).toEqual(['Início']);
    expect(navGroupsFor([])).toEqual([]);
    expect(findNavLink('/')?.title).toBe('Início');
    expect(findNavLink('/premios')?.title).toBe('Pules Premiadas');
    expect(findNavLink('/relatorios/movimento-geral')).toMatchObject({
      title: 'Movimento Geral',
      permission: 'operation.read',
    });
    expect(findNavLink('/bilhetes')?.title).toBe('Pules Registradas');
    expect(findNavLink('/unidades')?.title).toBe('Unidades');
    expect(findNavLink('/cotacoes')).toMatchObject({ title: 'Cotações', permission: 'quotes.read' });
    expect(findNavLink('/configuracoes/bonus')).toMatchObject({ title: 'Bônus', permission: 'commissions.read' });
    expect(findNavLink('/configuracoes/loterias')).toMatchObject({ title: 'Loterias', permission: 'draws.read' });
    expect(findNavLink('/configuracoes/concursos-caixa')).toMatchObject({
      title: 'Concursos Caixa',
      permission: 'draws.read',
    });
    expect(findNavLink('/configuracoes/gateway-pagamento')).toMatchObject({
      title: 'Gateway de Pagamento',
      permission: 'payments.read',
    });
    expect(findNavLink('/configuracoes/mural')).toMatchObject({ title: 'Mural', permission: 'murals.read' });
    expect(findNavLink('/mural')).toBeUndefined();
    expect(findNavLink('/configuracoes/personalizacao')).toMatchObject({
      title: 'Personalização',
      permission: ['branding.read', 'commissions.read'],
    });
    expect(findNavLink('/personalizacao')).toBeUndefined();
    expect(findNavLink('/personalizacao/valores')).toBeUndefined();
    expect(findNavLink('/configuracoes/pagamentos')).toBeUndefined();
    expect(findNavLink('/sorteios')).toBeUndefined();
    expect(findNavLink('/depositos')).toMatchObject({ title: 'Recargas', permission: 'users.read' });
    expect(findNavLink('/saques')).toMatchObject({ title: 'Saques', permission: 'users.read' });
    expect(
      navGroupsFor(['users.read'])
        .at(-1)!
        .items.map((item) => item.title),
    ).toEqual(['Recargas', 'Saques']);
    expect(findNavLink('/usuarios')).toBeUndefined();
  });

  it('página ativa inclui subpáginas; Início só na raiz', () => {
    expect(isNavActive('/usuarios/abc', '/usuarios')).toBe(true);
    expect(isNavActive('/usuarios-x', '/usuarios')).toBe(false);
    expect(isNavActive('/usuarios', '/')).toBe(false);
    expect(isNavActive('/', '/')).toBe(true);
  });
});

describe('layout do painel', () => {
  it('menu lateral: banca no topo, Início marcado e operador no rodapé', () => {
    renderPanel();
    const title = screen.getByRole('link', { name: /Banca Teste/ });
    expect(title).toHaveAttribute('href', '/');
    expect(title).not.toHaveTextContent('Painel Administrativo');
    expect(
      within(nav())
        .getAllByRole('group')
        .map((g) => g.getAttribute('aria-label')),
    ).toEqual([
      'Geral',
      'Operação',
      'Pules',
      'Carteira',
      'Jogos e cotações',
      'Pagamentos e bônus',
      'Comunicação e marca',
    ]);
    expect(within(nav()).getByRole('link', { name: 'Recargas' })).toHaveAttribute('href', '/depositos');
    expect(within(nav()).getByRole('link', { name: 'Saques' })).toHaveAttribute('href', '/saques');
    expect(within(nav()).getByRole('link', { name: 'Pules Registradas' })).toHaveAttribute('href', '/bilhetes');
    expect(within(nav()).getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav()).getByRole('link', { name: 'Pules Premiadas' })).toHaveAttribute('href', '/premios');
    expect(within(nav()).getByRole('link', { name: 'Movimento Geral' })).toHaveAttribute(
      'href',
      '/relatorios/movimento-geral',
    );
    expect(screen.getAllByText('Maria Souza').length).toBeGreaterThan(0);
  });

  it('o botão do cabeçalho recolhe o menu e guarda a escolha; o servidor pode começar recolhido', async () => {
    const { container, unmount } = renderPanel();
    const sidebar = () => container.querySelector('[data-slot="sidebar"]')!;
    expect(sidebar()).toHaveAttribute('data-state', 'expanded');
    await userEvent.click(
      within(screen.getByRole('banner')).getByRole('button', { name: 'Mostrar ou recolher o menu' }),
    );
    expect(sidebar()).toHaveAttribute('data-state', 'collapsed');
    expect(document.cookie).toContain('sidebar_state=false');
    unmount();

    const collapsed = renderPanel(ROLE_PERMISSIONS.MANAGER, false);
    expect(collapsed.container.querySelector('[data-slot="sidebar"]')).toHaveAttribute('data-state', 'collapsed');
  });

  it('busca (botão ou Ctrl+K): acha a página sem acento e navega', async () => {
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Pesquisar' }));
    const dialog = screen.getByRole('dialog', { name: 'Busca' });
    await userEvent.type(within(dialog).getByRole('combobox'), 'inicio');
    const options = within(dialog).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Início']);
    await userEvent.click(options[0]!);
    expect(router.push).toHaveBeenCalledWith('/');

    await userEvent.keyboard('{Control>}k{/Control}');
    const again = screen.getByRole('dialog', { name: 'Busca' });
    await userEvent.type(within(again).getByRole('combobox'), 'xyz');
    expect(within(again).getByText('Nada encontrado.')).toBeInTheDocument();
  });

  it('tema: Escuro põe .dark no <html> e guarda no cookie; Claro tira', async () => {
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Tema' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Escuro/ }));
    expect(document.documentElement).toHaveClass('dark');
    expect(document.cookie).toContain('admin_theme=dark');

    await userEvent.click(screen.getByRole('button', { name: 'Tema' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Claro/ }));
    expect(document.documentElement).not.toHaveClass('dark');
  });

  it('Sair (menu da conta) pede confirmação, encerra a sessão e volta ao login', async () => {
    actions.adminLogoutAction.mockResolvedValue(undefined);
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Conta' }));
    expect(screen.getByRole('menu')).toHaveTextContent('maria@banca.test');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sair' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Sair' });
    expect(actions.adminLogoutAction).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Sair' }));
    expect(actions.adminLogoutAction).toHaveBeenCalledOnce();
    expect(router.replace).toHaveBeenCalledWith('/login');
  });

  it('se a saída falhar, continua na tela', async () => {
    actions.adminLogoutAction.mockRejectedValue(new Error('rede'));
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Conta' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sair' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sair' }));
    expect(router.replace).not.toHaveBeenCalled();
    expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sair' })).toBeEnabled();
  });
});

describe('login do painel', () => {
  const fill = async (email: string, password: string, otp = '123456') => {
    if (email) await userEvent.type(screen.getByLabelText('E-mail'), email);
    if (password) await userEvent.type(screen.getByLabelText('Senha'), password);
    if (otp) await userEvent.type(screen.getByLabelText('Código do autenticador'), otp);
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  };

  it('campos vazios: avisa e não chama o servidor', async () => {
    render(<UserAuthForm />);
    await fill('', '');
    expect(await screen.findByText('Informe o e-mail.')).toBeInTheDocument();
    expect(screen.getByText('Informe a senha.')).toBeInTheDocument();
    expect(actions.adminLoginAction).not.toHaveBeenCalled();
  });

  it('credenciais certas: entra e vai ao Início', async () => {
    actions.adminLoginAction.mockResolvedValue({ ok: true, data: null });
    render(<UserAuthForm />);
    await fill('op@banca.test', 'segredo qualquer');
    expect(actions.adminLoginAction).toHaveBeenCalledWith({
      email: 'op@banca.test',
      password: 'segredo qualquer',
      otp: '123456',
    });
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('autenticador ausente: não envia as credenciais', async () => {
    render(<UserAuthForm />);
    await fill('op@banca.test', 'segredo qualquer', '');
    expect(await screen.findByText('Informe os 6 dígitos do autenticador.')).toBeInTheDocument();
    expect(actions.adminLoginAction).not.toHaveBeenCalled();
  });

  it('recusado: mostra a mensagem do servidor e fica na tela', async () => {
    actions.adminLoginAction.mockResolvedValue({
      ok: false,
      code: 'INVALID_CREDENTIALS',
      message: 'E-mail ou senha incorretos.',
    });
    render(<UserAuthForm />);
    await fill('op@banca.test', 'errada');
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.');
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  });

  it('falha inesperada não quebra a tela', async () => {
    actions.adminLoginAction.mockRejectedValue(new Error('rede'));
    render(<UserAuthForm />);
    await fill('op@banca.test', 'segredo');
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível entrar. Tente novamente.');
  });
});

describe('telas de erro e tema inicial', () => {
  it('404 leva ao Início; 401 leva ao login', () => {
    const { unmount } = render(<NotFoundError />);
    expect(screen.getByText('404')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para o início' })).toHaveAttribute('href', '/');
    unmount();
    render(<UnauthorizedError />);
    expect(screen.getByRole('link', { name: 'Entrar no painel' })).toHaveAttribute('href', '/login');
  });

  it('o script inline aplica o escuro do cookie antes da hidratação (e não aplica sem cookie)', () => {
    new Function(THEME_SCRIPT)();
    expect(document.documentElement).not.toHaveClass('dark');
    document.cookie = 'admin_theme=dark; path=/';
    new Function(THEME_SCRIPT)();
    expect(document.documentElement).toHaveClass('dark');
  });
});
