import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type PublicQuotes, defaultQuotes, findLotteryModality, findLotteryPlacement } from '@sysjb/contracts';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders, router } from '@/test/render';

vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/loterias/calcular' }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ logout: vi.fn() }) }));

const { default: PrizeCalculator, simulatePrize } = await import('./PrizeCalculator');
const { InviteProvider } = await import('../dashboard/InviteProvider');

function renderCalculator(quotes: PublicQuotes = defaultQuotes()) {
  return renderWithProviders(
    <InviteProvider inviteCode="CDYGE">
      <PrizeCalculator quotes={quotes} />
    </InviteProvider>,
  );
}

const step = (name: RegExp) => screen.getByRole('button', { name });
const calculate = () => screen.getByRole('button', { name: 'Calcular prêmio' });
const pick = async (sheet: string, option: RegExp) =>
  userEvent.click(within(screen.getByRole('list', { name: sheet })).getByRole('button', { name: option }));

describe('Calcular prêmio', () => {
  it('começa com a cotação da banca, posição bloqueada e o botão desligado', () => {
    renderCalculator();
    expect(screen.getByRole('heading', { level: 1, name: 'Calcular prêmio' })).toBeInTheDocument();
    expect(screen.getByText('Quanto você pode ganhar?')).toBeInTheDocument();
    expect(step(/^Cotação: 800\/1\/8000/)).toBeEnabled();
    expect(step(/^Modalidade: Selecionar/)).toBeEnabled();
    expect(step(/^Posição: Selecionar/)).toBeDisabled();
    expect(screen.getByLabelText('Valor da aposta')).toHaveValue('R$ 0,00');
    expect(calculate()).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Fechar' })).toHaveAttribute('href', '/loterias');
  });

  it('Milhar, 1 prêmio, R$ 1,00: possível prêmio de R$ 8.000,00 e Apostar agora', async () => {
    renderCalculator();
    await userEvent.click(step(/^Modalidade/));
    await pick('Escolha a modalidade', /^MILHAR$/);
    await userEvent.click(step(/^Posição/));
    await pick('Escolha a posição', /^1 PRÊMIO$/);
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '100');
    expect(screen.getByLabelText('Valor da aposta')).toHaveValue('R$ 1,00');
    expect(step(/^Modalidade: MILHAR$/)).toBeInTheDocument();
    expect(step(/^Posição: 1 PRÊMIO$/)).toBeInTheDocument();

    await userEvent.click(calculate());
    const result = screen.getByRole('dialog', { name: 'Possível prêmio' });
    expect(result).toHaveTextContent(/R\$\s*8\.000,00/);
    expect(result).toHaveTextContent(
      /Cotação\s*800\/1\/8000.*Modalidade\s*MILHAR.*Posição\s*1 PRÊMIO.*Aposta\s*R\$ 1,00/,
    );
    expect(within(result).getByRole('link', { name: 'Apostar agora' })).toHaveAttribute('href', '/loterias');
  });

  it('Quininha 12 dezenas: busca pelo código, posição única (concurso) e prêmio = valor × cotação', async () => {
    renderCalculator();
    await userEvent.click(step(/^Modalidade/));
    await userEvent.type(screen.getByLabelText('Buscar modalidade ou código'), 'QUI1');
    const found = within(screen.getByRole('list', { name: 'Escolha a modalidade' })).getAllByRole('button');
    expect(found.map((b) => b.textContent)).toEqual([
      'QUININHA 12D',
      'QUININHA 13D',
      'QUININHA 14D',
      'QUININHA 15D',
      'QUININHA 16D',
      'QUININHA 17D',
      'QUININHA 18D',
      'QUININHA 19D',
    ]);
    await pick('Escolha a modalidade', /^QUININHA 12D$/);
    expect(step(/^Posição: CONCURSO$/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '250');
    await userEvent.click(calculate());
    const result = screen.getByRole('dialog', { name: 'Possível prêmio' });
    expect(result).toHaveTextContent(/R\$\s*25\.000,00/);
    expect(result).toHaveTextContent('as 5 dezenas sorteadas no concurso da Quina estiverem entre as 12 marcadas');
  });

  it('combos já vêm com a posição fixa; ao trocar de modalidade, a posição continua se ainda valer', async () => {
    renderCalculator();
    await userEvent.click(step(/^Modalidade/));
    await pick('Escolha a modalidade', /^MILHAR$/);
    await userEvent.click(step(/^Posição/));
    await pick('Escolha a posição', /^2 PRÊMIO$/);
    // Duque GP só aceita 1/5: a posição é trocada sozinha.
    await userEvent.click(step(/^Modalidade/));
    await pick('Escolha a modalidade', /^DUQUE GP$/);
    expect(step(/^Posição: 1\/5 PRÊMIO$/)).toBeInTheDocument();
    // Centena também aceita 1/5: a posição continua.
    await userEvent.click(step(/^Modalidade/));
    await pick('Escolha a modalidade', /^CENTENA$/);
    expect(step(/^Posição: 1\/5 PRÊMIO$/)).toBeInTheDocument();
  });

  it('mesma barra de ferramentas das Loterias, com Prêmio marcado', async () => {
    renderCalculator();
    const nav = within(screen.getByRole('navigation', { name: 'Ferramentas' }));
    expect(nav.getByRole('link', { name: 'Prêmio' })).toHaveAttribute('aria-current', 'page');
    expect(nav.getByRole('link', { name: 'Horóscopo' })).not.toHaveAttribute('aria-current');
    expect(nav.getByRole('link', { name: 'Atrasados' })).not.toHaveAttribute('aria-current');
    expect(nav.getAllByRole('button').map((b) => b.textContent)).toEqual(['Sonhos']);
    await userEvent.click(nav.getByRole('button', { name: 'Sonhos' }));
    expect(screen.getByRole('status')).toHaveTextContent('Sonhos: disponível em breve.');
  });

  it('listas com "Escolha a …" e X para fechar sem escolher', async () => {
    renderCalculator();
    await userEvent.click(step(/^Modalidade/));
    const sheet = screen.getByRole('dialog', { name: 'Escolha a modalidade' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog', { name: 'Escolha a modalidade' })).toBeNull();
    expect(step(/^Modalidade: Selecionar/)).toBeInTheDocument();
  });

  it('modalidade desligada na cotação da banca não aparece', async () => {
    const quotes = defaultQuotes();
    renderCalculator({
      ...quotes,
      traditional: quotes.traditional.map((q) => (q.modality === 'unidade' ? { ...q, prizeCents: 0 } : q)),
    });
    await userEvent.click(step(/^Modalidade/));
    const names = within(screen.getByRole('list', { name: 'Escolha a modalidade' }))
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names.some((n) => n?.startsWith('UNIDADE'))).toBe(false);
    expect(names.some((n) => n?.startsWith('MILHAR'))).toBe(true);
  });

  it('valor limitado a R$ 10.000,00', async () => {
    renderCalculator();
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '99999999');
    expect(screen.getByLabelText('Valor da aposta')).toHaveValue('R$ 9.999,99');
  });

  it('conta igual à compra: divisor da posição, invertida e milhar e centena', () => {
    // MILHAR E CENTENA ligada (vem desligada no padrão): paga pelas cotações da milhar e da centena.
    const defaults = defaultQuotes();
    const quotes = {
      ...defaults,
      traditional: defaults.traditional.map((q) => (q.modality === 'milhar_centena' ? { ...q, prizeCents: 100 } : q)),
    };
    const prize = (modality: string, placement: string, cents: number) =>
      simulatePrize(findLotteryModality(modality)!, findLotteryPlacement(placement)!, cents, quotes);
    expect(prize('milhar', 'p1', 100)).toBe(800_000);
    expect(prize('milhar', 'p1_5', 100)).toBe(160_000);
    expect(prize('milhar', 'p2_5', 400)).toBe(800_000);
    // Invertida: palpite de 4 dígitos diferentes = 24 combinações.
    expect(prize('milhar_invertida', 'p1', 2400)).toBe(800_000);
    // Milhar e centena: metade em cada.
    expect(prize('milhar_centena', 'p1', 200)).toBe(800_000 + 80_000);
    // Mais números: centena invertida 6D (6 algarismos diferentes = 120 arranjos de 3).
    expect(prize('centena_invertida_6', 'p1', 12_000)).toBe(80_000);
    // Duque de dezena 5D: R$ 10 em 10 duques; no 1/5 os 10 podem sair juntos.
    expect(prize('duque_dez_5', 'p1_5', 1_000)).toBe(300_000);
    // Terno de grupo 10D: 120 ternos; no 1/5 saem no máximo 5 grupos = 10 ternos.
    expect(prize('terno_gp_10', 'p1_5', 12_000)).toBe(1_800_000);
    expect(prize('grupo_esq', 'p1', 100)).toBe(2_000);
  });

  it('lista de modalidades com busca por nome ou código', async () => {
    renderCalculator();
    await userEvent.click(step(/^Modalidade/));
    const search = screen.getByLabelText('Buscar modalidade ou código');
    const names = () =>
      within(screen.getByRole('list', { name: 'Escolha a modalidade' }))
        .queryAllByRole('button')
        .map((b) => b.textContent);
    await userEvent.type(search, 'tgm1');
    expect(names()).toEqual(['TERNO GP MEIO 10D']);
    await userEvent.clear(search);
    await userEvent.type(search, 'grupo esq');
    expect(names()).toEqual(['GRUPO ESQ']);
    await userEvent.clear(search);
    await userEvent.type(search, 'xyz');
    expect(screen.getByText('Nada encontrado.')).toBeInTheDocument();
    await userEvent.clear(search);
    await userEvent.type(search, 'dd5');
    await pick('Escolha a modalidade', /^DUQUE DEZ 5D$/);
    expect(step(/^Modalidade: DUQUE DEZ 5D/)).toBeInTheDocument();
    // Reabrir a lista começa sem filtro.
    await userEvent.click(step(/^Modalidade/));
    expect(screen.getByLabelText('Buscar modalidade ou código')).toHaveValue('');
  });

  it('combinado de mais números explica as combinações no resultado', async () => {
    renderCalculator();
    await userEvent.click(step(/^Modalidade/));
    await pick('Escolha a modalidade', /^DUQUE GP 4D$/);
    await userEvent.type(screen.getByLabelText('Valor da aposta'), '600');
    await userEvent.click(calculate());
    // R$ 6 em 6 duques (R$ 1 × 180 cada); no 1/5 os 6 podem sair juntos.
    expect(screen.getByText('1.080,00')).toBeInTheDocument();
    expect(
      screen.getByText('Combinado: 4 números formam 6 combinações; o prêmio considera as 6 que podem sair juntas.'),
    ).toBeInTheDocument();
  });
});
