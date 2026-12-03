'use client';

import {
  type CaixaContestsResponse,
  type CaixaGame,
  LOTTERY_GAME_DRAWS,
  LOTTERY_GAME_LABELS,
  LOTTERY_LIMITS,
  GIFT_MILHAR_LABEL,
  type LotteryDrawSelection,
  type LotteryGame,
  type LotteryModality,
  type LotteryPlacement,
  type LotterySplit,
  type DrawSchedule,
  type PlaceLotteryTicketsResponse,
  type PublicQuotes,
  type PublicDepositBonusOffers,
  type PublicWallet,
  drawsOn,
  findLotteryPlacement,
  formatGuess,
  isCaixaGame,
  isDrawOpenOn,
  lotteryGameType,
  lotteryQuoteCents,
  placementsFor,
  valendoGuesses,
  valendoOptions,
} from '@sysjb/contracts';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useRef, useState } from 'react';
import { placeLotteryTicketsAction } from '@/app/lottery-actions';
import { formatBrl } from '@/lib/currency';
import { splitLabel } from '@/lib/report-receipts';
import {
  type CartItem,
  type LotteryDay,
  cartLines,
  cartLineCount,
  centena3xQuote,
  isCentena3x,
  cartTotal,
  drawKey,
  itemPossiblePrize,
  itemTotal,
  lotteryDays,
  weekdayOf,
} from '@/lib/lotteries';
import { useServerNow } from '@/hooks/useServerNow';
import { useSettings } from '@/hooks/useSettings';
import { ROUTES } from '@/lib/routes';
import { MAX_RECHARGE_CENTS, MIN_RECHARGE_CENTS, type PixCharge } from '@/lib/recharge';
import BalancePill from '../fazendinha/BalancePill';
import RechargeForm from '../recharge/RechargeForm';
import PaymentDetails from '../recharge/PaymentDetails';
import CaixaFlow from './CaixaFlow';
import ErrorDialog from '../fazendinha/ErrorDialog';
import SectionBar from '../section/SectionBar';
import { useToast } from '../ui/Toast';
import CartStep from './CartStep';
import DrawsStep from './DrawsStep';
import { AmountStep, FooterButton, GuessesStep, PalpitaoStep } from './EntrySteps';
import LotteryBar from './LotteryBar';
import LotteryReceipt from './LotteryReceipt';
import { DateStep, ModalityStep, PlacementStep, SummaryCard, TypeStep } from './PickSteps';
import RepeatPuleFlow from './RepeatPuleFlow';
import SuccessDialog from './SuccessDialog';
import TicketCard from './TicketCard';
import { randomUuid } from '@/lib/uuid';
import BottomSheet from '../ui/BottomSheet';

type Step =
  | 'type'
  | 'date'
  | 'modality'
  | 'placement'
  | 'guesses'
  | 'amount'
  | 'draws'
  | 'cart'
  | 'review'
  | 'receipt'
  | 'repeat'
  | 'caixa';

const STEPS: Record<Exclude<Step, 'review' | 'receipt' | 'repeat' | 'caixa'>, { n: number; title: string }> = {
  type: { n: 1, title: 'Nova aposta' },
  date: { n: 2, title: 'Data' },
  modality: { n: 3, title: 'Modalidade' },
  placement: { n: 4, title: 'Colocação' },
  guesses: { n: 5, title: 'Palpites' },
  amount: { n: 6, title: 'Valor' },
  cart: { n: 7, title: 'Carrinho' },
  draws: { n: 8, title: 'Loterias' },
};

interface Draft {
  valendos?: CartItem['valendos'];
  modality: LotteryModality | null;
  placement: LotteryPlacement | null;
  guesses: string[];
  amountCents: number;
  split: LotterySplit;
}

const EMPTY_DRAFT: Draft = { modality: null, placement: null, guesses: [], amountCents: 0, split: 'total' };

interface LotteriesScreenProps {
  userId: string;
  nowIso: string;
  wallet: PublicWallet;
  quotes: PublicQuotes;
  /** Cadastro de sorteios da banca. */
  schedule: DrawSchedule;
  /** Vendedor = o próprio jogador (displayId), no resumo e no cabeçalho. */
  sellerId: number;
  /** Nome do jogador, no cabeçalho ("Olá, …"). */
  userName: string;
  userDocument: string;
  rechargeBonus?: PublicDepositBonusOffers | null;
  /** Concursos à venda da Quininha, Seninha e Super15; null = não foi possível consultar (os três avisam). */
  caixaContests: CaixaContestsResponse | null;
}

/**
 * Loterias (Tradicional 1/7 e 1/10) numa rota só: Nova aposta → Data → Modalidade → Colocação → Palpites → Valor →
 * Carrinho → Loterias → Finalizar, e o recibo. "Mais apostas" volta à Modalidade mantendo data e loterias. O jogo
 * escolhido na primeira etapa define as colocações e as loterias (sorteios marcados para ele no cadastro).
 * "Repetir pule" (primeira tela) abre o próprio fluxo (RepeatPuleFlow) na mesma rota; Quininha, Seninha e Super15
 * (concursos da Caixa), o deles (CaixaFlow).
 */
export default function LotteriesScreen({
  userId,
  nowIso,
  wallet: initialWallet,
  quotes,
  schedule,
  sellerId,
  userName,
  userDocument,
  rechargeBonus,
  caixaContests,
}: LotteriesScreenProps) {
  const router = useRouter();
  const toast = useToast();
  const { settings } = useSettings(userId);
  // Horário do servidor, avançando com a página aberta (lista de loterias e o "Hoje" depois da meia-noite).
  const { now, clock, refresh } = useServerNow(nowIso);
  const [game, setGame] = useState<LotteryGame>('tradicional');
  const [caixaGame, setCaixaGame] = useState<CaixaGame | null>(null);
  const gameType = lotteryGameType(game);
  const days = useMemo(() => lotteryDays(now, schedule, LOTTERY_GAME_DRAWS[game]), [now, schedule, game]);
  const [step, setStep] = useState<Step>('type');
  const [selectedDays, setSelectedDays] = useState<LotteryDay[]>([]);
  const [drawDayIndex, setDrawDayIndex] = useState(0);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [valendo, setValendo] = useState<{ parent: number; child?: number } | null>(null);
  const addingValendo = valendo !== null;
  const [items, setItems] = useState<CartItem[]>([]);
  const giftTitle = useId();
  const [giftGuess, setGiftGuess] = useState<string | null>(null);
  const [giftDraft, setGiftDraft] = useState('');
  const [giftOpen, setGiftOpen] = useState(false);
  const [drawsByDate, setDrawsByDate] = useState<Record<string, string[]>>({});
  const [wallet, setWallet] = useState(initialWallet);
  const [rechargeShortfall, setRechargeShortfall] = useState<number | null>(null);
  const [rechargeCharge, setRechargeCharge] = useState<PixCharge | null>(null);
  const rechargeTitleId = useId();
  const [receipt, setReceipt] = useState<PlaceLotteryTicketsResponse | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; afterClose?: () => void } | null>(null);
  // Uma chave por carrinho: reenviar o mesmo (ex.: após falha de rede) nunca compra duas vezes.
  const purchaseKey = useRef<string | null>(null);

  // Cotação recarregada (ex.: mudou no meio da compra): as apostas passam a usar a nova; desligadas saem.
  // Ajuste durante a renderização (padrão do React para "estado derivado de uma prop que mudou").
  const [quotesSeen, setQuotesSeen] = useState(quotes);
  if (quotesSeen !== quotes) {
    setQuotesSeen(quotes);
    setItems((current) =>
      current
        .map((item) => {
          const quoteCents = isCentena3x(item.modality)
            ? centena3xQuote(quotes)
            : lotteryQuoteCents(item.modality, quotes);
          return { ...item, quoteCents, valendos: item.valendos?.map((child) => ({ ...child, quoteCents })) };
        })
        .filter((item) => item.quoteCents > 0),
    );
  }

  const drawGame = LOTTERY_GAME_DRAWS[game];
  const drawDay = selectedDays[drawDayIndex];
  const availableDates = new Set(
    days
      .filter(({ date }) => drawsOn(schedule, date, drawGame).some((draw) => isDrawOpenOn(now, date, draw.closesAt)))
      .map(({ date }) => date),
  );
  const activeDates = selectedDays.filter(({ date }) => availableDates.has(date));

  const go = (next: Step) => {
    if (next === 'draws' || next === 'date') refresh();
    setStep(next);
    window.scrollTo(0, 0);
  };

  function showDraws(index: number) {
    setDrawDayIndex(index);
    go('draws');
  }

  function openSelection(date: string, at: string) {
    const openKeys = new Set(
      drawsOn(schedule, date, drawGame)
        .filter((draw) => isDrawOpenOn(at, date, draw.closesAt))
        .map(drawKey),
    );
    return (drawsByDate[date] ?? []).filter((key) => openKeys.has(key));
  }

  const changeCart =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      purchaseKey.current = null;
      setter(value);
    };

  const selections: LotteryDrawSelection[] = selectedDays.map(({ date }) => {
    const keys = drawsByDate[date] ?? [];
    return {
      drawDate: date,
      draws: drawsOn(schedule, date, drawGame)
        .filter((draw) => keys.includes(drawKey(draw)))
        .map(({ name, hour }) => ({ name, hour })),
    };
  });
  const drawCount = selections.reduce((sum, { draws }) => sum + draws.length, 0);
  const lines = cartLines(items, quotes);
  const subtotal = lines.reduce((sum, item) => sum + itemTotal(item), 0);
  const gift = quotes.giftMilhar;
  const canChooseGift = Boolean(gift && subtotal >= gift.minPuleCents && lines.length > 0);
  if (!canChooseGift && giftGuess !== null && step === 'cart') setGiftGuess(null);
  const selectedGift = canChooseGift ? giftGuess : null;
  const valendoParent = valendo ? items[valendo.parent] : undefined;
  const valendoChild = valendo?.child === undefined ? undefined : valendoParent?.valendos?.[valendo.child];
  const valendoModality = (valendoParent ?? items.at(-1))?.modality.id;
  const availableValendos = valendoOptions(valendoModality ?? '')
    .filter(({ guessRule }) => guessRule !== null)
    .map(({ modality }) => modality);
  const canAddValendo = availableValendos.length > 0 && lines.length < LOTTERY_LIMITS.maxItems;
  const total = cartTotal(items, drawCount);
  const availableForLottery = wallet.balanceJb + wallet.prizesJb + wallet.bonusJb;
  const shortfall = Math.max(0, total - availableForLottery);
  const closeRecharge = () => {
    setRechargeShortfall(null);
    setRechargeCharge(null);
  };
  const canFinalize = items.length > 0 && selections.length > 0 && selections.every(({ draws }) => draws.length > 0);
  const dayLabel =
    selectedDays.length > 1
      ? `${selectedDays.length} datas`
      : selectedDays[0]
        ? `${weekdayOf(selectedDays[0].date)} ${selectedDays[0].label}`
        : '';
  const onlyDay = selectedDays.length === 1 ? selectedDays[0] : undefined;

  function reset() {
    setGiftGuess(null);
    setValendo(null);
    setSelectedDays([]);
    setDraft(EMPTY_DRAFT);
    setItems([]);
    setDrawsByDate({});
    setReceipt(null);
    purchaseKey.current = null;
    go('type');
  }

  function startQuickBet() {
    setGiftGuess(null);
    const current = clock();
    const previousDates = new Set(selectedDays.map(({ date }) => date));
    const reusableDays = lotteryDays(current, schedule, drawGame).filter(
      ({ date }) =>
        previousDates.has(date) &&
        drawsOn(schedule, date, drawGame).some((draw) => isDrawOpenOn(current, date, draw.closesAt)),
    );
    const reusable = Object.fromEntries(reusableDays.map(({ date }) => [date, openSelection(date, current)]));

    setSelectedDays(reusableDays);
    setDraft(EMPTY_DRAFT);
    setItems([]);
    setDrawsByDate(reusable);
    setReceipt(null);
    purchaseKey.current = null;

    if (reusableDays.length === 0) {
      toast.show('As extrações das datas anteriores já fecharam. Escolha outra data.');
      return go('date');
    }
    if (Object.values(reusable).reduce((sum, keys) => sum + keys.length, 0) < drawCount) {
      toast.show('As extrações encerradas foram retiradas da seleção.');
    }
    go('modality');
  }

  function toggleDay(day: LotteryDay) {
    if (selectedDays.some(({ date }) => date === day.date)) {
      setSelectedDays(selectedDays.filter(({ date }) => date !== day.date));
      setDrawsByDate({ ...drawsByDate, [day.date]: [] });
    } else {
      setSelectedDays([...selectedDays, day].sort((a, b) => a.date.localeCompare(b.date)));
    }
    purchaseKey.current = null;
  }

  function nextDrawDay(keys: string[]) {
    if (!drawDay || items.length === 0) return go('cart');
    if (!allowsDrawSelection(drawDay.date, keys)) {
      toast.show(`Selecione até ${LOTTERY_LIMITS.maxDraws} extrações por compra.`);
      return;
    }
    setDrawsByDate({ ...drawsByDate, [drawDay.date]: keys });
    if (drawDayIndex + 1 < selectedDays.length) return showDraws(drawDayIndex + 1);
    go('review');
  }

  function allowsDrawSelection(date: string, keys: string[]) {
    const otherKeys = selections.filter(({ drawDate }) => drawDate !== date).flatMap(({ draws }) => draws.map(drawKey));
    return new Set([...otherKeys, ...keys]).size <= LOTTERY_LIMITS.maxDraws;
  }

  function addDraftToCart() {
    if (!draft.modality || !draft.placement) return;
    if (isCentena3x(draft.modality)) {
      const minimum = 3 * (draft.split === 'total' ? draft.guesses.length : 1);
      if (draft.amountCents < minimum) {
        toast.show(`O valor mínimo da Centena 3X é ${formatBrl(minimum)}.`);
        return;
      }
      if (cartLineCount(items) + 3 > LOTTERY_LIMITS.maxItems) {
        toast.show('A Centena 3X precisa de três espaços no carrinho.');
        return;
      }
    }
    if (draft.valendos?.some((child) => child.split === 'total' && child.amountCents < draft.guesses.length)) {
      toast.show('O valor de um Valendo é insuficiente para a quantidade de palpites.');
      return;
    }
    purchaseKey.current = null;
    const item = {
      modality: draft.modality,
      placement: draft.placement,
      guesses: draft.guesses,
      amountCents: draft.amountCents,
      split: draft.split,
      quoteCents: isCentena3x(draft.modality) ? centena3xQuote(quotes) : lotteryQuoteCents(draft.modality, quotes),
    };
    if (valendo) {
      if (!valendoParent || (valendo.child === undefined && !canAddValendo)) return;
      const children = valendoParent.valendos ?? [];
      const valendos =
        valendo.child === undefined
          ? [...children, item]
          : children.map((child, index) => (index === valendo.child ? item : child));
      setItems(items.map((current, index) => (index === valendo.parent ? { ...current, valendos } : current)));
    } else {
      setItems([...items, { ...item, valendos: draft.valendos }]);
    }
    setValendo(null);
    setDraft(EMPTY_DRAFT);
    go('cart');
  }

  /** Volta do Carrinho: a última aposta sai da lista e reabre no Valor com o rascunho preenchido. */
  function reopenLastItem() {
    const last = items.at(-1);
    if (!last) return go('modality');
    purchaseKey.current = null;
    setItems(items.slice(0, -1));
    setDraft({
      modality: last.modality,
      placement: last.placement,
      guesses: last.guesses,
      amountCents: last.amountCents,
      split: last.split,
      valendos: last.valendos,
    });
    go('amount');
  }

  async function finalize() {
    if (pending || !canFinalize) return;
    const current = clock();
    const refreshed = selectedDays.map(({ date }) => openSelection(date, current));
    const expired = selectedDays.findIndex(({ date }, index) => refreshed[index]?.length !== drawsByDate[date]?.length);
    if (expired !== -1) {
      setDrawsByDate(Object.fromEntries(selectedDays.map(({ date }, index) => [date, refreshed[index] ?? []])));
      return setError({
        message: 'Uma das loterias escolhidas já encerrou. Escolha outra.',
        afterClose: () => showDraws(expired),
      });
    }
    purchaseKey.current ??= randomUuid();
    setPending(true);
    try {
      const result = await placeLotteryTicketsAction({
        idempotencyKey: purchaseKey.current,
        giftGuess: selectedGift,
        game,
        ...(selections.length === 1 ? selections[0]! : { selections }),
        items: lines.map((item) => ({
          ...(item.parentPosition ? { parentPosition: item.parentPosition } : {}),
          modality: item.modality.id,
          placement: item.placement.id,
          guesses: item.guesses,
          amountCents: item.amountCents,
          split: item.split,
          quoteCents: item.quoteCents,
        })),
      });
      if (result.ok) {
        setReceipt(result.data);
        setWallet(result.data.wallet);
        setShowSuccess(true);
        go('receipt');
        return;
      }
      if (result.code === 'SESSION_INVALID') return router.replace('/login');
      const afterClose =
        result.code === 'QUOTE_CHANGED'
          ? () => {
              purchaseKey.current = null;
              router.refresh();
              go('cart');
            }
          : result.code === 'DRAW_CLOSED'
            ? () => showDraws(0)
            : undefined;
      setError({ message: result.message, afterClose });
    } catch {
      setError({ message: 'Não foi possível concluir a aposta. Tente novamente.' });
    } finally {
      setPending(false);
    }
  }

  const errorDialog = (
    <ErrorDialog
      message={error?.message ?? null}
      onClose={() => {
        error?.afterClose?.();
        setError(null);
      }}
    />
  );

  // ---------------- Quininha, Seninha e Super15 ----------------
  if (step === 'caixa' && caixaGame) {
    return (
      <CaixaFlow
        // Outro jogo recomeça o volante e o carrinho.
        key={caixaGame}
        game={caixaGame}
        sellerId={sellerId}
        userName={userName}
        contest={caixaContests?.contests.find((c) => c.game === caixaGame) ?? null}
        quotes={quotes}
        wallet={wallet}
        onWallet={setWallet}
        clock={clock}
        onExit={() => go('type')}
      />
    );
  }

  // ---------------- Repetir pule ----------------
  if (step === 'repeat') {
    return (
      <RepeatPuleFlow
        now={now}
        clock={clock}
        refresh={refresh}
        days={days}
        schedule={schedule}
        wallet={wallet}
        onWallet={setWallet}
        userName={userName}
        sellerId={sellerId}
        onExit={() => go('type')}
      />
    );
  }

  // ---------------- Recibo ----------------
  if (step === 'receipt' && receipt) {
    return (
      <LotteryReceipt
        receipt={receipt}
        wallet={wallet}
        exitLabel="Nova aposta"
        onExit={reset}
        onQuickBet={settings.quickBet ? startQuickBet : undefined}
      >
        <SuccessDialog open={showSuccess} onClose={() => setShowSuccess(false)} />
      </LotteryReceipt>
    );
  }

  // ---------------- Finalizar (resumo) ----------------
  if (step === 'review' && selectedDays.length > 0) {
    return (
      <>
        <SectionBar
          title="Finalizar"
          back={{ onClick: () => go('draws'), label: 'Voltar à seleção de loterias' }}
          trailing={<BalancePill wallet={wallet} />}
        />
        <main className="px-2 py-3 pb-44 space-y-3">
          {selections.map(({ drawDate, draws }, index) => (
            <section key={drawDate} aria-label={`Apostas de ${selectedDays[index]?.label}`} className="space-y-3">
              {selections.length > 1 && <h2 className="px-2 font-bold">{selectedDays[index]?.label}</h2>}
              {draws.map((draw) => (
                <TicketCard
                  key={drawKey(draw)}
                  heading="RESUMO DA APOSTA"
                  sellerId={sellerId}
                  stampIso={nowIso}
                  drawDate={drawDate}
                  quoteTable={quotes.tableLabel}
                  gameLabel={LOTTERY_GAME_LABELS[game]}
                  lottery={draw.name}
                  items={[
                    ...lines.map((item) => ({
                      title: `${item.parentPosition ? 'Valendo · ' : ''}${item.modality.label} ${item.placement.label}`,
                      guesses: item.parentPosition ? [] : item.guesses.map((g) => formatGuess(item.modality, g)),
                      amountCents: item.amountCents,
                      splitLabel: splitLabel(item.split),
                      possiblePrizeCents: item.parentPosition ? undefined : itemPossiblePrize(item),
                    })),
                    ...(selectedGift && gift
                      ? [
                          {
                            title: `${GIFT_MILHAR_LABEL} ${findLotteryPlacement(gift.placement)?.label ?? ''}`.trim(),
                            guesses: [selectedGift],
                            amountCents: 0,
                            splitLabel: 'BRINDE',
                          },
                        ]
                      : []),
                  ]}
                  totalCents={subtotal}
                />
              ))}
              {selections.length > 1 && (
                <p className="px-2 font-semibold">Subtotal do dia: {formatBrl(subtotal * draws.length)}</p>
              )}
            </section>
          ))}
          {drawCount > 1 && (
            <section
              aria-label="Total a pagar"
              className="rounded-xl bg-white px-4 py-3 text-[15px] font-bold shadow-card"
            >
              Total a pagar ({drawCount} loterias): {formatBrl(total)}
            </section>
          )}
        </main>
        <div className="fixed bottom-0 left-0 right-0 z-20 mx-auto max-w-[480px] space-y-2 bg-[#F4F6F6] px-2 pt-3 pb-3">
          <button
            type="button"
            onClick={() => go('cart')}
            className="h-14 w-full rounded-xl bg-brand-buttonOrange text-[16px] font-bold text-white"
          >
            Voltar as apostas
          </button>
          <button
            type="button"
            onClick={finalize}
            disabled={pending || !canFinalize}
            className="h-14 w-full rounded-xl bg-brand-primary text-[16px] font-bold text-white disabled:opacity-60"
          >
            {pending ? 'Aguarde…' : 'Finalizar'}
          </button>
        </div>
        {errorDialog}
      </>
    );
  }

  // ---------------- Etapas com barra de progresso ----------------
  const current = STEPS[step as keyof typeof STEPS] ?? STEPS.type;
  /** Voltar da barra: a etapa anterior na ordem do fluxo. */
  const back = () => {
    switch (step) {
      case 'date':
        return go('type');
      case 'modality':
        setValendo(null);
        return go(items.length > 0 ? 'cart' : 'date');
      case 'placement':
        return go('modality');
      case 'guesses':
        // Combos pulam a colocação (fixa) na ida; a volta também.
        return go(draft.modality && placementsFor(draft.modality, game).length === 1 ? 'modality' : 'placement');
      case 'amount':
        if (addingValendo) return go('placement');
        return go('guesses');
      case 'draws':
        return drawDayIndex > 0 ? showDraws(drawDayIndex - 1) : go('cart');
      case 'cart':
        return reopenLastItem();
      default:
        return router.push(ROUTES.home);
    }
  };
  const summary = (
    <SummaryCard
      title={[
        gameType.label,
        draft.modality && draft.modality.label.charAt(0) + draft.modality.label.slice(1).toLowerCase(),
      ]
        .filter(Boolean)
        .join(' · ')}
      subtitle={
        step === 'guesses' || step === 'amount'
          ? `${draft.placement?.label ?? ''} · ${onlyDay ? weekdayOf(onlyDay.date) : dayLabel} · ${draft.guesses.length} palpite${draft.guesses.length === 1 ? '' : 's'}`
          : onlyDay
            ? `${onlyDay.label} · ${weekdayOf(onlyDay.date)}`
            : dayLabel || gameType.description
      }
      step={current.n}
    />
  );

  return (
    <>
      <LotteryBar
        title={current.title}
        back={step === 'type' ? { href: ROUTES.home, label: 'Voltar ao início' } : { onClick: back, label: 'Voltar' }}
        wallet={wallet}
        userName={userName}
        displayId={sellerId}
        step={current.n}
      />
      {step === 'type' && (
        <TypeStep
          onPick={(picked) => {
            if (isCaixaGame(picked)) {
              setCaixaGame(picked);
              return go('caixa');
            }
            // Outro jogo: carrinho, data e loterias recomeçam (as colocações e os sorteios mudam).
            if (picked !== game) {
              setGame(picked);
              setSelectedDays([]);
              setDraft(EMPTY_DRAFT);
              setItems([]);
              setGiftGuess(null);
              setDrawsByDate({});
              purchaseKey.current = null;
            }
            go('date');
          }}
          onRepeat={() => go('repeat')}
          onComingSoon={(label) => toast.comingSoon(label)}
        />
      )}
      {step === 'date' && (
        <>
          <div className="px-3 pt-3">
            <SummaryCard title={gameType.label} subtitle={gameType.description} step={2} />
          </div>
          <DateStep
            days={days}
            selected={activeDates.map(({ date }) => date)}
            unavailable={new Set(days.filter(({ date }) => !availableDates.has(date)).map(({ date }) => date))}
            onPick={toggleDay}
          />
          <FooterButton
            label="Avançar"
            disabled={activeDates.length === 0}
            onClick={() => {
              setSelectedDays(activeDates);
              go(items.length > 0 ? 'cart' : 'modality');
            }}
          />
        </>
      )}
      {step === 'modality' && (
        <ModalityStep
          game={game}
          quotes={quotes}
          footer={summary}
          only={addingValendo ? availableValendos : undefined}
          onPick={(modality) => {
            const placements = placementsFor(modality, game);
            setDraft({
              ...EMPTY_DRAFT,
              modality,
              placement: placements.length === 1 ? placements[0]! : null,
              guesses: valendoParent
                ? (valendoGuesses(valendoParent.modality.id, modality.id, valendoParent.guesses) ?? [])
                : [],
              amountCents: valendoChild?.amountCents ?? 0,
              split: valendoChild?.split ?? EMPTY_DRAFT.split,
            });
            go(placements.length === 1 ? (addingValendo ? 'amount' : 'guesses') : 'placement');
          }}
        />
      )}
      {step === 'placement' && draft.modality && (
        <PlacementStep
          placements={placementsFor(draft.modality, game)}
          footer={summary}
          onPick={(placement) => {
            setDraft((d) => ({ ...d, placement }));
            go(addingValendo ? 'amount' : 'guesses');
          }}
        />
      )}
      {step === 'guesses' && draft.modality?.id === 'palpitao' && (
        <PalpitaoStep
          guess={draft.guesses[0]}
          summary={summary}
          onNext={(guess) => {
            setDraft((current) => ({ ...current, guesses: [guess] }));
            go('amount');
          }}
        />
      )}
      {step === 'guesses' && draft.modality && draft.modality.id !== 'palpitao' && (
        <GuessesStep
          modality={draft.modality}
          guesses={draft.guesses}
          onChange={(guesses) => setDraft((d) => ({ ...d, guesses }))}
          onNext={() => go('amount')}
          summary={summary}
        />
      )}
      {step === 'amount' && (
        <AmountStep
          amountCents={draft.amountCents}
          split={draft.split}
          guesses={draft.guesses.length}
          maxCents={LOTTERY_LIMITS.maxAmountCents}
          onAmount={(amountCents) => setDraft((d) => ({ ...d, amountCents }))}
          onSplit={(split) => setDraft((d) => ({ ...d, split }))}
          onNext={addDraftToCart}
          summary={summary}
        />
      )}
      {step === 'draws' && drawDay && (
        <>
          <div className="flex items-center justify-between gap-2 px-3 pt-3">
            <p className="font-semibold">
              {drawDay.label}
              {selectedDays.length > 1 && ` · Data ${drawDayIndex + 1} de ${selectedDays.length}`}
            </p>
            <button type="button" onClick={() => go('date')} className="text-sm font-semibold text-brand-primary">
              Alterar datas
            </button>
          </div>
          <DrawsStep
            key={drawDay.date}
            nowIso={now}
            schedule={schedule}
            drawDate={drawDay.date}
            game={drawGame}
            selected={drawsByDate[drawDay.date] ?? []}
            onChange={(keys) => {
              if (!allowsDrawSelection(drawDay.date, keys)) {
                toast.show(`Selecione até ${LOTTERY_LIMITS.maxDraws} extrações diferentes por compra.`);
                return;
              }
              changeCart(setDrawsByDate)({ ...drawsByDate, [drawDay.date]: keys });
            }}
            onNext={nextDrawDay}
          />
        </>
      )}
      {step === 'cart' && (
        <CartStep
          items={items}
          draws={drawCount}
          dayLabel={dayLabel}
          giftGuess={selectedGift}
          onRemoveGift={() => {
            purchaseKey.current = null;
            setGiftGuess(null);
          }}
          total={total}
          onRecharge={shortfall > 0 ? () => setRechargeShortfall(shortfall) : undefined}
          onUpdate={(index, next) => changeCart(setItems)(items.map((it, i) => (i === index ? next : it)))}
          onRemove={(index) => {
            const next = items.filter((_, i) => i !== index);
            changeCart(setItems)(next);
            if (next.length === 0) {
              setGiftGuess(null);
              go('modality');
            }
          }}
          onMore={() => {
            setDraft(EMPTY_DRAFT);
            go('modality');
          }}
          onEditValendo={(parent, child) => {
            setValendo({ parent, child });
            setDraft(EMPTY_DRAFT);
            go('modality');
          }}
          onValendo={
            canAddValendo
              ? () => {
                  setValendo({ parent: items.length - 1 });
                  setDraft(EMPTY_DRAFT);
                  go('modality');
                }
              : undefined
          }
          onNext={() => {
            if (canChooseGift && !selectedGift) {
              setGiftDraft('');
              setGiftOpen(true);
            } else showDraws(0);
          }}
        />
      )}
      {step === 'cart' && giftOpen && canChooseGift && (
        <BottomSheet open onClose={() => setGiftOpen(false)} titleId={giftTitle}>
          <h2 id={giftTitle} className="text-lg font-bold">
            Milhar Brinde
          </h2>
          <label className="mt-3 block text-sm font-semibold" htmlFor={`${giftTitle}-guess`}>
            Digite os quatro dígitos
          </label>
          <input
            id={`${giftTitle}-guess`}
            inputMode="numeric"
            maxLength={4}
            value={giftDraft}
            onChange={(event) => setGiftDraft(event.target.value.replace(/\D/g, '').slice(0, 4))}
            className="mt-2 h-12 w-full rounded-xl border px-3 text-lg"
          />
          <button
            type="button"
            disabled={giftDraft.length !== 4}
            className="mt-4 h-12 w-full rounded-xl bg-brand-primary font-bold text-white disabled:opacity-40"
            onClick={() => {
              purchaseKey.current = null;
              setGiftGuess(giftDraft);
              setGiftOpen(false);
            }}
          >
            Adicionar brinde
          </button>
          <button
            type="button"
            className="mt-2 h-12 w-full font-semibold text-brand-primary"
            onClick={() => {
              purchaseKey.current = null;
              setGiftGuess(null);
              setGiftOpen(false);
              showDraws(0);
            }}
          >
            Continuar sem brinde
          </button>
        </BottomSheet>
      )}
      {step === 'cart' && rechargeShortfall !== null && (
        <BottomSheet open onClose={closeRecharge} titleId={rechargeTitleId}>
          <div className="flex items-center justify-between gap-3">
            <h2 id={rechargeTitleId} className="text-lg font-bold">Recarga Pix</h2>
            <button type="button" onClick={closeRecharge} className="p-2 text-sm font-semibold text-brand-primary">
              Fechar recarga
            </button>
          </div>
          <div className="max-h-[72dvh] overflow-y-auto overscroll-contain">
            <div hidden={rechargeCharge !== null}>
              <p className="mt-2 text-sm text-slate-600">Faltam {formatBrl(rechargeShortfall)} para esta aposta.</p>
              {rechargeShortfall < MIN_RECHARGE_CENTS && (
                <p className="mt-1 text-xs text-slate-500">Recarga mínima de {formatBrl(MIN_RECHARGE_CENTS)}.</p>
              )}
              {rechargeShortfall > MAX_RECHARGE_CENTS && (
                <p className="mt-1 text-xs text-slate-500">Limite de {formatBrl(MAX_RECHARGE_CENTS)} por recarga.</p>
              )}
              <RechargeForm
                key={rechargeShortfall}
                initialAmountCents={Math.min(MAX_RECHARGE_CENTS, Math.max(MIN_RECHARGE_CENTS, rechargeShortfall))}
                initialDestination="lotteries"
                balanceCents={availableForLottery}
                balanceVisible
                bonus={rechargeBonus}
                onCharge={setRechargeCharge}
              />
            </div>
            {rechargeCharge && (
              <PaymentDetails
                holderName={userName}
                holderDocument={userDocument}
                charge={rechargeCharge}
                onRestart={() => {
                  if (shortfall > 0) {
                    setRechargeShortfall(shortfall);
                    setRechargeCharge(null);
                  } else closeRecharge();
                }}
                onPaid={setWallet}
                onReturnToCart={closeRecharge}
              />
            )}
          </div>
        </BottomSheet>
      )}
      {errorDialog}
    </>
  );
}
