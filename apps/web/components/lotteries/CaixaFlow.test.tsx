import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  type PlaceLotteryTicketsResponse,
  type PlaceCaixaTicketRequest,
  type PublicCaixaContest,
  type PublicQuotes,
  defaultQuotes,
} from '@sysjb/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, router, user } from '@/test/render';

vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/loterias' }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ logout: vi.fn() }) }));
vi.mock('@/app/caixa-actions', () => ({ placeCaixaTicketAction: vi.fn(), loadCaixaContestsAction: vi.fn(), loadCaixaQuotesAction: vi.fn() }));

const { placeCaixaTicketAction, loadCaixaContestsAction, loadCaixaQuotesAction } = await import('@/app/caixa-actions');
const { default: CaixaFlow } = await import('./CaixaFlow');
const { InviteProvider } = await import('../dashboard/InviteProvider');
const place = vi.mocked(placeCaixaTicketAction);
const reload = vi.mocked(loadCaixaContestsAction);

// Segunda, 19/10/2026 10:00 em Brasília; o concurso 6891 fecha às 20:30.
const NOW = '2026-10-19T13:00:00.000Z';
const OPEN: PublicCaixaContest = {
  game: 'quininha',
  sale: {
    open: true,
    contest: 6891,
    drawDate: '2026-10-19',
    drawAt: '2026-10-20T00:00:00.000Z',
    closesAt: '2026-10-19T23:30:00.000Z',
    provisional: false,
  },
  closedReason: null,
  lastResult: null,
};
const PICK = ['01', '05', '12', '20', '33', '40', '47', '50', '60', '66', '70', '71'];

beforeEach(() => vi.clearAllMocks());

function renderFlow({
  contest = OPEN,
  quotes = defaultQuotes(),
  now = NOW,
}: { contest?: PublicCaixaContest | null; quotes?: PublicQuotes; now?: string } = {}) {
  const onExit = vi.fn();
  renderWithProviders(
    <InviteProvider inviteCode="CDYGE">
      <CaixaFlow
        game="quininha"
        contest={contest}
        quotes={quotes}
        wallet={user.wallet}
        onWallet={vi.fn()}
        clock={() => now}
        onExit={onExit}
      />
    </InviteProvider>,
  );
  return { onExit };
}

const markPick = async () => {
  for (const n of PICK) await userEvent.click(screen.getByRole('button', { name: `Dezena ${n}` }));
};

async function fillCart() {
  await userEvent.click(screen.getByRole('button', { name: 'Surpresinha' }));
  await userEvent.type(screen.getByLabelText('Valor do volante'), '100');
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }));
}

// Fluxo com muitos cliques (12 dezenas): com a suíte toda em paralelo passa dos 5 s do padrão.
describe('Quininha, Seninha e Super15', { timeout: 20_000 }, () => {
  it('atualiza os prêmios do carrinho após mudança da cotação e exige nova confirmação', async () => {
    const fresh = defaultQuotes();
    fresh.caixa = fresh.caixa.map((q) => q.code === 'QUI12' ? { ...q, prizeCents: 500_000 } : q);
    vi.mocked(loadCaixaQuotesAction).mockResolvedValue(fresh);
    place.mockResolvedValue({ ok: false, code: 'QUOTE_CHANGED', message: 'A cotação mudou.' });
    renderFlow();
    await fillCart();
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('A cotação mudou.');
    expect(screen.getByRole('list', { name: 'Volantes' })).toHaveTextContent('5.000,00');
    expect(place).toHaveBeenCalledTimes(1);
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button'));
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(place.mock.calls[1]?.[0]).toMatchObject({ items: [{ quoteCents: 500_000 }] });
    const first = place.mock.calls[0]![0] as PlaceCaixaTicketRequest;
    const second = place.mock.calls[1]![0] as PlaceCaixaTicketRequest;
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
  });

  it('cotação desligada bloqueia o carrinho até remover o volante', async () => {
    const fresh = defaultQuotes();
    fresh.caixa = fresh.caixa.map((q) => q.code === 'QUI12' ? { ...q, prizeCents: 0 } : q);
    vi.mocked(loadCaixaQuotesAction).mockResolvedValue(fresh);
    place.mockResolvedValue({ ok: false, code: 'QUOTE_CHANGED', message: 'A cotação mudou.' });
    renderFlow();
    await fillCart();
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    await screen.findByRole('alertdialog');
    expect(screen.getByText(/Quantidade indisponível/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finalizar' })).toBeDisabled();
  });

  it('falha de rede no fechamento é tratada e libera nova tentativa', async () => {
    reload.mockRejectedValue(new Error('rede indisponível'));
    renderFlow({ now: OPEN.sale!.closesAt });
    await fillCart();
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Tente novamente');
    expect(screen.getByRole('button', { name: 'Finalizar' })).toBeEnabled();
    expect(place).not.toHaveBeenCalled();
  });

  it('não mantém concurso antigo quando a consulta deixa de oferecer venda', async () => {
    reload.mockResolvedValue(null);
    renderFlow({ now: OPEN.sale!.closesAt });
    await fillCart();
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    await screen.findByRole('alertdialog');
    expect(screen.getByRole('region', { name: 'Concurso' })).toHaveTextContent('Concurso indisponível');
    expect(screen.getByRole('button', { name: 'Finalizar' })).toBeDisabled();
  });

  it('preserva chave após falha de rede e bloqueia alterações durante envio', async () => {
    let reject!: (reason: Error) => void;
    place.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    renderFlow();
    await fillCart();
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(screen.getByRole('button', { name: 'Remover volante 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Mais um volante/ })).toBeDisabled();
    reject(new Error('rede'));
    await screen.findByRole('alertdialog');
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button'));
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo insuficiente.' });
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    await waitFor(() => expect(place).toHaveBeenCalledTimes(2));
    expect(place.mock.calls[1]?.[0]).toEqual(place.mock.calls[0]?.[0]);
  });

  it('mostra o concurso, as quantidades da tabela (sem as desligadas) e o volante de 01 a 80', () => {
    const quotes = defaultQuotes();
    quotes.caixa = quotes.caixa.map((q) => (q.code === 'QUI13' ? { ...q, prizeCents: 0 } : q));
    renderFlow({ quotes });
    const card = screen.getByRole('region', { name: 'Concurso' });
    expect(card).toHaveTextContent('Concurso 6891 da Quina');
    expect(card).toHaveTextContent('Apostas até 20:30 de 19/10/2026');
    const sizes = within(screen.getByRole('region', { name: 'Quantidade de dezenas' })).getAllByRole('button');
    expect(sizes.map((b) => b.textContent)).toEqual([
      '12 · 10000x',
      '14 · 4000x',
      '15 · 3000x',
      '16 · 2300x',
      '17 · 1700x',
      '18 · 1250x',
      '19 · 960x',
      '20 · 750x',
      '25 · 230x',
      '30 · 90x',
      '35 · 40x',
      '40 · 22x',
      '45 · 13x',
    ]);
    expect(
      within(screen.getByRole('region', { name: 'Volante' })).getAllByRole('button', { name: /^Dezena/ }),
    ).toHaveLength(80);
  });

  it('marca as dezenas (até a quantidade), mostra o prêmio possível e compra no concurso com a cotação vista', async () => {
    const response = { tickets: [], totalCents: 250, wallet: user.wallet } as unknown as PlaceLotteryTicketsResponse;
    place.mockResolvedValue({ ok: true, data: { ...response, tickets: [] } });
    renderFlow();
    await markPick();
    // A 13ª não entra (volante de 12).
    await userEvent.click(screen.getByRole('button', { name: 'Dezena 80' }));
    expect(screen.getByRole('button', { name: 'Dezena 80' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Marcadas 12/12')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Valor do volante'), '250');
    expect(screen.getByText(/Prêmio possível: R\$\s25\.000,00/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }));

    const volantes = screen.getByRole('list', { name: 'Volantes' });
    expect(volantes).toHaveTextContent('QUININHA 12D');
    expect(volantes).toHaveTextContent(PICK.join(' '));
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(place).toHaveBeenCalledExactlyOnceWith({
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      game: 'quininha',
      contest: 6891,
      items: [{ numbers: PICK, amountCents: 250, quoteCents: 1_000_000 }],
    });
  });

  it('concurso fechado: avisa o motivo e não mostra o volante', () => {
    renderFlow({ contest: { ...OPEN, sale: null, closedReason: 'STALE' } });
    expect(screen.getByRole('region', { name: 'Concurso' })).toHaveTextContent(
      'Aguardando a Caixa confirmar o próximo concurso',
    );
    expect(screen.queryByRole('region', { name: 'Volante' })).not.toBeInTheDocument();
  });

  it('passou do horário limite com a tela aberta: não envia e mostra o concurso que vale agora', async () => {
    reload.mockResolvedValue({
      now: '2026-10-19T23:31:00.000Z',
      contests: [
        {
          ...OPEN,
          sale: { ...OPEN.sale!, contest: 6892, drawDate: '2026-10-20', provisional: true },
        },
      ],
    });
    renderFlow({ now: '2026-10-19T23:31:00.000Z' });
    await markPick();
    await userEvent.type(screen.getByLabelText('Valor do volante'), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }));
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(place).not.toHaveBeenCalled();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('valem agora para o Concurso 6892');
    expect(screen.getByRole('region', { name: 'Concurso' })).toHaveTextContent('Concurso 6892');
    expect(screen.getByRole('region', { name: 'Concurso' })).toHaveTextContent('previsto');
  });
});
