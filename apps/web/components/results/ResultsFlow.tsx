'use client';

import {
  type DrawSchedule,
  type PublicCaixaResult,
  CAIXA_GAME_INFO,
  drawRunsOn,
  type LotteryResultsResponse,
  RESULTS_DAYS_BACK,
  reportDates,
} from '@sysjb/contracts';
import { useRouter } from 'next/navigation';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { loadResultsAction } from '@/app/results-actions';
import { formatCalendarDate, formatDateTimeSeconds } from '@/lib/datetime';
import { drawResults, resultsReceipt } from '@/lib/results-receipt';
import { ROUTES } from '@/lib/routes';
import { weekdayOf } from '@/lib/lotteries';
import SectionBar from '../section/SectionBar';
import { useToast } from '../ui/Toast';
import ResultsDrawsScreen from './ResultsDrawsScreen';
import ResultsScreen from './ResultsScreen';
import ResultsProgress from './ResultsProgress';

/** Resultados consultados de um dia e a hora da consulta (ISO 8601, a do comprovante). */
export interface LoadedResults {
  report: LotteryResultsResponse;
  consultedAt: string;
}

/**
 * Etapa da tela: escolha do dia; extrações do dia (com as marcadas); resultado das marcadas. É também onde a tela abre:
 * na escolha do dia ou, pelo link da notificação "Resultado saiu", direto no resultado.
 */
export type ResultsStep =
  | { step: 'dates' }
  | { step: 'draws'; date: string; selected: string[] }
  | { step: 'result'; date: string; selected: string[]; loaded: LoadedResults };

interface ResultsFlowProps {
  /** Agora (ISO 8601, do servidor): base das datas consultáveis. */
  nowIso: string;
  schedule: DrawSchedule;
  caixaResults?: PublicCaixaResult[];
  /** Vendedor = o próprio jogador (displayId), no comprovante. */
  sellerId: number;
  start: ResultsStep;
}

const UNAVAILABLE = 'Não foi possível consultar os resultados. Tente novamente.';

/**
 * Resultados > Resultado loterias numa rota só (/resultados/loterias), como as outras telas de etapas: dia (hoje e os
 * anteriores) → extrações do dia (a mesma lista agrupada da compra, com favoritas) → número, grupo e bicho de cada
 * prêmio das escolhidas que já têm resultado, com "Compartilhar". O endereço não muda entre as etapas; o "voltar" de
 * cada uma leva à anterior.
 */
export default function ResultsFlow({ nowIso, schedule, caixaResults = [], sellerId, start }: ResultsFlowProps) {
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState<ResultsStep>(start);
  const [busy, setBusy] = useState(false);

  // O link da notificação traz a data e os sorteios; aberto, o endereço volta a ser o da tela.
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  // Cada etapa começa do topo.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [state.step]);

  if (state.step === 'dates') {
    return (
      <>
        <SectionBar title="Data" back={{ href: ROUTES.home, label: 'Voltar ao início' }}>
          <ResultsProgress step={1} />
        </SectionBar>
        <main className="px-4 py-3">
          <ul aria-label="Datas" className="space-y-3">
            {reportDates(nowIso, RESULTS_DAYS_BACK).map((date, index) => (
              <li key={date}>
                <button type="button" onClick={() => setState({ step: 'draws', date, selected: [] })}
                  className="flex w-full items-center gap-3 rounded-xl bg-white p-3 text-left shadow-card">
                  <span className="grid size-9 place-items-center rounded-xl bg-brand-primary/10 text-brand-primary">
                    <CalendarDays className="size-4" aria-hidden />
                  </span>
                  <span className="flex-1">
                    <span className="block text-sm font-semibold">{formatCalendarDate(date)}</span>
                    <span className="block text-xs text-slate-500">{index === 0 ? 'Hoje' : index === 1 ? 'Ontem' : weekdayOf(date)}</span>
                  </span>
                  <ChevronRight className="size-4 text-slate-400" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </main>
      </>
    );
  }

  const { date, selected } = state;
  const caixa = caixaResults.filter((result) => result.drawDate === date).map((result) => ({
    id: `caixa-${result.game}-${result.contest}`,
    name: CAIXA_GAME_INFO[result.game].contestName.toUpperCase(),
    result,
  }));

  if (state.step === 'draws') {
    const showResults = async (ids: string[]) => {
      setBusy(true);
      try {
        const res = ids.every((id) => caixa.some((entry) => entry.id === id))
          ? { ok: true as const, report: { date, results: [] }, consultedAt: new Date().toISOString() }
          : await loadResultsAction(date);
        if (res.ok) {
          setState({
            step: 'result',
            date,
            selected: ids,
            loaded: { report: res.report, consultedAt: res.consultedAt },
          });
        } else if (res.code === 'SESSION_INVALID') {
          router.replace('/login');
        } else {
          toast.show(res.message);
        }
      } catch {
        toast.show(UNAVAILABLE);
      } finally {
        setBusy(false);
      }
    };
    return (
      <ResultsDrawsScreen
        key={date}
        draws={schedule.draws.filter((draw) => drawRunsOn(draw, date, schedule.exceptions))}
        caixa={caixa}
        initialSelected={selected}
        onBack={() => setState({ step: 'dates' })}
        onConfirm={showResults}
        busy={busy}
      />
    );
  }

  const receipt = resultsReceipt({
    date,
    results: drawResults(schedule.draws, selected, state.loaded.report.results),
    caixa: caixa.filter(({ id }) => selected.includes(id)).map(({ result }) => result),
    sellerId,
    consultedAt: formatDateTimeSeconds(state.loaded.consultedAt),
  });
  return (
    <div className="flex flex-1 flex-col">
      <ResultsScreen
        back={{ onClick: () => setState({ step: 'draws', date, selected }), label: 'Voltar para as loterias' }}
        receipt={receipt}
      />
    </div>
  );
}
