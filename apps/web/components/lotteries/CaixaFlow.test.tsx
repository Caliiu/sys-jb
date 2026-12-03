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
  let currentTime = now;
  renderWithProviders(
    <InviteProvider inviteCode="CDYGE">
      <CaixaFlow
        game="quininha"
        sellerId={100042}
        userName="Pessoa Sintética"
        contest={contest}
        quotes={quotes}
        wallet={user.wallet}
        onWallet={vi.fn()}
        clock={() => currentTime}
        onExit={onExit}
      />
    </InviteProvider>,
  );
  return { onExit, setTime: (iso: string) => { currentTime = iso; } };
}

const advance = () => userEvent.click(screen.getByRole('button', { name: 'Avançar' }));
const selectDate = async () => {
  await userEvent.click(screen.getByRole('button', { name: /19\/10\/2026/ }));
  await advance();
};
const selectModality = () => userEvent.click(screen.getByRole('button', { name: /^QUININHA 12D\s*10000x$/ }));
const openBoard = async () => {
  await selectDate();
  await selectModality();
};

const markPick = async () => {
  for (const n of PICK) await userEvent.click(screen.getByRole('button', { name: `Dezena ${n}` }));
};

async function fillCart() {
  await openBoard();
  await userEvent.click(screen.getAllByRole('button', { name: 'Surpresinha' })[0]!);
  await advance();
  await userEvent.type(screen.getByLabelText('Valor por palpite'), '100');
  await advance();
  await advance();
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
    expect(screen.getByText(/5\.000,00/)).toBeInTheDocument();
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
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button'));
    await userEvent.click(screen.getByRole('button', { name: 'Voltar às apostas' }));
    expect(screen.getByText(/Quantidade indisponível/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Avançar' })).toBeDisabled();
  });

  it('falha de rede no fechamento é tratada e libera nova tentativa', async () => {
    reload.mockRejectedValue(new Error('rede indisponível'));
    const { setTime } = renderFlow();
    await fillCart();
    setTime(OPEN.sale!.closesAt);
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Tente novamente');
    expect(screen.getByRole('button', { name: 'Finalizar' })).toBeEnabled();
    expect(place).not.toHaveBeenCalled();
  });

  it('não mantém concurso antigo quando a consulta deixa de oferecer venda', async () => {
    reload.mockResolvedValue(null);
    const { setTime } = renderFlow();
    await fillCart();
    setTime(OPEN.sale!.closesAt);
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    await screen.findByRole('alertdialog');
    expect(screen.getByRole('region', { name: 'Concurso' })).toHaveTextContent('Concurso indisponível');
    expect(screen.queryByRole('button', { name: 'Finalizar' })).not.toBeInTheDocument();
  });

  it('preserva chave após falha de rede e bloqueia alterações durante envio', async () => {
    let reject!: (reason: Error) => void;
    place.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    renderFlow();
    await fillCart();
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(screen.getByRole('button', { name: 'Voltar às apostas' })).toBeDisabled();
    reject(new Error('rede'));
    await screen.findByRole('alertdialog');
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button'));
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo insuficiente.' });
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    await waitFor(() => expect(place).toHaveBeenCalledTimes(2));
    expect(place.mock.calls[1]?.[0]).toEqual(place.mock.calls[0]?.[0]);
  });

  it('mostra as datas sem o card do concurso, as quantidades habilitadas e o volante de 01 a 80', async () => {
    const quotes = defaultQuotes();
    quotes.caixa = quotes.caixa.map((q) => (q.code === 'QUI13' ? { ...q, prizeCents: 0 } : q));
    renderFlow({ quotes });
    expect(screen.queryByRole('region', { name: 'Concurso' })).not.toBeInTheDocument();
    await selectDate();
    const sizes = within(screen.getByRole('region', { name: 'Modalidades' })).getAllByRole('button');
    expect(sizes.map((b) => b.textContent)).toEqual([
      'QUININHA 12D10000x',
      'QUININHA 14D4000x',
      'QUININHA 15D3000x',
      'QUININHA 16D2300x',
      'QUININHA 17D1700x',
      'QUININHA 18D1250x',
      'QUININHA 19D960x',
      'QUININHA 20D750x',
      'QUININHA 25D230x',
      'QUININHA 30D90x',
      'QUININHA 35D40x',
      'QUININHA 40D22x',
      'QUININHA 45D13x',
    ]);
    await selectModality();
    expect(
      within(screen.getByRole('region', { name: 'Volante' })).getAllByRole('button', { name: /^Dezena/ }),
    ).toHaveLength(80);
  });

  it('marca as dezenas (até a quantidade), mostra o prêmio possível e compra no concurso com a cotação vista', async () => {
    const response = { tickets: [], totalCents: 250, wallet: user.wallet } as unknown as PlaceLotteryTicketsResponse;
    place.mockResolvedValue({ ok: true, data: { ...response, tickets: [] } });
    renderFlow();
    await openBoard();
    await markPick();
    expect(screen.getByRole('region', { name: 'Meus palpites' })).toHaveTextContent('71');
    expect(screen.getByRole('button', { name: 'Dezena 71' })).toHaveAttribute('aria-pressed', 'false');
    await advance();
    await userEvent.type(screen.getByLabelText('Valor por palpite'), '250');
    expect(screen.getByText(/25\.000,00/)).toBeInTheDocument();
    await advance();
    expect(screen.getByRole('list', { name: 'Volantes' })).toHaveTextContent(PICK.join('-'));
    await advance();
    expect(place).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(place).toHaveBeenCalledExactlyOnceWith({
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      game: 'quininha',
      contest: 6891,
      drawDate: '2026-10-19',
      items: [{ numbers: PICK, amountCents: 250, quoteCents: 1_000_000 }],
    });
  });

  it('adiciona dois palpites da Surpresinha e cobra R$ 5 por palpite', async () => {
    renderFlow();
    await openBoard();
    const surprise = screen.getAllByRole('button', { name: 'Surpresinha' })[0]!;
    await userEvent.click(surprise);
    await userEvent.click(surprise);
    expect(screen.getByRole('button', { name: 'Remover palpite 2' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remover palpite 1' }));
    await userEvent.click(surprise);
    await advance();
    await userEvent.type(screen.getByLabelText('Valor por palpite'), '500');
    await advance();
    expect(screen.getByText(/R\$\s10,00/)).toBeInTheDocument();
    await advance();
    expect(screen.getByText(/50\.000,00/)).toBeInTheDocument();
  });

  it('concurso fechado: avisa o motivo e não mostra o volante', () => {
    renderFlow({ contest: { ...OPEN, sale: null, closedReason: 'STALE' } });
    expect(screen.getByRole('region', { name: 'Concurso' })).toHaveTextContent(
      'Aguardando a Caixa confirmar o próximo concurso',
    );
    expect(screen.queryByRole('region', { name: 'Volante' })).not.toBeInTheDocument();
  });

  it('lista sete dias e habilita apenas a data do concurso aberto', () => {
    renderFlow();
    const dates = within(screen.getByRole('list', { name: 'Datas' })).getAllByRole('button');
    expect(dates).toHaveLength(7);
    expect(dates[0]).toHaveAccessibleName('Hoje, 19/10/2026');
    expect(dates[0]).toBeEnabled();
    expect(dates[6]).toHaveAccessibleName('Domingo, 25/10/2026');
    for (const date of dates.slice(1)) expect(date).toBeDisabled();
  });

  it('seleciona duas datas, cobra por concurso e envia ambas em uma compra', async () => {
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo insuficiente.' });
    renderFlow({
      contest: {
        ...OPEN,
        sales: [OPEN.sale!, {
          ...OPEN.sale!, contest: 6892, drawDate: '2026-10-20', provisional: true,
          drawAt: '2026-10-21T00:00:00.000Z', closesAt: '2026-10-20T23:30:00.000Z',
        }],
      },
    });
    await userEvent.click(screen.getByRole('button', { name: /19\/10\/2026/ }));
    await userEvent.click(screen.getByRole('button', { name: /20\/10\/2026/ }));
    await advance();
    await selectModality();
    await userEvent.click(screen.getAllByRole('button', { name: 'Surpresinha' })[0]!);
    await advance();
    await userEvent.type(screen.getByLabelText('Valor por palpite'), '500');
    await advance();
    expect(screen.getByText(/R\$\s10,00/)).toBeInTheDocument();
    await advance();
    expect(screen.getByText(/Total das datas/)).toHaveTextContent('R$ 10,00');
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(place).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      selections: [
        { contest: 6891, drawDate: '2026-10-19' },
        { contest: 6892, drawDate: '2026-10-20' },
      ],
      items: [expect.objectContaining({ amountCents: 500 })],
    }));
  });

  it('passou do horário limite com a tela aberta: não envia e mostra o concurso que vale agora', async () => {
    reload.mockResolvedValue({
      now: '2026-10-19T23:31:00.000Z',
      contests: [
        {
          ...OPEN,
          sale: {
            ...OPEN.sale!, contest: 6892, drawDate: '2026-10-20', provisional: true,
            drawAt: '2026-10-21T00:00:00.000Z', closesAt: '2026-10-20T23:30:00.000Z',
          },
        },
      ],
    });
    const { setTime } = renderFlow();
    await fillCart();
    setTime('2026-10-19T23:31:00.000Z');
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }));
    expect(place).not.toHaveBeenCalled();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Concurso 6891 encerraram');
    expect(screen.getByRole('button', { name: /20\/10\/2026/ })).toBeEnabled();
  });
});
