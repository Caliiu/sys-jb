'use client';

import {
  CAIXA_GAME_INFO,
  CAIXA_PLACEMENT,
  type CaixaQuote,
  LOTTERY_LIMITS,
  LOTTERY_MODALITIES,
  type LotteryModality,
  type LotteryPlacement,
  type PublicQuotes,
  caixaPrizeCents,
  findLotteryPlacement,
  lotteryCombinations,
  lotteryMaxWinningCombinations,
  lotteryPossiblePrizeCents,
  lotteryQuoteCents,
  placementsFor,
} from '@sysjb/contracts';
import { Calculator, Star, X } from 'lucide-react';
import Link from 'next/link';
import { useId, useMemo, useState } from 'react';
import { formatBrl, formatCents, parseCurrencyInput } from '@/lib/currency';
import { filterLotteryModalities } from '@/lib/quote-codes';
import { ROUTES } from '@/lib/routes';
import SectionBar from '../section/SectionBar';
import BottomSheet from '../ui/BottomSheet';
import LotteryToolsNav from './LotteryToolsNav';
import { SearchBox } from './PickSteps';
import StepButton, { StepBadge, stepCardClass as cardClass } from './StepButton';

/**
 * Palpite usado na conta: só importa nas invertidas, em que o valor é dividido entre as combinações do
 * palpite; o simulador considera dígitos todos diferentes (1234 = 24 combinações), o caso mais comum. Nos combos,
 * números diferentes (01, 02…), como o palpite exige.
 */
const simulatedGuess = (modality: LotteryModality) =>
  modality.parts > 1
    ? Array.from({ length: modality.parts }, (_, i) => String(i + 1).padStart(2, '0')).join('')
    : '1234567890'.slice(0, modality.digits);

/** Possível prêmio (centavos) de um palpite com o valor informado, pela cotação da banca. */
export function simulatePrize(
  modality: LotteryModality,
  placement: LotteryPlacement,
  amountCents: number,
  quotes: Pick<PublicQuotes, 'traditional'>,
): number {
  return lotteryPossiblePrizeCents(
    modality,
    placement,
    [simulatedGuess(modality)],
    amountCents,
    'total',
    lotteryQuoteCents(modality, quotes),
  );
}

type Picker = 'quote' | 'modality' | 'placement' | null;

/** Opção da lista de modalidades: uma do Tradicional ou um código da Quininha, Seninha ou Super15. */
interface ModalityOption {
  label: string;
  lottery?: LotteryModality;
  caixa?: CaixaQuote;
}

/** Texto comparável da busca: sem acentos, maiúsculo, sem espaços. */
const searchable = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/\s+/g, '');

/** Busca: as do Tradicional pela regra do app (nome ou código); as da Caixa pelo nome ou código (QUI12). */
function filterOptions(options: ModalityOption[], query: string): ModalityOption[] {
  const lottery = new Set(
    filterLotteryModalities(
      options.flatMap((o) => (o.lottery ? [o.lottery] : [])),
      query,
    ),
  );
  const q = searchable(query);
  return options.filter((o) =>
    o.lottery
      ? lottery.has(o.lottery)
      : !q || searchable(o.label).includes(q) || searchable(o.caixa?.code ?? '').startsWith(q),
  );
}

/** Colocação dos jogos da Caixa (o concurso inteiro). */
const CAIXA_PLACEMENT_OPTION = findLotteryPlacement(CAIXA_PLACEMENT)!;

/** Lista de opções numa folha inferior ("Escolha a modalidade" etc.), com X para fechar. */
function OptionsSheet<T>({
  open,
  title,
  options,
  selected,
  label,
  onPick,
  onClose,
  search,
}: {
  open: boolean;
  title: string;
  options: T[];
  selected: T | null;
  label: (option: T) => string;
  onPick: (option: T) => void;
  onClose: () => void;
  /** Busca no topo da lista (a mesma da tela de aposta). */
  search?: { label: string; filter: (options: T[], query: string) => T[] };
}) {
  const titleId = useId();
  const [query, setQuery] = useState('');
  const shown = search ? search.filter(options, query) : options;
  const close = () => {
    setQuery('');
    onClose();
  };
  const pick = (option: T) => {
    setQuery('');
    onPick(option);
  };
  return (
    <BottomSheet open={open} onClose={close} titleId={titleId}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-[17px] font-bold text-gray-900">
          {title}
        </h2>
        <button
          type="button"
          onClick={close}
          aria-label="Fechar"
          className="flex w-8 h-8 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
        >
          <X className="w-5 h-5" aria-hidden />
        </button>
      </div>
      {search && (
        <div className="mt-3">
          <SearchBox label={search.label} value={query} onChange={setQuery} />
        </div>
      )}
      <ul aria-label={title} className="-mx-2 mt-3 max-h-[60vh] space-y-2 overflow-y-auto px-2 pb-1">
        {search && shown.length === 0 && (
          <li className="py-6 text-center text-[14px] text-gray-500">Nada encontrado.</li>
        )}
        {shown.map((option) => {
          const current = option === selected;
          return (
            <li key={label(option)}>
              <button
                type="button"
                aria-pressed={current}
                onClick={() => pick(option)}
                className={`w-full rounded-xl px-4 py-3.5 text-left text-[15px] font-semibold active:scale-[0.99] transition-transform ${
                  current
                    ? 'bg-brand-primary/10 text-brand-primary ring-1 ring-brand-primary'
                    : 'bg-gray-100 text-gray-700'
                }`}
              >
                {label(option)}
              </button>
            </li>
          );
        })}
      </ul>
    </BottomSheet>
  );
}

/**
 * Simulador "Calcular prêmio": cotação da banca → modalidade → posição → valor. O resultado usa as mesmas
 * regras e a mesma tabela da compra de Loterias (@sysjb/contracts), então bate com o "Possível prêmio" do pule. Os
 * códigos da Quininha, Seninha e Super15 (ex.: QUININHA 12D) entram na lista: posição única (o concurso) e prêmio =
 * valor × cotação, quando todas as dezenas sorteadas estão entre as marcadas.
 */
export default function PrizeCalculator({ quotes, fromHome = false }: { quotes: PublicQuotes; fromHome?: boolean }) {
  const options = useMemo<ModalityOption[]>(
    () => [
      ...LOTTERY_MODALITIES.filter((m) => lotteryQuoteCents(m, quotes) > 0).map((m) => ({
        label: m.label,
        lottery: m,
      })),
      ...quotes.caixa.filter((q) => q.prizeCents > 0).map((q) => ({ label: q.label, caixa: q })),
    ],
    [quotes],
  );
  const [option, setOption] = useState<ModalityOption | null>(null);
  const modality = option?.lottery ?? null;
  const caixa = option?.caixa ?? null;
  const [placement, setPlacement] = useState<LotteryPlacement | null>(null);
  const [amountCents, setAmountCents] = useState(0);
  const [picker, setPicker] = useState<Picker>(null);
  const [showResult, setShowResult] = useState(false);
  const resultTitleId = useId();

  const ready = option !== null && placement !== null && amountCents > 0;
  const prizeCents = !ready
    ? 0
    : caixa
      ? caixaPrizeCents(amountCents, caixa.prizeCents)
      : simulatePrize(modality!, placement, amountCents, quotes);
  const inverted = modality?.kind === 'inverted';
  // Mais números (duque/terno com N números): o valor é dividido entre as combinações.
  const combined = modality?.kind === 'combo' && modality.pick !== undefined && modality.parts > modality.pick;

  function pickModality(next: ModalityOption) {
    setOption(next);
    // Combos e jogos da Caixa têm posição fixa; nas outras, a posição anterior continua se ainda valer.
    const allowed = next.lottery ? placementsFor(next.lottery) : [CAIXA_PLACEMENT_OPTION];
    setPlacement((cur) => (allowed.length === 1 ? allowed[0]! : cur && allowed.includes(cur) ? cur : null));
    setPicker(null);
  }

  return (
    <>
      <SectionBar title="Calcular prêmio" back={{ href: fromHome ? ROUTES.home : ROUTES.lotteries, label: 'Fechar' }} />
      <main className="px-3 py-3 pb-28 space-y-3">
        <section className={`${cardClass} flex items-center gap-3 px-4 py-4`}>
          <span className="flex w-12 h-12 shrink-0 items-center justify-center rounded-full bg-brand-primary shadow-card">
            <Calculator className="w-6 h-6 text-white" aria-hidden />
          </span>
          <span>
            <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-gray-500">
              <Calculator className="w-3 h-3 text-brand-primary" aria-hidden />
              Simulador
            </span>
            <span className="block text-[19px] font-bold leading-tight text-gray-900">Quanto você pode ganhar?</span>
          </span>
        </section>

        <StepButton n={1} label="Cotação" value={quotes.tableLabel} onClick={() => setPicker('quote')} />
        <StepButton n={2} label="Modalidade" value={option?.label ?? null} onClick={() => setPicker('modality')} />
        <StepButton
          n={3}
          label="Posição"
          value={placement?.label ?? null}
          disabled={!option}
          onClick={() => setPicker('placement')}
        />

        <label className={`${cardClass} flex items-center gap-3 px-4 py-3.5`}>
          <StepBadge n={4} state={amountCents > 0 ? 'done' : 'pending'} />
          <span className="flex-1 min-w-0">
            <span className="block text-[12px] font-bold uppercase tracking-wide text-gray-500">Valor da aposta</span>
            <input
              inputMode="numeric"
              aria-label="Valor da aposta"
              value={`R$ ${formatCents(amountCents)}`}
              onChange={(event) => {
                const cents = parseCurrencyInput(event.target.value, LOTTERY_LIMITS.maxAmountCents);
                if (cents !== null) setAmountCents(cents);
              }}
              className="w-full bg-transparent text-[16px] font-bold text-gray-900 outline-none tabular-nums"
            />
          </span>
        </label>

        <button
          type="button"
          disabled={!ready}
          onClick={() => setShowResult(true)}
          className="h-14 w-full rounded-xl bg-brand-primary text-[17px] font-bold text-white shadow-card active:scale-[0.99] transition-transform disabled:opacity-50 disabled:shadow-none disabled:active:scale-100"
        >
          Calcular prêmio
        </button>
      </main>

      <LotteryToolsNav active="prize" />

      <OptionsSheet
        open={picker === 'quote'}
        title="Escolha a cotação"
        options={[quotes.tableLabel]}
        selected={quotes.tableLabel}
        label={(table) => table}
        onPick={() => setPicker(null)}
        onClose={() => setPicker(null)}
      />
      <OptionsSheet
        open={picker === 'modality'}
        title="Escolha a modalidade"
        options={options}
        selected={option}
        label={(m) => m.label}
        onPick={pickModality}
        search={{ label: 'Buscar modalidade ou código', filter: filterOptions }}
        onClose={() => setPicker(null)}
      />
      <OptionsSheet
        open={picker === 'placement' && option !== null}
        title="Escolha a posição"
        options={modality ? placementsFor(modality) : caixa ? [CAIXA_PLACEMENT_OPTION] : []}
        selected={placement}
        label={(p) => p.label}
        onPick={(p) => {
          setPlacement(p);
          setPicker(null);
        }}
        onClose={() => setPicker(null)}
      />

      <BottomSheet open={showResult && ready} onClose={() => setShowResult(false)} titleId={resultTitleId}>
        <p
          id={resultTitleId}
          className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-gray-500"
        >
          <Star className="w-3.5 h-3.5 fill-brand-primary text-brand-primary" aria-hidden />
          Possível prêmio
        </p>
        <p className="mt-1 text-brand-primary">
          <span className="text-[18px] font-bold text-gray-500">R$ </span>
          <span className="text-[30px] font-extrabold tabular-nums">{formatCents(prizeCents)}</span>
        </p>
        {inverted && modality && (
          <p className="mt-1 text-[12px] text-gray-500">
            Invertida: palpite com {modality.digits} dígitos diferentes (
            {lotteryCombinations(modality, simulatedGuess(modality))} combinações).
          </p>
        )}
        {caixa && (
          <p className="mt-1 text-[12px] text-gray-500">
            {CAIXA_GAME_INFO[caixa.game].label}: ganha se as {CAIXA_GAME_INFO[caixa.game].drawn} dezenas sorteadas no
            concurso da {CAIXA_GAME_INFO[caixa.game].contestName} estiverem entre as {caixa.size} marcadas.
          </p>
        )}
        {combined && modality && placement && (
          <p className="mt-1 text-[12px] text-gray-500">
            Combinado: {modality.parts} números formam {lotteryCombinations(modality, simulatedGuess(modality))}{' '}
            combinações; o prêmio considera as {lotteryMaxWinningCombinations(modality, placement.positions.length)} que
            podem sair juntas.
          </p>
        )}
        <dl className="mt-4 divide-y divide-gray-100 rounded-xl bg-gray-50 text-[15px]">
          {[
            ['Cotação', quotes.tableLabel],
            ['Modalidade', option?.label ?? ''],
            ['Posição', placement?.label ?? ''],
          ].map(([term, detail]) => (
            <div key={term} className="flex items-center justify-between px-4 py-3">
              <dt className="text-gray-500">{term}</dt>
              <dd className="font-semibold text-gray-900">{detail}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between px-4 py-3">
            <dt className="text-gray-500">Aposta</dt>
            <dd className="font-semibold text-brand-primary tabular-nums">{formatBrl(amountCents)}</dd>
          </div>
        </dl>
        <Link
          href={ROUTES.lotteries}
          className="mt-4 flex h-14 w-full items-center justify-center rounded-xl bg-brand-primary text-[17px] font-bold text-white shadow-card"
        >
          Apostar agora
        </Link>
      </BottomSheet>
    </>
  );
}
