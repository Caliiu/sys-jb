'use client';

import {
  CAIXA_GAME_INFO,
  type CaixaGame,
  FAZENDINHA_MODE_CODES,
  FAZENDINHA_MODES,
  type PublicQuotes,
  type TraditionalQuoteModality,
  isCaixaGame,
} from '@sysjb/contracts';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { formatBrl } from '@/lib/currency';
import { formatDateTimeSeconds } from '@/lib/datetime';
import { quotesReceipt } from '@/lib/quotes-pdf';
import { ROUTES } from '@/lib/routes';
import ReceiptScreen from '../receipt/ReceiptScreen';
import SectionBar from '../section/SectionBar';

type Game = 'tradicional' | 'tradicional-10' | 'uruguaia' | 'fazendinha' | CaixaGame;

const TRADICIONAL_10_REPORT = [
  'unidade', 'grupo', 'dezena', 'centena', 'milhar', 'duque_gp', 'terno_gp', 'quadra_gp',
  'quina_gp_8_5', 'sena_gp_10_6', 'duque_dez', 'terno_dez_seco', 'terno_dez', 'palpitao',
  'passe_vai', 'passe_vai_vem',
] as const satisfies readonly TraditionalQuoteModality[];

const GAMES: Array<{ label: string; game: Game }> = [
  { label: 'TRADICIONAL', game: 'tradicional' },
  { label: 'TRADICIONAL 1/10', game: 'tradicional-10' },
  { label: 'LOT. URUGUAIA', game: 'uruguaia' },
  { label: 'QUININHA', game: 'quininha' },
  { label: 'SENINHA', game: 'seninha' },
  { label: 'SUPER15', game: 'super15' },
  { label: 'FAZENDINHA', game: 'fazendinha' },
];

const GAME_TITLES: Record<Game, string> = {
  tradicional: 'Tradicional',
  'tradicional-10': 'Tradicional 1/10',
  uruguaia: 'Lot. Uruguaia',
  fazendinha: 'Fazendinha',
  quininha: CAIXA_GAME_INFO.quininha.label,
  seninha: CAIXA_GAME_INFO.seninha.label,
  super15: CAIXA_GAME_INFO.super15.label,
};

interface QuotesScreenProps {
  quotes: PublicQuotes;
  /** Vendedor = o próprio jogador (displayId). */
  sellerId: number;
  nowIso: string;
}

/** Linhas da tabela de um jogo: rótulo e prêmio para o valor indicado. Prêmio 0 = não oferecido. */
function rowsFor(quotes: PublicQuotes, game: Game): Array<{ label: string; prizeCents: number }> {
  if (game === 'tradicional') return quotes.traditional.map((q) => ({ label: q.label, prizeCents: q.prizeCents }));
  if (game === 'tradicional-10' || game === 'uruguaia') {
    const byModality = new Map(quotes.traditional.map((quote) => [quote.modality, quote]));
    return TRADICIONAL_10_REPORT.flatMap((modality) => {
      if (game === 'uruguaia' && modality === 'milhar') return [];
      const quote = byModality.get(modality);
      return quote ? [{ label: quote.label, prizeCents: quote.prizeCents }] : [];
    });
  }
  // Quininha, Seninha e Super15: prêmio para cada R$ 1,00 com N dezenas marcadas.
  if (isCaixaGame(game)) {
    return quotes.caixa.filter((q) => q.game === game).map((q) => ({ label: q.label, prizeCents: q.prizeCents }));
  }
  return FAZENDINHA_MODES.flatMap((mode) =>
    quotes.fazendinha
      .filter((q) => q.mode === mode.id)
      .sort((a, b) => a.stakeCents - b.stakeCents)
      .map((q) => ({
        label: `FAZENDINHA ${FAZENDINHA_MODE_CODES[q.mode]}-${q.stakeCents / 100}`,
        prizeCents: q.prizeCents,
      })),
  );
}

/** Relatórios > Cotações: lista de jogos e a tabela de prêmios da banca de cada um. */
export default function QuotesScreen({ quotes, sellerId, nowIso }: QuotesScreenProps) {
  const [game, setGame] = useState<Game | null>(null);

  if (!game) {
    return (
      <>
        <SectionBar title="Cotações" back={{ href: ROUTES.reports, label: 'Voltar para relatórios' }} />
        <main>
          <ul aria-label="Jogos" className="px-3 py-2 space-y-2">
            {GAMES.map((item) => (
              <li key={item.label}>
                <button
                  type="button"
                  onClick={() => {
                    setGame(item.game);
                    window.scrollTo(0, 0);
                  }}
                  className="w-full flex items-center justify-between rounded-lg bg-white px-4 py-4 text-left shadow-card active:scale-[0.99] transition-transform"
                >
                  <span className="text-[15px] text-gray-900">{item.label}</span>
                  <ChevronRight className="w-4 h-4 text-gray-300" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </main>
      </>
    );
  }

  const rows = rowsFor(quotes, game);
  const dryBetNote = game === 'tradicional' || game === 'uruguaia';
  const valuePerUnit = formatBrl(100).replace(' ', '');

  const receipt = quotesReceipt({
    sellerId,
    consultedAt: formatDateTimeSeconds(nowIso),
    tableLabel: quotes.tableLabel,
    valuePerUnit,
    dryBetNote,
    rows: rows.map((r) => ({ label: r.label, value: formatBrl(r.prizeCents) })),
  });

  return (
    <ReceiptScreen
      title="Relatórios"
      back={{ onClick: () => setGame(null), label: 'Voltar para cotações' }}
      receipt={receipt}
    >
      <dl className="px-3 py-3 border-b border-gray-200 space-y-1">
        <div className="flex justify-between">
          <dt>Tabela de cotação</dt>
          <dd className="tabular-nums">{quotes.tableLabel}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Valor pra cada</dt>
          <dd className="tabular-nums">{valuePerUnit}</dd>
        </div>
      </dl>

      {isCaixaGame(game) && (
        <p className="px-3 py-3 border-b border-gray-200">
          Concurso da <strong>{CAIXA_GAME_INFO[game].contestName}</strong>: ganha quem marcar as{' '}
          {CAIXA_GAME_INFO[game].drawn} dezenas sorteadas.
        </p>
      )}

      {dryBetNote && (
        <p className="px-3 py-3 border-b border-gray-200">
          Para <strong>Duque GP</strong> e <strong>Terno GP</strong>
          <br />
          valor válido para aposta seca
        </p>
      )}

      <table className="w-full">
        <caption className="sr-only">Cotações {GAME_TITLES[game]}</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b border-gray-200">
              <th scope="row" className="px-3 py-4 text-left font-normal">
                {row.label}
              </th>
              <td className="px-3 py-4 text-right tabular-nums">{formatBrl(row.prizeCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReceiptScreen>
  );
}
