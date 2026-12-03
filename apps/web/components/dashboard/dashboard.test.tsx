import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DrawSchedule } from '@sysjb/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, router, user } from '@/test/render';

const auth = { register: vi.fn(), login: vi.fn(), logout: vi.fn() };
const meAction = vi.fn();
const openInvite = vi.fn();
const install = { status: 'manual' as string, install: vi.fn() };

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/app/auth-actions', () => ({ meAction: (...args: unknown[]) => meAction(...args) }));
vi.mock('@/hooks/useInstall', () => ({ useInstall: () => install }));

const { default: Footer } = await import('./Footer');
const { default: SideMenu } = await import('./SideMenu');
const { default: InviteModal } = await import('./InviteModal');
const { default: SorteioBanner } = await import('./SorteioBanner');
const { default: UtilityTiles } = await import('./UtilityTiles');

beforeEach(() => {
  vi.clearAllMocks();
  install.status = 'manual';
});

describe('SideMenu', () => {
  it('fechado fica inert (fora do teclado e de leitores de tela)', () => {
    renderWithProviders(<SideMenu id="menu" open={false} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { hidden: true });
    expect(dialog.closest('[inert]')).not.toBeNull();
  });

  it('aberto: foco no primeiro item, Esc fecha, trava a rolagem da página', async () => {
    const onClose = vi.fn();
    renderWithProviders(<SideMenu id="menu" open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Menu' });
    expect(dialog.closest('[inert]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Início' })).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('cada item leva à sua página; Bingo (sem página) avisa "em breve"', async () => {
    renderWithProviders(<SideMenu id="menu" open onClose={vi.fn()} />);
    const destinations: Array<[string, string]> = [
      ['Início', '/'],
      ['Perfil', '/perfil'],
      ['Loterias', '/loterias'],
      ['Cassino', '/cassino'],
      ['Premiadas', '/premiadas'],
      ['Resultados', '/resultados'],
      ['Relatórios', '/relatorios'],
      ['Recarga PIX', '/recarga-pix'],
      ['Solicitar saque', '/saques'],
      ['Como jogar', '/como-jogar'],
      ['Configurações', '/configuracoes'],
    ];
    for (const [label, path] of destinations) {
      router.push.mockClear();
      await userEvent.click(screen.getByRole('button', { name: label }));
      expect(router.push, label).toHaveBeenCalledExactlyOnceWith(path);
    }
    for (const label of ['Bingo']) {
      router.push.mockClear();
      await userEvent.click(screen.getByRole('button', { name: label }));
      expect(router.push).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent(`${label}: disponível em breve.`);
    }
  });

  it('"Como jogar" fica logo abaixo de "Solicitar saque" e abre a página', async () => {
    const onClose = vi.fn();
    renderWithProviders(<SideMenu id="menu" open onClose={onClose} />);
    const items = within(screen.getByRole('navigation', { name: 'Menu principal' }))
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(items.indexOf('Como jogar')).toBe(items.indexOf('Solicitar saque') + 1);

    await userEvent.click(screen.getByRole('button', { name: 'Como jogar' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(router.push).toHaveBeenCalledWith('/como-jogar');
  });

  it('item sem página avisa "em breve"; Início navega; Sair encerra a sessão', async () => {
    const onClose = vi.fn();
    renderWithProviders(<SideMenu id="menu" open onClose={onClose} />);

    await userEvent.click(screen.getByRole('button', { name: 'Bingo' }));
    expect(screen.getByRole('status')).toHaveTextContent('Bingo: disponível em breve.');

    await userEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    expect(router.push).toHaveBeenCalledWith('/perfil');

    await userEvent.click(screen.getByRole('button', { name: 'Início' }));
    expect(router.push).toHaveBeenCalledWith('/');

    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(auth.logout).toHaveBeenCalledOnce();
    expect(router.replace).toHaveBeenCalledWith('/login');
  });
});

describe('Footer', () => {
  it('Loterias, Fazendinha, Resultados, Recarga e Saque são links para as páginas', () => {
    renderWithProviders(<Footer version="1.2.3" />);
    const nav = screen.getByRole('navigation', { name: 'Rodapé' });
    expect(within(nav).getByRole('link', { name: 'Fazendinha' })).toHaveAttribute('href', '/fazendinha');
    expect(within(nav).getByRole('link', { name: 'Loterias' })).toHaveAttribute('href', '/loterias');
    expect(within(nav).getByRole('link', { name: 'Resultados' })).toHaveAttribute('href', '/resultados');
    expect(within(nav).getByRole('link', { name: 'Recarga' })).toHaveAttribute('href', '/recarga-pix');
    expect(within(nav).getByRole('link', { name: 'Saque' })).toHaveAttribute('href', '/saques');
  });

  it('atalho Calcular abre o simulador; os outros avisam "em breve"', async () => {
    renderWithProviders(<UtilityTiles />);
    expect(screen.getByRole('link', { name: 'Calcular' })).toHaveAttribute('href', '/loterias/calcular?origem=inicio');
    await userEvent.click(screen.getByRole('button', { name: 'Sonhos' }));
    expect(screen.getByRole('status')).toHaveTextContent('Sonhos: disponível em breve.');
  });

  it('mostra a versão recebida (nunca um número fixo no código)', () => {
    const { unmount } = renderWithProviders(<Footer version="1.2.3" />);
    expect(screen.getByText(/· v1.2.3$/)).toBeInTheDocument();
    unmount();
    renderWithProviders(<Footer version="9.9.9" />);
    expect(screen.getByText(/· v9.9.9$/)).toBeInTheDocument();
  });

  it('os demais itens ainda avisam "em breve"', async () => {
    renderWithProviders(<Footer version="1.2.3" />);
    expect(screen.getByRole('link', { name: 'Cassino' })).toHaveAttribute('href', '/cassino');
    for (const label of ['Bingo', 'Raspadinha']) {
      await userEvent.click(screen.getByRole('button', { name: label }));
      expect(screen.getByRole('status')).toHaveTextContent(`${label}: disponível em breve.`);
    }
  });

  it('app instalado: esconde "Instalar app" e deixa só o Suporte', () => {
    install.status = 'installed';
    renderWithProviders(<Footer version="1.2.3" />);
    expect(screen.queryByRole('button', { name: 'Instalar app' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Suporte' })).toBeInTheDocument();
  });

  it('com instalação por um toque, "Instalar app" chama o pedido do navegador', async () => {
    install.status = 'promptable';
    install.install.mockResolvedValue('accepted');
    renderWithProviders(<Footer version="1.2.3" />);
    await userEvent.click(screen.getByRole('button', { name: 'Instalar app' }));
    expect(install.install).toHaveBeenCalled();
  });
});

describe('InviteModal', () => {
  it('mostra link da banca e QR real; cópia bem-sucedida', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderWithProviders(<InviteModal open onClose={vi.fn()} inviteCode="CDYGE" />);

    const link = screen.getByRole('textbox', { name: 'Link de convite' });
    expect(link).toHaveValue(`${window.location.origin}/cadastro?convite=CDYGE`);
    expect(screen.getByRole('img', { name: 'QR code do link de convite' }).querySelector('path')).toHaveAttribute('d');
    expect(screen.queryByText(/1%/)).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/cadastro?convite=CDYGE`);
    expect(screen.getByText('Link copiado!')).toBeInTheDocument();
  });

  it('falha ao copiar não quebra: seleciona o link e orienta a cópia manual', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('negado')) },
      configurable: true,
    });
    renderWithProviders(<InviteModal open onClose={vi.fn()} inviteCode="CDYGE" />);
    await userEvent.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(screen.getByText(/Copie o link selecionado/)).toBeInTheDocument();
  });

  it('cancelar o compartilhamento não é tratado como erro', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    Object.defineProperty(navigator, 'share', {
      value: vi.fn().mockRejectedValue(new DOMException('cancelado', 'AbortError')),
      configurable: true,
    });
    renderWithProviders(<InviteModal open onClose={vi.fn()} inviteCode="CDYGE" />);
    await userEvent.click(screen.getByRole('button', { name: /Compartilhar/ }));
    expect(writeText).not.toHaveBeenCalled();
  });

  it('Esc e o botão Fechar chamam onClose', async () => {
    const onClose = vi.fn();
    renderWithProviders(<InviteModal open onClose={onClose} inviteCode="CDYGE" />);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('fecha o QR de convite ao arrastar a barrinha para baixo', async () => {
    const onClose = vi.fn();
    renderWithProviders(<InviteModal open onClose={onClose} inviteCode="CDYGE" />);
    const panel = screen.getByRole('dialog', { name: 'Escaneie o QR de convite' });
    const handle = panel.querySelector('[data-sheet-handle]')!;
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 250 });
    expect(panel).toHaveStyle({ transform: 'translateY(150px)' });
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 250 });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});

describe('BalanceCard', () => {
  vi.doMock('./InviteProvider', () => ({ useInvite: () => ({ openInvite }) }));

  async function renderCard() {
    const { default: BalanceCard } = await import('./BalanceCard');
    return renderWithProviders(<BalanceCard initialWallet={user.wallet} />);
  }

  it('mostra saldo, bônus e games formatados; ocultar esconde os valores', async () => {
    await renderCard();
    const card = screen.getByRole('region', { name: 'Saldo' });
    expect(within(card).getByText('1.235,00')).toBeInTheDocument(); // 123456 + 44 centavos
    expect(within(card).getByText('BÔNUS + R$ 5,00')).toBeInTheDocument();
    expect(within(card).getByText('R$ 10,00')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ocultar saldo' }));
    expect(within(card).queryByText('1.235,00')).toBeNull();
    expect(within(card).getAllByText(/••••/).length).toBeGreaterThan(0);
  });

  it('falha ao atualizar mostra "—" (nunca 0,00) e oferece nova tentativa', async () => {
    meAction.mockResolvedValue({ ok: false, status: 503, code: 'INTERNAL_ERROR', message: 'x' });
    await renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Atualizar saldo' }));
    expect(screen.getByText(/Não foi possível carregar seu saldo/)).toBeInTheDocument();
    expect(screen.queryByText('0,00')).toBeNull();
  });

  it('sessão expirada leva ao login', async () => {
    meAction.mockResolvedValue({ ok: false, status: 401, code: 'SESSION_INVALID', message: 'x' });
    await renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Atualizar saldo' }));
    expect(router.replace).toHaveBeenCalledWith('/login');
  });

  it('o botão de convite abre o convite', async () => {
    await renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Ganhe convidando seus amigos' }));
    expect(openInvite).toHaveBeenCalledOnce();
  });
});

describe('SorteioBanner', () => {
  const schedule: DrawSchedule = {
    draws: [
      {
        id: 'a',
        group: 'CAPITAL',
        name: 'LT CAPITAL 20HS',
        hour: 20,
        drawTime: '20:00',
        closesAt: '19:40',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        games: ['lotteries'],
        result: null,
      },
      {
        id: 'b',
        group: 'CAPITAL',
        name: 'LT CAPITAL 21HS',
        hour: 21,
        drawTime: '21:00',
        closesAt: '20:40',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        games: ['fazendinha'],
        result: null,
      },
    ],
    exceptions: [],
  };

  it('sem o cadastro de sorteios, não aparece', () => {
    const { container } = renderWithProviders(<SorteioBanner schedule={null} nowIso="2026-09-28T22:50:00Z" />);
    expect(container.querySelector('time')).toBeNull();
  });

  it('conta até o horário do sorteio e, quando ele chega, passa para o seguinte', () => {
    vi.useFakeTimers();
    // 19:50 em Brasília: faltam 10 minutos para o das 20h.
    vi.setSystemTime(new Date('2026-09-28T22:50:00Z'));
    renderWithProviders(<SorteioBanner schedule={schedule} nowIso="2026-09-28T22:50:00Z" />);
    expect(screen.getByText('LT CAPITAL 20HS')).toBeInTheDocument();
    expect(screen.getByText('00 : 10 : 00')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText('00 : 09 : 57')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(screen.getByText('LT CAPITAL 21HS')).toBeInTheDocument();
    expect(screen.getByText('00 : 59 : 57')).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe('Toast', () => {
  it('some sozinho depois de alguns segundos', () => {
    vi.useFakeTimers();
    renderWithProviders(<SideMenu id="menu" open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bingo' }));
    expect(screen.getByRole('status')).toHaveTextContent('Bingo: disponível em breve.');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    vi.useRealTimers();
  });
});
