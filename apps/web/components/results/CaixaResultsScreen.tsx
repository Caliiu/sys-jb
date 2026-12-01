'use client';

import {
  CAIXA_GAME_INFO,
  CAIXA_GAMES,
  type CaixaGame,
  type CaixaResultsResponse,
  caixaContestLabel,
} from '@sysjb/contracts';
import { useState } from 'react';
import { formatCalendarDate } from '@/lib/datetime';
import { ROUTES } from '@/lib/routes';
import SectionBar from '../section/SectionBar';

const cardClass = 'rounded-xl bg-white shadow-card';

/**
 * Resultados > Concursos da Caixa: as dezenas sorteadas dos últimos concursos da Quina (Quininha), Mega-Sena
 * (Seninha) e Lotofácil (Super15), um jogo por vez. É a tela que a notificação "Resultado saiu" desses jogos abre.
 */
export default function CaixaResultsScreen({ report }: { report: CaixaResultsResponse }) {
  const [game, setGame] = useState<CaixaGame>('quininha');
  const results = report.results.filter((r) => r.game === game);
  const info = CAIXA_GAME_INFO[game];

  return (
    <>
      <SectionBar title="Concursos Caixa" back={{ href: ROUTES.results, label: 'Voltar para resultados' }} />
      <main className="px-3 py-3 pb-24 space-y-3">
        <div role="tablist" aria-label="Jogos" className="grid grid-cols-3 gap-2">
          {CAIXA_GAMES.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === game}
              onClick={() => setGame(id)}
              className={`rounded-xl px-2 py-2.5 text-[14px] font-bold ${
                id === game ? 'bg-brand-primary text-white' : 'bg-white text-gray-700 shadow-card'
              }`}
            >
              {CAIXA_GAME_INFO[id].label}
            </button>
          ))}
        </div>
        <p className="px-1 text-[13px] text-gray-500">
          {info.label} vale o concurso da {info.contestName}: ganha quem marcou as {info.drawn} dezenas sorteadas.
        </p>
        <ul aria-label={`Resultados ${info.label}`} className="space-y-2">
          {results.map((result) => (
            <li key={result.contest} className={`${cardClass} px-4 py-3`}>
              <p className="flex justify-between text-[14px]">
                <span className="font-bold text-gray-900">{caixaContestLabel(result.contest)}</span>
                <span className="text-gray-500 tabular-nums">{formatCalendarDate(result.drawDate)}</span>
              </p>
              <ul aria-label="Dezenas sorteadas" className="mt-2 flex flex-wrap gap-1.5">
                {result.numbers.map((n) => (
                  <li
                    key={n}
                    className="flex w-9 h-9 items-center justify-center rounded-full bg-brand-primary text-[14px] font-bold text-white tabular-nums"
                  >
                    {n}
                  </li>
                ))}
              </ul>
            </li>
          ))}
          {results.length === 0 && (
            <li className="py-8 text-center text-[14px] text-gray-500">Nenhum resultado disponível ainda.</li>
          )}
        </ul>
      </main>
    </>
  );
}
