'use client';

import { groupDraws, type PublicDraw } from '@sysjb/contracts';
import { Star, X } from 'lucide-react';
import { useState } from 'react';
import { useLocalStorageItem } from '@/hooks/useLocalStorageItem';
import DrawGroupsPicker from '../lotteries/DrawGroupsPicker';
import SectionBar from '../section/SectionBar';
import ResultsProgress from './ResultsProgress';

interface ResultsDrawsScreenProps {
  /** Sorteios da banca que correm no dia, na ordem do cadastro. */
  draws: PublicDraw[];
  caixa?: { id: string; name: string }[];
  /** Ids já marcados (ao voltar do resultado). */
  initialSelected: string[];
  /** Volta para a escolha do dia. */
  onBack: () => void;
  /** Avançar: os ids marcados, na ordem do cadastro. */
  onConfirm: (ids: string[]) => void;
  /** Consultando o resultado: o botão fica desabilitado. */
  busy?: boolean;
}

/**
 * Resultados > Resultado loterias > data: escolha das extrações (a mesma lista agrupada da compra, com as
 * favoritas no topo). Avançar pede o resultado das marcadas, na ordem do cadastro.
 */
export default function ResultsDrawsScreen({
  draws,
  caixa = [],
  initialSelected,
  onBack,
  onConfirm,
  busy = false,
}: ResultsDrawsScreenProps) {
  const options = [...draws, ...caixa.map((draw) => ({ ...draw, group: 'LOTERIAS CAIXA' }))];
  const [selected, setSelected] = useState(() => initialSelected.filter((id) => options.some((d) => d.id === id)));
  const groups = groupDraws(options);
  const favoritesHint = useLocalStorageItem('sysjb:results:favorite-draws-hint-dismissed');
  const [hintDismissed, setHintDismissed] = useState(false);

  const next = () => {
    if (busy) return;
    const ids = options.filter((d) => selected.includes(d.id)).map((d) => d.id);
    if (ids.length > 0) onConfirm(ids);
  };

  return (
    <>
      <SectionBar title="Loterias" back={{ onClick: onBack, label: 'Voltar para as datas' }}>
        <ResultsProgress step={2} />
      </SectionBar>
      <main className="px-4 py-3 pb-36">
        {groups.length > 0 && !hintDismissed && !favoritesHint.raw && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-brand-primary/25 bg-brand-primary/10 p-2 text-xs text-gray-600">
            <Star className="size-5 shrink-0 fill-brand-primary text-brand-primary" aria-hidden />
            <p className="flex-1">Toque na estrela para favoritar e deixar a loteria no topo.</p>
            <button type="button" aria-label="Fechar dica de favoritos"
              className="grid size-7 shrink-0 place-items-center rounded-full bg-white"
              onClick={() => {
                setHintDismissed(true);
                favoritesHint.write('1');
              }}>
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )}
        {groups.length === 0 ? (
          <p className="py-10 text-center text-[14px] text-gray-500">Não há loterias neste dia.</p>
        ) : (
          <DrawGroupsPicker groups={groups} selected={selected} onChange={setSelected} keyOf={(d) => d.id} multipleOpen />
        )}
      </main>
      <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-[480px] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="space-y-3 rounded-2xl bg-white p-3 shadow-card">
          <p className="flex justify-between text-sm text-slate-600" aria-live="polite">
            Loterias selecionadas <strong className="text-slate-900">{selected.length}</strong>
          </p>
          <button type="button" onClick={next} disabled={selected.length === 0 || busy}
            className="h-12 w-full rounded-xl bg-brand-button font-bold text-white disabled:opacity-50">
            {busy ? 'Consultando…' : selected.length > 0 ? 'Avançar' : 'Selecione uma loteria'}
          </button>
        </div>
      </div>
    </>
  );
}
