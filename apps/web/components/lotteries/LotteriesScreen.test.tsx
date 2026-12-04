import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type PlaceLotteryTicketsResponse, type PublicQuotes, defaultQuotes } from '@sysjb/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openReceiptPdf } from '@/lib/receipt-pdf';
import { formatBrl } from '@/lib/currency';
import { settingsStorageKey } from '@/lib/settings';
import { TEST_SCHEDULE } from '@/test/draws';
import { renderWithProviders, router, user } from '@/test/render';

vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/loterias' }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ logout: vi.fn() }) }));
vi.mock('@/app/caixa-actions', () => ({ placeCaixaTicketAction: vi.fn(), loadCaixaContestsAction: vi.fn() }));
vi.mock('@/app/lottery-actions', () => ({ placeLotteryTicketsAction: vi.fn(), repeatLotteryTicketAction: vi.fn() }));
vi.mock('@/app/recharge-actions', () => ({ createPixChargeAction: vi.fn(), depositStatusAction: vi.fn() }));
vi.mock('@/lib/receipt-pdf', () => ({ openReceiptPdf: vi.fn().mockResolvedValue(true) }));

const { placeLotteryTicketsAction } = await import('@/app/lottery-actions');
const { createPixChargeAction, depositStatusAction } = await import('@/app/recharge-actions');
const { default: LotteriesScreen } = await import('./LotteriesScreen');
const { InviteProvider } = await import('../dashboard/InviteProvider');
const place = vi.mocked(placeLotteryTicketsAction);

// Segunda, 28/09/2026 10:30 em Brasília.
const NOW = '2026-09-28T13:30:00.000Z';

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

function renderScreen(quotes: PublicQuotes = defaultQuotes(), wallet = user.wallet) {
  return renderWithProviders(
    <InviteProvider inviteCode="CDYGE">
      <LotteriesScreen
        userId={user.id}
        nowIso={NOW}
        wallet={wallet}
        quotes={quotes}
        schedule={TEST_SCHEDULE}
        sellerId={100042}
        userName="Pessoa Sintética"
        userDocument={user.document}
        caixaContests={null}
      />
    </InviteProvider>,
  );
}

const click = (name: string | RegExp) => userEvent.click(screen.getAllByRole('button', { name })[0]!);
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

async function pickDates(...dates: string[]) {
  const picker = within(screen.getByRole('list', { name: 'Datas' }));
  for (const date of dates) {
    await userEvent.click(picker.getByRole('button', { name: new RegExp(date) }));
  }
  await click('Avançar');
}

/** Tradicional → amanhã → Milhar → 1 PRÊMIO → palpite 3452 → R$ 1,00 → carrinho. */
async function buildCart(...dates: string[]) {
  await buildCartWithAmount('100', ...dates);
}

async function buildCartWithAmount(amount: string, ...dates: string[]) {
  await click(/^Tradicional\s*Tradicionais 1\/7/);
  await pickDates(...(dates.length === 0 ? ['29/09/2026'] : dates));
  await click(/^MILHARs*8000x/);
  await click(/^1 PRÊMIO/);
  await userEvent.type(screen.getByLabelText('Digite seu palpite'), '3452');
  await click('Avançar');
  await userEvent.type(screen.getByLabelText('Valor da aposta'), amount);
  await click('Avançar');
}

async function advanceToReview() {
  await click('Avançar');
  await click(/^RIO\/FEDERAL/);
  await userEvent.click(screen.getByRole('checkbox', { name: /LT PT RIO 14HS/ }));
  await click('Avançar');
}

// Fluxos inteiros de compra (muitos cliques): sozinhos levam ~1,5 s, mas com a suíte toda em paralelo passavam dos 5 s
// do padrão. O limite maior só evita falso negativo; uma tela travada continua falhando.
describe('Loterias', { timeout: 20_000 }, () => {
  it('preenche a recarga do carrinho e preserva a aposta ao fechar', async () => {
    renderScreen(defaultQuotes(), { ...user.wallet, balanceJb: 25, prizesJb: 5, bonusJb: 10 });
    await buildCart();
    await click(/Sem saldo suficiente\? Recarga Pix/);
    const recharge = within(screen.getByRole('dialog', { name: 'Recarga Pix' }));
    expect(recharge.getByText(/Faltam R\$\s*0,60/)).toBeInTheDocument();
    expect(recharge.getByRole('textbox', { name: 'Quanto deseja creditar?' })).toHaveValue(formatBrl(100));
    expect(recharge.getByRole('radio', { name: /^Loterias/ })).toBeChecked();
    expect(recharge.getByText(/Recarga mínima/)).toBeInTheDocument();
    await userEvent.click(recharge.getByRole('button', { name: 'Fechar recarga' }));
    expect(screen.queryByRole('dialog', { name: 'Recarga Pix' })).not.toBeInTheDocument();
    expect(heading()).toBe('Carrinho');
    expect(screen.getByText('3452')).toBeInTheDocument();
  });

  it('recarrega a diferença e mantém o Valendo até o envio da aposta', async () => {
    const wallet = { ...user.wallet, balanceJb: 100, prizesJb: 20, bonusJb: 30 };
    const createCharge = vi.mocked(createPixChargeAction);
    createCharge.mockResolvedValueOnce({
      ok: true,
      charge: {
        depositId: 'deposit-test',
        code: 'pix-teste',
        amountCents: 550,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        durationSeconds: 60,
      },
    });
    vi.mocked(depositStatusAction).mockResolvedValueOnce({
      ok: true,
      status: 'PAID',
      wallet: { ...wallet, balanceJb: 650 },
      bonusCents: 0,
    });
    place.mockResolvedValueOnce({ ok: false, code: 'DRAW_CLOSED', message: 'Sorteio encerrado' });
    renderScreen(defaultQuotes(), wallet);
    await buildCartWithAmount('500');
    await click('Valendo');
    await click(/^MILHARs*8000x/);
    await click(/^2 PRÊMIO/);
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '200');
    await click('Avançar');
    await click(/Sem saldo suficiente\? Recarga Pix/);
    const recharge = within(screen.getByRole('dialog', { name: 'Recarga Pix' }));
    expect(recharge.getByRole('textbox', { name: 'Quanto deseja creditar?' })).toHaveValue(formatBrl(550));
    await userEvent.click(recharge.getByRole('button', { name: 'Avançar' }));
    expect(createCharge).toHaveBeenCalledWith({ amountCents: 550, destination: 'lotteries' });
    await userEvent.click(await recharge.findByRole('button', { name: 'Voltar ao carrinho' }, { timeout: 7000 }));
    expect(screen.queryByRole('button', { name: /Sem saldo suficiente\? Recarga Pix/ })).not.toBeInTheDocument();
    expect(screen.getByText('3452')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Suas apostas' })).toHaveTextContent(/Valendo\s*·\s*MILHAR 2 PRÊMIO/i);
    await advanceToReview();
    await click('Finalizar');
    expect(place).toHaveBeenCalledWith(
      expect.objectContaining({
        drawDate: '2026-09-29',
        draws: [{ name: 'LT PT RIO 14HS', hour: 14 }],
        items: [
          expect.objectContaining({ modality: 'milhar', placement: 'p1', guesses: ['3452'], amountCents: 500 }),
          expect.objectContaining({
            modality: 'milhar',
            placement: 'p2',
            guesses: ['3452'],
            amountCents: 200,
            parentPosition: 1,
          }),
        ],
      }),
    );
  });

  it('mantém a modalidade favorita no topo ao reabrir a lista', async () => {
    const { unmount } = renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    expect(screen.getByRole('button', { name: 'Fechar dica de favoritos' })).toBeInTheDocument();
    await click(/^Favoritar UNIDADE$/);
    expect(heading()).toBe('Modalidade');
    expect(screen.queryByRole('button', { name: 'Fechar dica de favoritos' })).not.toBeInTheDocument();
    unmount();

    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    const list = within(screen.getByRole('list', { name: 'Modalidades' }));
    const [first] = list.getAllByRole('listitem');
    expect(within(first!).getByRole('button', { name: 'Desfavoritar UNIDADE' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await click('Desfavoritar UNIDADE');
    expect(list.getByRole('button', { name: 'Favoritar UNIDADE' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('Palpitão exige 20 dezenas e envia um único palpite do 1º ao 5º prêmio', async () => {
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo indisponível' });
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    await click(/^PALPITÃO/);
    expect(heading()).toBe('Palpites');
    expect(screen.getByRole('button', { name: 'Avançar' })).toBeDisabled();
    const board = within(screen.getByRole('group', { name: 'Dezenas do Palpitão' }));
    const numbers = Array.from({ length: 20 }, (_, i) => String(i).padStart(2, '0'));
    for (const name of numbers) await userEvent.click(board.getByRole('button', { name }));
    expect(board.getByRole('button', { name: '99' })).toBeDisabled();
    await click('Avançar');
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '100');
    await click('Avançar');
    await advanceToReview();
    await click('Finalizar');
    expect(place).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            modality: 'palpitao',
            placement: 'p1_5',
            guesses: [numbers.join('')],
            amountCents: 100,
          }),
        ],
      }),
    );
  });

  it('Centena 3X reutiliza os palpites e distribui o valor entre as três apostas', async () => {
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo indisponível' });
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    await click(/^CENTENA 3X$/);
    expect(heading()).toBe('Palpites');
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '640');
    await click('Avançar');
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '500');
    await click('Avançar');
    expect(screen.getByRole('list', { name: 'Suas apostas' })).toHaveTextContent('CENTENA 3X');
    await advanceToReview();
    expect(screen.getByRole('article', { name: 'Resumo LT PT RIO 14HS' })).toHaveTextContent(/A pagar\s*R\$\s*5,01/);
    await click('Finalizar');
    expect(place).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({ modality: 'centena', placement: 'p1', guesses: ['640'], amountCents: 167 }),
          expect.objectContaining({
            modality: 'centena_invertida',
            placement: 'p1',
            guesses: ['640'],
            amountCents: 167,
            parentPosition: 1,
          }),
          expect.objectContaining({
            modality: 'centena',
            placement: 'p1_5',
            guesses: ['640'],
            amountCents: 167,
            parentPosition: 1,
          }),
        ],
      }),
    );
  });

  it('escolhe o Milhar Brinde no carrinho e envia os quatro dígitos sem somar ao total', async () => {
    renderScreen({ ...defaultQuotes(), giftMilhar: { minPuleCents: 100, stakeCents: 10, placement: 'p1' } });
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo indisponível' });
    await buildCart();
    await click('Avançar');
    await userEvent.type(screen.getByLabelText('Digite os quatro dígitos'), '0042');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar brinde' }));
    expect(screen.getByRole('region', { name: 'Milhar Brinde' })).toHaveTextContent('0042');
    expect(screen.getByRole('region', { name: 'Subtotal por loteria' })).toHaveTextContent(/R\$\s*1,00/);
    await advanceToReview();
    expect(screen.getByRole('article', { name: 'Resumo LT PT RIO 14HS' })).toHaveTextContent('0042');
    await click('Finalizar');
    expect(place).toHaveBeenCalledWith(expect.objectContaining({ giftGuess: '0042' }));
  });

  it('primeira tela: tipos de jogo (Uruguaia "em breve"), Repetir pule e ferramentas', async () => {
    renderScreen();
    expect(heading()).toBe('Nova aposta');
    expect(screen.getByText('Olá, Pessoa Sintética')).toBeInTheDocument();
    expect(screen.getByText('100042', { selector: 'strong' }).parentElement).toHaveTextContent('ID: 100042');
    expect(screen.getByRole('list', { name: 'Etapa 1 de 9' })).toBeInTheDocument();
    await click(/Lot\. Uruguaia/);
    expect(screen.getByRole('status')).toHaveTextContent('Lot. Uruguaia: disponível em breve.');
    // Quininha abre o fluxo dos concursos da Caixa (CaixaFlow.test.tsx); sem concurso consultado, avisa.
    await click(/Quininha/);
    expect(heading()).toBe('Data');
    expect(screen.getByRole('region', { name: 'Concurso' })).toHaveTextContent('Concurso indisponível');
    await click('Voltar');
    expect(heading()).toBe('Nova aposta');
    // Repetir pule abre o próprio fluxo (RepeatPuleFlow.test.tsx) e volta para cá.
    await click(/Repetir pule/);
    expect(heading()).toBe('Repetir pule');
    await click('Voltar às loterias');
    expect(heading()).toBe('Nova aposta');
    const tools = within(screen.getByRole('navigation', { name: 'Ferramentas' }));
    // Prêmio, Horóscopo e Atrasados abrem as páginas deles; Sonhos ainda é "em breve".
    expect(tools.getByRole('link', { name: 'Prêmio' })).toHaveAttribute('href', '/loterias/calcular');
    expect(tools.getByRole('link', { name: 'Horóscopo' })).toHaveAttribute('href', '/loterias/horoscopo');
    expect(tools.getByRole('link', { name: 'Atrasados' })).toHaveAttribute('href', '/loterias/atrasados');
    expect(tools.getAllByRole('button').map((b) => b.textContent)).toEqual(['Sonhos']);
  });

  it('passa pelo carrinho antes de escolher loterias e mantém a seleção ao voltar da revisão', async () => {
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    expect(heading()).toBe('Data');
    const days = within(screen.getByRole('list', { name: 'Datas' })).getAllByRole('button');
    expect(days).toHaveLength(7);
    // Cartões: título (Hoje/Amanhã/dia da semana), dia do mês e a etiqueta nos dias com Federal (só quarta).
    expect(days.map((d) => d.getAttribute('aria-label'))).toEqual([
      'Hoje, 28/09/2026',
      'Amanhã, 29/09/2026',
      'Quarta, 30/09/2026, com Federal',
      'Quinta, 01/10/2026',
      'Sexta, 02/10/2026',
      'Sábado, 03/10/2026',
      'Domingo, 04/10/2026',
    ]);
    expect(days[0]).toHaveTextContent('Hoje28');

    expect(screen.getByRole('button', { name: 'Avançar' })).toBeDisabled();
    await userEvent.click(days[1]!);
    expect(days[1]).toHaveAttribute('aria-pressed', 'true');
    expect(heading()).toBe('Data');
    await click('Avançar');
    expect(heading()).toBe('Modalidade');
    expect(screen.getByText('29/09/2026 · Terça')).toBeInTheDocument();
    const modalities = () =>
      within(screen.getByRole('list', { name: 'Modalidades' }))
        .getAllByRole('button')
        .filter((button) => !/favoritar/i.test(button.getAttribute('aria-label') ?? ''))
        .map((b) => b.textContent);
    await userEvent.type(screen.getByLabelText('Buscar modalidade ou código'), 'dezena');
    expect(modalities()).toEqual(['DEZENA80x', 'DEZENA ESQ80x', 'DEZENA MEIO80x']);
    // Derivadas (esquerda, meio, mais números) logo depois da base, cada uma com a sua cotação.
    await userEvent.clear(screen.getByLabelText('Buscar modalidade ou código'));
    await userEvent.type(screen.getByLabelText('Buscar modalidade ou código'), 'terno dez');
    expect(modalities().slice(0, 9)).toEqual([
      'TERNO DEZ5000x',
      'TERNO DEZ 4D5000x',
      'TERNO DEZ 5D5000x',
      'TERNO DEZ 6D5000x',
      'TERNO DEZ 7D5000x',
      'TERNO DEZ 8D5000x',
      'TERNO DEZ 9D5000x',
      'TERNO DEZ 10D5000x',
      'TERNO DEZ ESQ5000x',
    ]);
    expect(modalities().slice(-3)).toEqual([
      'TERNO DEZ SECO10000x',
      'TERNO DEZ SECO ESQ10000x',
      'TERNO DEZ SECO MEIO10000x',
    ]);
    // Código da tabela de pagamentos: exato ou o começo dele.
    await userEvent.clear(screen.getByLabelText('Buscar modalidade ou código'));
    await userEvent.type(screen.getByLabelText('Buscar modalidade ou código'), 'dd5');
    expect(modalities()).toEqual(['DUQUE DEZ 5D300x']);
    await userEvent.clear(screen.getByLabelText('Buscar modalidade ou código'));
    await userEvent.type(screen.getByLabelText('Buscar modalidade ou código'), 'GE');
    expect(modalities()).toEqual(['GRUPO ESQ20x']);
    await userEvent.clear(screen.getByLabelText('Buscar modalidade ou código'));
    await userEvent.type(screen.getByLabelText('Buscar modalidade ou código'), 'CINV4');
    expect(modalities()).toEqual(['CENTENA INVERTIDA 4D']);
    await userEvent.clear(screen.getByLabelText('Buscar modalidade ou código'));
    await click(/^MILHARs*8000x/);

    expect(heading()).toBe('Colocação');
    await click(/^1 PRÊMIO/);
    expect(heading()).toBe('Palpites');
    expect(screen.getByRole('button', { name: 'Avançar' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '3452');
    expect(screen.getByRole('button', { name: 'Remover palpite 3452' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '3452');
    expect(screen.getByText('Você já tem o palpite 3452.')).toBeInTheDocument();
    await click('Avançar');

    expect(heading()).toBe('Valor');
    await userEvent.click(screen.getByRole('button', { name: /\+20/ }));
    expect(screen.getByLabelText('Valor da aposta')).toHaveValue('R$ 20,00');
    await userEvent.click(screen.getByRole('radio', { name: 'Cada' }));
    await click('Avançar');

    expect(heading()).toBe('Carrinho');
    const bet = within(screen.getByRole('list', { name: 'Suas apostas' })).getAllByRole('listitem')[0]!;
    expect(bet).toHaveTextContent(/MILHAR · 1 PRÊMIO.*3452.*R\$ 20,00.*\/ CADA/);
    await click('Avançar');

    expect(heading()).toBe('Loterias');
    await click(/^RIO\/FEDERAL/);
    const draws = within(screen.getByRole('list', { name: 'Extrações RIO/FEDERAL' })).getAllByRole('checkbox');
    expect(draws.map((d) => d.textContent)).toEqual([
      'LT PT RIO 09HS09:18',
      'LT PT RIO 11HS11:18',
      'LT PT RIO 14HS14:18',
      'LT PT RIO 16HS16:18',
      'LT PT RIO 21HS21:18',
    ]);
    await userEvent.click(draws[2]!);
    await userEvent.click(draws[3]!);
    expect(screen.getByLabelText('2 escolhidas')).toBeInTheDocument();
    await click('Avançar');

    expect(heading()).toBe('Finalizar');
    expect(screen.getByRole('article', { name: 'Resumo LT PT RIO 14HS' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Resumo LT PT RIO 16HS' })).toBeInTheDocument();
    await click(/^Voltar/);
    expect(heading()).toBe('Loterias');
    expect(screen.getByLabelText('2 escolhidas')).toBeInTheDocument();
  });

  it('Voltar de Loterias mantém a aposta no carrinho e Voltar do carrinho reabre o valor', async () => {
    renderScreen();
    await buildCart();
    expect(heading()).toBe('Carrinho');
    await click('Avançar');
    expect(heading()).toBe('Loterias');
    await click('Voltar');
    expect(heading()).toBe('Carrinho');
    expect(screen.getByRole('list', { name: 'Suas apostas' })).toHaveTextContent('3452');
    // A aposta sai do carrinho e reabre no Valor com o que foi escolhido.
    await click('Voltar');
    expect(heading()).toBe('Valor');
    expect(screen.getByLabelText('Valor da aposta')).toHaveValue('R$ 1,00');
    await click('Voltar');
    expect(heading()).toBe('Palpites');
    expect(screen.getByRole('button', { name: 'Remover palpite 3452' })).toBeInTheDocument();
    for (const title of ['Colocação', 'Modalidade', 'Data', 'Nova aposta']) {
      await click('Voltar');
      expect(heading()).toBe(title);
    }
  });

  it('usa o mesmo carrinho em duas datas, revisa os subtotais e envia uma compra', async () => {
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo indisponível' });
    renderScreen();
    // A ordem da revisão segue o calendário, mesmo selecionando a última data primeiro.
    await buildCart('30/09/2026', '29/09/2026');
    expect(heading()).toBe('Carrinho');
    expect(screen.getByRole('region', { name: 'Subtotal por loteria' })).toHaveTextContent(/R\$\s*1,00/);
    await click('Avançar');
    expect(heading()).toBe('Loterias');
    expect(screen.getByRole('button', { name: 'Avançar' })).toBeDisabled();
    await click(/^RIO\/FEDERAL/);
    await userEvent.click(screen.getByRole('checkbox', { name: /LT PT RIO 14HS/ }));
    await click('Alterar datas');
    expect(heading()).toBe('Data');
    expect(screen.getByRole('button', { name: /29\/09\/2026/, pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /30\/09\/2026/, pressed: true })).toBeInTheDocument();
    await click('Avançar');
    expect(heading()).toBe('Carrinho');
    expect(screen.getByRole('list', { name: 'Suas apostas' })).toHaveTextContent('3452');
    await click('Avançar');
    await click(/^RIO\/FEDERAL/);
    expect(screen.getByRole('checkbox', { name: /LT PT RIO 14HS/ })).toBeChecked();
    await click('Avançar');
    expect(heading()).toBe('Loterias');
    expect(screen.getByRole('button', { name: 'Avançar' })).toBeDisabled();
    if (!screen.queryByRole('list', { name: 'Extrações RIO/FEDERAL' })) await click(/^RIO\/FEDERAL/);
    await userEvent.click(screen.getByRole('checkbox', { name: /LT PT RIO 09HS/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /LT PT RIO 11HS/ }));
    await click('Avançar');

    expect(heading()).toBe('Finalizar');
    const firstDay = within(screen.getByRole('region', { name: 'Apostas de 29/09/2026' }));
    const secondDay = within(screen.getByRole('region', { name: 'Apostas de 30/09/2026' }));
    expect(firstDay.getByRole('article', { name: 'Resumo LT PT RIO 14HS' })).toHaveTextContent('3452');
    expect(secondDay.getByRole('article', { name: 'Resumo LT PT RIO 09HS' })).toHaveTextContent('3452');
    expect(secondDay.getByRole('article', { name: 'Resumo LT PT RIO 11HS' })).toHaveTextContent('3452');
    expect(firstDay.getByText(/Subtotal do dia/)).toHaveTextContent(/R\$\s*1,00/);
    expect(secondDay.getByText(/Subtotal do dia/)).toHaveTextContent(/R\$\s*2,00/);
    expect(screen.getByRole('region', { name: 'Total a pagar' })).toHaveTextContent(/R\$\s*3,00/);

    await click('Finalizar');
    expect(place).toHaveBeenCalledExactlyOnceWith({
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      giftGuess: null,
      game: 'tradicional',
      selections: [
        { drawDate: '2026-09-29', draws: [{ name: 'LT PT RIO 14HS', hour: 14 }] },
        {
          drawDate: '2026-09-30',
          draws: [
            { name: 'LT PT RIO 09HS', hour: 9 },
            { name: 'LT PT RIO 11HS', hour: 11 },
          ],
        },
      ],
      items: [
        {
          modality: 'milhar',
          placement: 'p1',
          guesses: ['3452'],
          amountCents: 100,
          split: 'total',
          quoteCents: 800000,
        },
      ],
    });
  });

  it('reabrir a aposta e avançar de novo não a duplica no carrinho', async () => {
    renderScreen();
    await buildCart();
    await click('Voltar');
    expect(heading()).toBe('Valor');
    await click('Avançar');
    expect(heading()).toBe('Carrinho');
    expect(
      within(screen.getByRole('list', { name: 'Suas apostas' })).getAllByRole('heading', { level: 3 }),
    ).toHaveLength(1);
  });

  it('combos voltam dos palpites direto para a modalidade (a colocação é fixa)', async () => {
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    await click(/^DUQUE GP/);
    expect(heading()).toBe('Palpites');
    await click('Voltar');
    expect(heading()).toBe('Modalidade');
  });

  it('Colar: separa o "Copiar todas" do Horóscopo (com traço) nos palpites da modalidade', async () => {
    const readText = vi.fn().mockResolvedValue('9857-9958-9659-9760');
    Object.defineProperty(navigator, 'clipboard', { value: { readText }, configurable: true });
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    await click(/^MILHARs*8000x/);
    await click(/^1 PRÊMIO/);
    await click('Colar');
    expect(
      within(screen.getByRole('list', { name: 'Meus palpites' }))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['9857', '9958', '9659', '9760']);
  });

  it('Colar: números de outro tamanho avisam o que foi copiado e o que a modalidade pede', async () => {
    const readText = vi.fn().mockResolvedValue('9857-9958-9659-9760');
    Object.defineProperty(navigator, 'clipboard', { value: { readText }, configurable: true });
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    await click(/^CENTENAs*800x/);
    await click(/^1 PRÊMIO/);
    await click('Colar');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Os números copiados são milhares (4 dígitos); CENTENA pede 3.',
    );
    expect(screen.getByText('Seus palpites aparecerão aqui.')).toBeInTheDocument();
  });

  it('hoje só mostra loterias que ainda não fecharam', async () => {
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('28/09/2026');
    await click(/^CENTENAs*800x/);
    await click(/^1 PRÊMIO/);
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '123');
    await click('Avançar');
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '100');
    await click('Avançar');
    await click('Avançar');
    await click(/^RIO\/FEDERAL/);
    const names = within(screen.getByRole('list', { name: 'Extrações RIO/FEDERAL' }))
      .getAllByRole('checkbox')
      .map((d) => d.textContent);
    expect(names[0]).toBe('LT PT RIO 11HS11:18');
    expect(names.some((n) => n?.startsWith('LT PT RIO 09HS'))).toBe(false);
  });

  it('com a página aberta, a lista usa o horário do servidor que passou (não o relógio do celular)', async () => {
    // Relógio do aparelho errado (2020): só o tempo decorrido conta.
    const deviceStart = Date.parse('2020-01-01T00:00:00Z');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(deviceStart);
    try {
      renderScreen();
      await click(/^Tradicional\s*Tradicionais 1\/7/);
      await pickDates('28/09/2026');
      await click(/^CENTENAs*800x/);
      await click(/^1 PRÊMIO/);
      await userEvent.type(screen.getByLabelText('Digite seu palpite'), '123');
      await click('Avançar');
      await userEvent.type(screen.getByLabelText('Valor da aposta'), '100');
      // Passou 1 hora: agora são 11:30 em Brasília; o LT PT RIO 11HS (venda até 11:18) fechou.
      clock.mockReturnValue(deviceStart + 60 * 60 * 1000);
      await click('Avançar');
      await click('Avançar');
      await click(/^RIO\/FEDERAL/);
      const names = within(screen.getByRole('list', { name: 'Extrações RIO/FEDERAL' }))
        .getAllByRole('checkbox')
        .map((d) => d.textContent);
      expect(names[0]).toBe('LT PT RIO 14HS14:18');
    } finally {
      clock.mockRestore();
    }
  });

  it('combos pulam a colocação (fixa) e aceitam os grupos juntos', async () => {
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    await click(/^DUQUE GPs*180x/);
    expect(heading()).toBe('Palpites');
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '0526');
    expect(screen.getByText('Palpite inválido: grupos de 01 a 25, sem repetir.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Digite seu palpite'));
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '0512');
    expect(screen.getByRole('button', { name: 'Remover palpite 05-12' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Surpresinha' }));
    expect(within(screen.getByRole('list', { name: 'Meus palpites' })).getAllByRole('button')).toHaveLength(2);
  });

  it('carrinho: editar pela folha e remover; "Mais apostas" volta à modalidade', async () => {
    renderScreen();
    await buildCart();
    await userEvent.click(screen.getByRole('button', { name: 'Editar aposta 1' }));
    const sheet = screen.getByRole('dialog', { name: 'MILHAR · 1 PRÊMIO' });
    await userEvent.type(within(sheet).getByLabelText('Digite seu palpite'), '9999');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Remover palpite 3452' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Concluir' }));
    const bet = within(screen.getByRole('list', { name: 'Suas apostas' })).getAllByRole('listitem')[0]!;
    expect(bet).toHaveTextContent('9999');
    expect(bet).not.toHaveTextContent('3452');

    await click('Mais apostas');
    expect(heading()).toBe('Modalidade');
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(heading()).toBe('Carrinho');
    await userEvent.click(screen.getByRole('button', { name: 'Remover aposta 1' }));
    expect(heading()).toBe('Modalidade');
  });

  it.each([
    { modality: 'unidade', label: 'UNIDADE', guess: '8' },
    { modality: 'dezena', label: 'DEZENA', guess: '83' },
    { modality: 'centena', label: 'CENTENA', guess: '640' },
    { modality: 'milhar', label: 'MILHAR', guess: '6330' },
    { modality: 'grupo', label: 'GRUPO', guess: '25' },
    { modality: 'grupo_esq', label: 'GRUPO ESQ', guess: '25' },
    { modality: 'grupo_meio', label: 'GRUPO MEIO', guess: '25' },
  ])('Valendo de $label reaproveita o palpite e soma o complemento ao total', async ({ modality, label, guess }) => {
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo indisponível' });
    renderScreen();
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    const modalityButton = new RegExp(`^${label}(?:\\s*\\d+x)?$`, 'i');
    const valendoLabel = new RegExp(`Valendo\\s*·\\s*${label}`, 'i');
    await click(modalityButton);
    await click(/^1 PRÊMIO/);
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), guess);
    await click('Avançar');
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '500');
    await click('Avançar');

    expect(heading()).toBe('Carrinho');
    await click('Valendo');
    expect(heading()).toBe('Modalidade');
    const modalities = within(screen.getByRole('list', { name: 'Modalidades' }));
    await userEvent.click(modalities.getByRole('button', { name: modalityButton }));
    expect(heading()).toBe('Colocação');
    await click(/^1 PRÊMIO/);
    expect(heading()).toBe('Valor');
    expect(screen.queryByLabelText('Digite seu palpite')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '500');
    await click('Avançar');

    expect(heading()).toBe('Carrinho');
    const cart = screen.getByRole('list', { name: 'Suas apostas' });
    expect(within(cart).getAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(cart).toHaveTextContent(valendoLabel);
    expect(screen.getByRole('region', { name: 'Subtotal por loteria' })).toHaveTextContent(/R\$\s*10,00/);

    await click('Editar valendo 1');
    expect(heading()).toBe('Modalidade');
    await click(modalityButton);
    expect(heading()).toBe('Colocação');
    await click(/^2 PRÊMIO/);
    expect(heading()).toBe('Valor');
    const editedAmount = screen.getByLabelText('Valor da aposta');
    await userEvent.clear(editedAmount);
    await userEvent.type(editedAmount, '300');
    await click('Avançar');

    expect(heading()).toBe('Carrinho');
    const editedCart = screen.getByRole('list', { name: 'Suas apostas' });
    expect(within(editedCart).getAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(editedCart).toHaveTextContent(new RegExp(`Valendo\\s*·\\s*${label} 2 PRÊMIO`, 'i'));
    expect(screen.getByRole('region', { name: 'Subtotal por loteria' })).toHaveTextContent(/R\$\s*8,00/);

    await advanceToReview();
    const review = screen.getByRole('article', { name: 'Resumo LT PT RIO 14HS' });
    expect(review).toHaveTextContent(valendoLabel);
    expect(within(review).getAllByText(guess, { exact: true })).toHaveLength(1);
    expect(within(review).getAllByText(/Possível prêmio:/)).toHaveLength(1);
    expect(review).toHaveTextContent(/Total jogo:\s*R\$\s*8,00.*A pagar\s*R\$\s*8,00/);
    await click('Finalizar');
    expect(place).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({ modality, placement: 'p1', guesses: [guess], amountCents: 500 }),
          expect.objectContaining({
            modality,
            placement: 'p2',
            guesses: [guess],
            amountCents: 300,
            parentPosition: 1,
          }),
        ],
      }),
    );
  });

  it('Tradicional 1/10: só as loterias da 1/10, colocações até o 10º e a compra vai com o jogo', async () => {
    place.mockResolvedValue({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo indisponível' });
    renderScreen();
    await click(/^Tradicional 1\/10\s*Oficiais 1\/10/);
    expect(heading()).toBe('Data');
    expect(screen.getByText('Oficiais 1/10')).toBeInTheDocument();
    // A Federal não é da 1/10: sem a etiqueta nos dias dela.
    const days = within(screen.getByRole('list', { name: 'Datas' })).getAllByRole('button');
    expect(days[2]).toHaveAttribute('aria-label', 'Quarta, 30/09/2026');
    await pickDates('29/09/2026');
    await click(/^MILHARs*8000x/);

    const placements = within(screen.getByRole('list', { name: 'Colocações' }))
      .getAllByRole('button')
      .map((b) => b.textContent ?? '');
    expect(placements).toHaveLength(55);
    expect(placements.slice(0, 4).map((p) => p.match(/^[\d/e ]+PRÊMIO/)?.[0])).toEqual([
      '1 PRÊMIO',
      '1/5 PRÊMIO',
      '1/10 PRÊMIO',
      '1 e 1/5 PRÊMIO',
    ]);
    expect(placements.some((p) => p.startsWith('10 PRÊMIO'))).toBe(true);
    expect(placements.some((p) => p.startsWith('6/9 PRÊMIO'))).toBe(false);
    await click(/^8 PRÊMIO/);
    expect(screen.getByText(/^Tradicional 1\/10 · Milhar/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '3452');
    await click('Avançar');
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '100');
    await click('Avançar');
    await click('Avançar');
    // Só a Bahia é da 1/10 no cadastro de teste.
    expect(screen.queryByRole('button', { name: /^RIO\/FEDERAL/ })).not.toBeInTheDocument();
    await click(/^BAHIA/);
    await userEvent.click(screen.getByRole('checkbox', { name: /LT BAHIA 15HS/ }));
    await click('Avançar');
    expect(screen.getByRole('article', { name: 'Resumo LT BAHIA 15HS' })).toHaveTextContent(
      /Jogo\s*Tradicional 1\/10.*MILHAR 8 PRÊMIO/,
    );
    await click('Finalizar');
    expect(place).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        game: 'tradicional_10',
        draws: [{ name: 'LT BAHIA 15HS', hour: 15 }],
        items: [expect.objectContaining({ modality: 'milhar', placement: 'p8' })],
      }),
    );
  });

  it('voltar e escolher o outro jogo troca resumo e datas', async () => {
    renderScreen();
    await click(/^Tradicional 1\/10\s*Oficiais 1\/10/);
    expect(screen.queryByRole('button', { name: /com Federal/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(heading()).toBe('Nova aposta');
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    expect(screen.getByText('Tradicionais 1/7')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /com Federal/ })).toHaveLength(1);
  });

  it.each([true, false])(
    'finalizar: resumo, recibo em PDF e preferência de aposta rápida (%s)',
    async (quickBet) => {
      const data: PlaceLotteryTicketsResponse = {
        tickets: [
          {
            puleNumber: 300000001,
            game: 'tradicional',
            contest: null,
            drawDate: '2026-09-29',
            lottery: 'LT PT RIO 14HS',
            hour: 14,
            items: [
              {
                modality: 'milhar',
                modalityLabel: 'MILHAR',
                placement: 'p1',
                placementLabel: '1 PRÊMIO',
                guesses: ['3452'],
                amountCents: 100,
                split: 'total',
                totalCents: 100,
                quoteCents: 800000,
                possiblePrizeCents: 800000,
                isGift: false,
              },
              // Milhar Brinde: sorteada pela API, não cobrada (total 0, fora do total do pule).
              {
                modality: 'milhar',
                modalityLabel: 'MILHAR BRINDE',
                placement: 'p1',
                placementLabel: '1 PRÊMIO',
                guesses: ['0427'],
                amountCents: 10,
                split: 'total',
                totalCents: 0,
                quoteCents: 800000,
                possiblePrizeCents: 80000,
                isGift: true,
              },
            ],
            totalCents: 100,
            quoteTable: '800/1/8000',
            createdAt: '2026-09-28T15:05:21.000Z',
            sellerId: 100042,
          },
        ],
        totalCents: 100,
        wallet: { ...user.wallet, balanceJb: 123356 },
      };
      place.mockResolvedValue({ ok: true, data });
      window.localStorage.setItem(settingsStorageKey(user.id), JSON.stringify({ quickBet }));
      renderScreen();
      await buildCart();
      await advanceToReview();

      expect(heading()).toBe('Finalizar');
      const resumo = screen.getByRole('article', { name: 'Resumo LT PT RIO 14HS' });
      expect(resumo).toHaveTextContent(/Vale\s*29\/09\/2026.*Cotação\s*800\/1\/8000/);
      expect(resumo).toHaveTextContent(/MILHAR 1 PRÊMIO.*3452.*1,00 \/ TODOS.*Possível prêmio: R\$ 8\.000,00/);
      expect(resumo).toHaveTextContent(/Total jogo:\s*R\$ 1,00.*A pagar\s*R\$ 1,00/);

      await click('Finalizar');
      expect(place).toHaveBeenCalledExactlyOnceWith({
        idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
        giftGuess: null,
        game: 'tradicional',
        drawDate: '2026-09-29',
        draws: [{ name: 'LT PT RIO 14HS', hour: 14 }],
        items: [
          {
            modality: 'milhar',
            placement: 'p1',
            guesses: ['3452'],
            amountCents: 100,
            split: 'total',
            quoteCents: 800000,
          },
        ],
      });
      expect(screen.getByRole('dialog', { name: 'Aposta Realizada com sucesso' })).toBeInTheDocument();
      await click('Fechar');
      expect(heading()).toBe('Sucesso');
      const recibo = screen.getByRole('article', { name: 'Recibo LT PT RIO 14HS' });
      expect(recibo).toHaveTextContent('#300000001');
      expect(recibo).toHaveTextContent('Confira sua aposta. Boa sorte!');
      expect(recibo).toHaveTextContent(/MILHAR BRINDE 1 PRÊMIO.*0427.*0,10 \/ BRINDE.*Possível prêmio: R\$ 800,00/);
      expect(screen.getByRole('button', { name: 'Ocultar saldo' })).toHaveTextContent('1.234,00');

      await click('Compartilhar');
      expect(openReceiptPdf).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          title: 'Pule #300000001',
          sections: expect.arrayContaining([[{ left: 'LT PT RIO 14HS', right: '#300000001' }]]),
        }),
      );

      if (!quickBet) {
        expect(screen.queryByRole('button', { name: '+ PULE' })).not.toBeInTheDocument();
        await click('Nova aposta');
        expect(heading()).toBe('Nova aposta');
        return;
      }

      await click('+ PULE');
      expect(heading()).toBe('Modalidade');
      await click(/^MILHARs*8000x/);
      await click(/^1 PRÊMIO/);
      expect(screen.getByLabelText('Digite seu palpite')).toHaveValue('');
      await userEvent.type(screen.getByLabelText('Digite seu palpite'), '1234');
      await click('Avançar');
      await userEvent.type(screen.getByLabelText('Valor da aposta'), '100');
      await click('Avançar');
      expect(heading()).toBe('Carrinho');
      await click('Avançar');
      expect(heading()).toBe('Loterias');
      await click(/^RIO\/FEDERAL/);
      expect(screen.getByRole('checkbox', { name: /LT PT RIO 14HS/ })).toBeChecked();
      await click('Avançar');
      await click('Finalizar');
      expect(place).toHaveBeenCalledTimes(2);
      expect(place.mock.calls[1]?.[0]).toMatchObject({
        drawDate: '2026-09-29',
        draws: [{ name: 'LT PT RIO 14HS', hour: 14 }],
        items: [{ guesses: ['1234'], quoteCents: 800000 }],
      });
      const [first, second] = place.mock.calls.map(
        ([request]) => (request as { idempotencyKey: string }).idempotencyKey,
      );
      expect(second).not.toBe(first);
      // Fluxo mais longo do web (as 9 etapas da compra): folga para rodar com a suíte inteira.
    },
    15_000,
  );

  it('saldo indisponível e cotação alterada aparecem no aviso; nada é perdido do carrinho', async () => {
    place.mockResolvedValueOnce({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo indisponível' });
    renderScreen();
    await buildCart();
    await advanceToReview();
    await click('Finalizar');
    const alert = screen.getByRole('alertdialog', { name: 'Ocorreu um erro' });
    expect(alert).toHaveAccessibleDescription('Saldo indisponível');
    await userEvent.click(within(alert).getByRole('button', { name: 'Fechar' }));
    expect(heading()).toBe('Finalizar');

    place.mockResolvedValueOnce({
      ok: false,
      code: 'QUOTE_CHANGED',
      message: 'A cotação mudou. Confira os prêmios antes de apostar.',
    });
    await click('Finalizar');
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(router.refresh).toHaveBeenCalled();
    expect(heading()).toBe('Carrinho');
    expect(
      within(screen.getByRole('list', { name: 'Suas apostas' })).getAllByRole('heading', { level: 3 }),
    ).toHaveLength(1);
  });

  it('modalidade desligada na cotação da banca não aparece', async () => {
    const quotes = defaultQuotes();
    quotes.traditional = quotes.traditional.map((q) => (q.modality === 'milhar' ? { ...q, prizeCents: 0 } : q));
    renderScreen(quotes);
    await click(/^Tradicional\s*Tradicionais 1\/7/);
    await pickDates('29/09/2026');
    const names = within(screen.getByRole('list', { name: 'Modalidades' }))
      .getAllByRole('button')
      .map((b) => b.textContent ?? '');
    // MILHAR desligada; MILHAR E CENTENA vem desligada no padrão. A invertida tem cotação própria: continua.
    expect(names.some((n) => /^MILHAR(?! INVERTIDO)/.test(n))).toBe(false);
    expect(names.some((n) => n.startsWith('MILHAR INVERTIDO'))).toBe(true);
    expect(names.some((n) => n.startsWith('CENTENA'))).toBe(true);
  });
});
