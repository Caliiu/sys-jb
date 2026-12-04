'use client';

import GuessPill from '../ui/GuessPill';

import {
  CAIXA_CLOSED_MESSAGES,
  CAIXA_GAME_INFO,
  CAIXA_LIMITS,
  type CaixaGame,
  type PlaceLotteryTicketsResponse,
  type PublicCaixaContest,
  type PublicQuotes,
  type PublicWallet,
  caixaContestLabel,
  caixaModalityLabel,
  caixaQuoteCents,
  drawDateOf,
  randomCaixaPick,
} from '@sysjb/contracts';
import { CalendarClock, ChevronRight, Dices, Eraser, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { loadCaixaContestsAction, loadCaixaQuotesAction, placeCaixaTicketAction } from '@/app/caixa-actions';
import {
  type CaixaCartItem,
  caixaBoard,
  caixaCartTotal,
  caixaItemPrize,
  caixaSizeOptions,
  toggleCaixaNumber,
} from '@/lib/caixa-picker';
import { formatBrl, formatCents, parseCurrencyInput } from '@/lib/currency';
import { formatCalendarDate, formatTime } from '@/lib/datetime';
import { lotteryDays, quoteBadge, weekdayOf } from '@/lib/lotteries';
import { ROUTES } from '@/lib/routes';
import { randomUuid } from '@/lib/uuid';
import BalancePill from '../fazendinha/BalancePill';
import ErrorDialog from '../fazendinha/ErrorDialog';
import SectionBar from '../section/SectionBar';
import LotteryBar from './LotteryBar';
import { FooterButton } from './EntrySteps';
import { DateStep, SummaryCard } from './PickSteps';
import LotteryReceipt from './LotteryReceipt';
import QuininhaGuesses, { surpriseClass } from './QuininhaGuesses';
import TicketCard from './TicketCard';
import SuccessDialog from './SuccessDialog';

const cardClass = 'rounded-xl bg-white shadow-card';

interface CaixaFlowProps {
  game: CaixaGame;
  /** Concurso à venda (lido com a página); null = não foi possível consultar. */
  contest: PublicCaixaContest | null;
  quotes: PublicQuotes;
  wallet: PublicWallet;
  sellerId: number;
  userName: string;
  onWallet: (wallet: PublicWallet) => void;
  /** Agora (ISO 8601, relógio do servidor): confere o horário limite antes de enviar. */
  clock: () => string;
  onExit: () => void;
}

type Step = 'pick' | 'date' | 'modality' | 'guesses' | 'amount' | 'cart' | 'review' | 'receipt';

const primaryButton = 'h-12 w-full rounded-xl bg-brand-button px-3 font-bold text-white disabled:opacity-50';
const secondaryButton = 'h-12 w-full rounded-xl border border-brand-primary px-3 font-semibold text-brand-primary';
const footerClass = 'fixed inset-x-0 bottom-0 z-20 mx-auto max-w-[480px] space-y-2 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]';

/** "terça 20/10/2026 às 21:00". */
const when = (date: string, iso: string) =>
  `${weekdayOf(date).toLowerCase()} ${formatCalendarDate(date)} às ${formatTime(iso)}`;

/**
 * Compra de jogos da Caixa com confirmação da cotação, do concurso e do saldo no servidor.
 */
export default function CaixaFlow({ game, contest: initial, quotes, wallet, sellerId, userName, onWallet, clock, onExit }: CaixaFlowProps) {
  const router = useRouter();
  const quininha = game === 'quininha';
  const info = CAIXA_GAME_INFO[game];
  const [updatedQuotes, setUpdatedQuotes] = useState<PublicQuotes | null>(null);
  const sizes = caixaSizeOptions(game, updatedQuotes ?? quotes);
  const [contest, setContest] = useState(initial);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [step, setStep] = useState<Step>('date');
  const [size, setSize] = useState<number | null>(sizes[0]?.size ?? null);
  const [numbers, setNumbers] = useState<string[]>([]);
  const [guesses, setGuesses] = useState<string[][]>([]);
  const [editing, setEditing] = useState<number[]>([]);
  const [amountCents, setAmountCents] = useState(0);
  const [items, setItems] = useState<CaixaCartItem[]>([]);
  const [receipt, setReceipt] = useState<PlaceLotteryTicketsResponse | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Uma chave por carrinho: reenviar o mesmo (ex.: após falha de rede) nunca compra duas vezes.
  const purchase = useRef<{ key: string; dates: string } | null>(null);
  const busy = useRef(false);

  const sales = contest?.sales ?? (contest?.sale ? [contest.sale] : []);
  const selectedSales = sales.filter(({ drawDate }) => selectedDates.includes(drawDate));
  const sale = selectedSales[0] ?? contest?.sale ?? null;
  const option = sizes.find((s) => s.size === size) ?? (quininha ? null : sizes[0] ?? null);
  const ready = option !== null && numbers.length === option.size && amountCents > 0;
  const subtotal = caixaCartTotal(items);
  const total = subtotal * selectedSales.length;

  const maxGuesses = CAIXA_LIMITS.maxItems - items.length + editing.length;
  const canReview = selectedSales.length > 0 && items.length > 0 && items.every((item) => item.quoteCents > 0);
  const groups = new Map<string, { item: CaixaCartItem; indexes: number[] }>();
  if (quininha || step === 'review') {
    items.forEach((item, index) => {
      const key = [item.numbers.length, item.amountCents, item.quoteCents].join(':');
      const group = groups.get(key);
      if (group) group.indexes.push(index);
      else groups.set(key, { item, indexes: [index] });
    });
  }

  const go = (next: Step) => {
    setStep(next);
    window.scrollTo(0, 0);
  };
  const changeCart = (next: CaixaCartItem[]) => {
    purchase.current = null;
    setItems(next);
  };

  function pickSize(next: number) {
    setSize(next);
    // Menos dezenas que as já marcadas: fica com as primeiras.
    setNumbers((cur) => cur.slice(0, next));
  }

  function addToCart() {
    if (!ready || !option || busy.current || items.length >= CAIXA_LIMITS.maxItems) return;
    changeCart([...items, { numbers, amountCents, quoteCents: option.quoteCents }]);
    setNumbers([]);
    go('cart');
  }

  function startQuininhaGroup(indexes: number[] = []) {
    const first = items[indexes[0] ?? -1];
    setEditing(indexes);
    setSize(first?.numbers.length ?? null);
    setNumbers([]);
    setGuesses(indexes.map((index) => items[index]!.numbers));
    setAmountCents(first?.amountCents ?? 0);
    go(first && first.quoteCents > 0 ? 'guesses' : 'modality');
  }

  function markQuininhaNumber(number: string) {
    if (!option || guesses.length >= maxGuesses) return;
    const next = toggleCaixaNumber(numbers, number, option.size);
    if (next.length === option.size) {
      setGuesses([...guesses, next]);
      setNumbers([]);
    } else {
      setNumbers(next);
    }
  }

  function addQuininhaGuesses() {
    if (!option || numbers.length > 0 || !guesses.length || guesses.length > maxGuesses || amountCents <= 0) return;
    const batch = guesses.map((numbers) => ({ numbers, amountCents, quoteCents: option.quoteCents }));
    changeCart([...items.filter((_, index) => !editing.includes(index)), ...batch]);
    setEditing([]);
    go('cart');
  }

  /** Concurso fechou com a tela aberta: busca o da venda agora e avisa (os volantes ficam no carrinho). */
  async function reloadContest(message: string) {
    const fresh = await loadCaixaContestsAction();
    const next = fresh?.contests.find((c) => c.game === game) ?? null;
    setContest(next);
    setSelectedDates([]);
    purchase.current = null;
    go('date');
    setError(message);
  }

  async function finalize() {
    if (!sale || busy.current || !canReview) return;
    busy.current = true;
    setPending(true);
    try {
      const dates = selectedSales.map(({ contest, drawDate }) => `${contest}:${drawDate}`).join('|');
      const closedSale = selectedSales.find(({ closesAt }) => Date.parse(clock()) >= Date.parse(closesAt));
      if (closedSale && purchase.current?.dates !== dates) {
        await reloadContest(`As apostas do ${caixaContestLabel(closedSale.contest)} encerraram.`);
        return;
      }
      if (purchase.current?.dates !== dates) purchase.current = { key: randomUuid(), dates };
      const result = await placeCaixaTicketAction({
        idempotencyKey: purchase.current.key,
        game,
        contest: sale.contest,
        drawDate: sale.drawDate,
        ...(contest?.sales ? {
          selections: selectedSales.map(({ contest, drawDate }) => ({ contest, drawDate })),
        } : {}),
        items: items.map((item) => ({
          numbers: item.numbers,
          amountCents: item.amountCents,
          quoteCents: item.quoteCents,
        })),
      });
      if (result.ok) {
        setReceipt(result.data);
        onWallet(result.data.wallet);
        setShowSuccess(true);
        go('receipt');
        return;
      }
      if (result.code === 'SESSION_INVALID') return router.replace('/login');
      if (result.code === 'DRAW_CLOSED') {
        await reloadContest(result.message);
        return;
      }
      if (result.code === 'QUOTE_CHANGED') {
        purchase.current = null;
        const fresh = await loadCaixaQuotesAction();
        if (!fresh) {
          setError('Não foi possível atualizar as cotações. Tente novamente.');
          return;
        }
        setUpdatedQuotes(fresh);
        changeCart(items.map((item) => ({ ...item, quoteCents: caixaQuoteCents(fresh, game, item.numbers.length) })));
      }
      setError(result.message);
    } catch {
      setError('Não foi possível concluir a aposta. Tente novamente.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const errorDialog = <ErrorDialog message={error} onClose={() => setError(null)} />;

  if (step === 'receipt' && receipt) {
    return (
      <LotteryReceipt receipt={receipt} wallet={wallet} exitLabel="Nova aposta" onExit={onExit}>
        <SuccessDialog open={showSuccess} onClose={() => setShowSuccess(false)} />
      </LotteryReceipt>
    );
  }

  const bar = (title: string, back: () => void) => (
    <SectionBar title={title} back={{ onClick: back, label: 'Voltar' }} trailing={<BalancePill wallet={wallet} />} />
  );

  /** Concurso, data do sorteio e horário limite (ou o motivo da venda fechada). */
  const contestCard = (
    <section aria-label="Concurso" className={`${cardClass} flex items-start gap-3 px-4 py-3`}>
      <span className="flex w-10 h-10 shrink-0 items-center justify-center rounded-full bg-brand-primary/10">
        <CalendarClock className="w-5 h-5 text-brand-primary" aria-hidden />
      </span>
      {sale ? (
        <span className="min-w-0 text-[14px] text-gray-700">
          <span className="block text-[16px] font-bold text-gray-900">
            {caixaContestLabel(sale.contest)} da {info.contestName}
          </span>
          <span className="block">
            Sorteio {sale.provisional ? 'previsto para' : ''} {when(sale.drawDate, sale.drawAt)}
          </span>
          <span className="block font-semibold text-brand-primary">
            Apostas até {formatTime(sale.closesAt)} de {formatCalendarDate(sale.drawDate)}
          </span>
          {sale.provisional && (
            <span className="block text-[12px] text-gray-500">
              {quininha
                ? 'A data é prevista. Depois da compra, a aposta acompanha o número do concurso se o sorteio mudar de data.'
                : 'A Caixa confirma a data depois do concurso atual. A aposta vale para este concurso, mesmo se a data mudar.'}
            </span>
          )}
        </span>
      ) : (
        <span className="text-[14px] font-semibold text-gray-700">
          {contest?.closedReason ? CAIXA_CLOSED_MESSAGES[contest.closedReason] : CAIXA_CLOSED_MESSAGES.UNAVAILABLE}
        </span>
      )}
    </section>
  );

  if (step === 'date') {
    const now = clock();
    const days = lotteryDays(now);
    const available = new Set(sales.filter(({ closesAt }) => Date.parse(now) < Date.parse(closesAt)).map(({ drawDate }) => drawDate));
    const selected = selectedDates.filter((date) => available.has(date));
    return (
      <>
        <LotteryBar title="Data" back={{ onClick: onExit, label: 'Voltar' }} wallet={wallet}
          displayId={sellerId} userName={userName} step={2} stepCount={10} />
        <div className="px-3 pt-3">
          <SummaryCard title={info.label} subtitle={`Concurso da ${info.contestName}`} step={2} total={10} />
        </div>
        <DateStep days={days} selected={selected}
          unavailable={new Set(days.filter(({ date }) => !available.has(date)).map(({ date }) => date))}
          onPick={({ date }) => setSelectedDates((dates) => dates.includes(date)
            ? dates.filter((value) => value !== date) : [...dates, date])}>
          {!sales.length && <div className="mt-3">{contestCard}</div>}
        </DateStep>
        <FooterButton label="Avançar" disabled={!selected.length}
          onClick={() => {
            if (!selected.length) return;
            if (selectedSales.some(({ closesAt }) => Date.parse(clock()) >= Date.parse(closesAt))) {
              void reloadContest('Uma das datas selecionadas foi encerrada.')
                .catch(() => setError('Não foi possível atualizar o concurso. Tente novamente.'));
              return;
            }
            setSelectedDates(selected);
            go(items.length ? 'cart' : quininha ? 'modality' : 'pick');
          }} />
        {errorDialog}
      </>
    );
  }

  if (quininha || step === 'review') {
    const heading = {
      modality: ['Modalidade', 4], guesses: ['Palpites', 6],
      amount: ['Valor', 7], cart: ['Carrinho', 9], review: ['Finalizar', 10],
    } as const;
    if (step === 'pick' || step === 'receipt') return null;
    const [title, stage] = heading[step];
    const date = sale ? formatCalendarDate(sale.drawDate) : '';
    const dateText = selectedSales.length > 1 ? `${selectedSales.length} datas selecionadas`
      : sale ? `${sale.drawDate === drawDateOf(clock(), 0) ? 'Hoje' : weekdayOf(sale.drawDate)} ${date}` : '';
    const modality = option ? caixaModalityLabel(game, option.size) : '';
    const complete = guesses.length > 0 && numbers.length === 0;
    const full = guesses.length >= maxGuesses;
    const surprise = () => {
      if (!option || full) return;
      setGuesses([...guesses, randomCaixaPick(game, option.size)]);
    };
    const more = () => startQuininhaGroup();
    const back = () => {
      if (busy.current) return;
      switch (step) {
        case 'modality': go(sale && items.length ? 'cart' : 'date'); break;
        case 'guesses': go('modality'); break;
        case 'amount': go('guesses'); break;
        case 'cart': startQuininhaGroup([...groups.values()].at(-1)?.indexes); break;
        case 'review': go('cart'); break;
      }
    };

    return (
      <>
        <LotteryBar title={title} back={{ onClick: back, label: 'Voltar' }} wallet={wallet}
          displayId={sellerId} userName={userName} step={stage} stepCount={10} showStepBadge />
        <main className="space-y-3 px-4 py-3 pb-40">
          {step === 'modality' && (
            <section aria-label="Modalidades" className="space-y-2">
              {sizes.length === 0 && <p className={`${cardClass} p-4 text-sm`}>Jogo indisponível no momento.</p>}
              {sizes.map((entry) => (
                <button key={entry.size} type="button" onClick={() => {
                  if (entry.size !== size) {
                    setSize(entry.size);
                    setNumbers([]);
                    setGuesses([]);
                  }
                  go('guesses');
                }} className={`${cardClass} flex w-full items-center gap-3 px-4 py-3 text-sm font-semibold`}>
                  <span className="flex-1 text-left">{caixaModalityLabel(game, entry.size)}</span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">{quoteBadge(entry.quoteCents)}</span>
                  <ChevronRight className="size-4 text-slate-500" aria-hidden />
                </button>
              ))}
            </section>
          )}
          {step === 'guesses' && option && (
            <QuininhaGuesses modality={modality} date={dateText} remaining={option.size - numbers.length}
              selected={numbers} guesses={guesses} full={full} onNumber={markQuininhaNumber}
              onSurprise={surprise} onRemove={(index) => setGuesses(guesses.filter((_, i) => i !== index))} />
          )}
          {step === 'amount' && option && (
            <section className={`${cardClass} space-y-3 p-4`}>
              <p className="text-sm font-semibold">{modality} · {guesses.length} {guesses.length === 1 ? 'palpite' : 'palpites'}</p>
              <label className="block text-sm font-medium">
                Valor por palpite
                <input inputMode="numeric" value={`R$ ${formatCents(amountCents)}`}
                  onChange={(event) => {
                    const cents = parseCurrencyInput(event.target.value, CAIXA_LIMITS.maxAmountCents);
                    if (cents !== null) setAmountCents(cents);
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-base font-bold tabular-nums" />
              </label>
              <p className="text-sm">Total da aposta <strong>{formatBrl(amountCents * guesses.length)}</strong></p>
              <p className="text-sm">Possível prêmio por palpite <strong>{formatBrl(caixaItemPrize({ amountCents, quoteCents: option.quoteCents }))}</strong></p>
            </section>
          )}
          {step === 'cart' && (
            <>
              <section className={`${cardClass} p-4 text-center`}>
                <p className="text-xs font-semibold uppercase text-slate-500">Total da aposta</p>
                <p className="text-3xl font-bold tabular-nums">{formatBrl(total)}</p>
                <p className="mt-2 text-xs text-slate-600">Vale · {dateText}</p>
                <button type="button" className="mt-2 text-sm font-semibold text-brand-primary" onClick={() => go('date')}>
                  Alterar datas
                </button>
              </section>
              {total > wallet.balanceJb + wallet.prizesJb && (
                <p className="text-center text-sm text-slate-600">Sem saldo suficiente? <a className="font-semibold text-brand-primary" href={ROUTES.pixTopUp}>Recarga Pix ↗</a></p>
              )}
              <h2 className="flex items-center justify-between text-sm font-semibold">
                Suas apostas
                <span className="rounded-full bg-brand-primary/10 px-2 py-1 text-xs text-brand-primary">
                  {groups.size} {groups.size === 1 ? 'aposta' : 'apostas'}
                </span>
              </h2>
              <ul aria-label="Volantes" className="space-y-2">
                {[...groups].map(([key, { item, indexes }], index) => (
                  <li key={key} className={`${cardClass} space-y-2 border-l-2 border-brand-primary px-4 py-3`}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold">{caixaModalityLabel(game, item.numbers.length)}</p>
                      <div className="flex gap-1">
                        <button type="button" className="rounded-lg bg-slate-100 p-2" aria-label={`Editar aposta ${index + 1}`}
                          onClick={() => startQuininhaGroup(indexes)}><Pencil className="size-4" aria-hidden /></button>
                        <button type="button" className="rounded-lg bg-red-50 p-2 text-red-600" aria-label={`Remover aposta ${index + 1}`}
                          onClick={() => changeCart(items.filter((_, i) => !indexes.includes(i)))}><Trash2 className="size-4" aria-hidden /></button>
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      {indexes.map((i) => <GuessPill key={i} value={items[i]!.numbers.join('-')} />)}
                    </div>
                    <p className="text-sm font-semibold">{formatBrl(item.amountCents)} <span className="text-xs text-slate-500">/ CADA</span></p>
                    {item.quoteCents <= 0 && <p className="text-sm text-red-600">Quantidade indisponível. Edite ou remova esta aposta.</p>}
                  </li>
                ))}
              </ul>
              {items.length === 0 && <p className="py-4 text-center text-sm text-slate-500">Carrinho vazio.</p>}
              {items.length < CAIXA_LIMITS.maxItems && (
                <button type="button" onClick={more} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white py-3 text-sm font-semibold text-slate-600">
                  <Plus className="size-4" aria-hidden /> Mais apostas
                </button>
              )}
            </>
          )}
          {step === 'review' && selectedSales.map((entry) => (
            <TicketCard key={entry.contest} heading="RESUMO DA APOSTA" sellerId={sellerId} stampIso={clock()} drawDate={entry.drawDate}
              dateLabel={entry.provisional ? 'Previsto' : 'Vale'} quoteTable={(updatedQuotes ?? quotes).tableLabel}
              lottery={`SORTEIO ${info.contestName.toUpperCase()} · ${caixaContestLabel(entry.contest)}`} totalCents={subtotal}
              items={[...groups.values()].map(({ item, indexes }) => ({
                title: caixaModalityLabel(game, item.numbers.length),
                guesses: indexes.map((index) => items[index]!.numbers.join('-')),
                amountCents: item.amountCents,
                splitLabel: 'CADA',
                possiblePrizeCents: caixaItemPrize(item),
              }))} />
          ))}
          {step === 'review' && selectedSales.length > 1 && (
            <p className={`${cardClass} p-4 text-right text-sm font-bold`}>Total das datas · {formatBrl(total)}</p>
          )}
          {step === 'review' && selectedSales.some(({ provisional }) => provisional) && (
            <p className="px-2 text-sm text-slate-600">
              Se a Caixa mudar a data prevista após a compra, a aposta acompanha o número do concurso.
            </p>
          )}
        </main>
        {step === 'guesses' && (
          <div className={`${footerClass} grid grid-cols-2 gap-2 space-y-0`}>
            <button type="button" disabled={full} onClick={surprise} className={`${surpriseClass} h-12`}>
              <Sparkles className="size-4" aria-hidden /> Surpresinha
            </button>
            <button type="button" disabled={!complete} onClick={() => go('amount')} className={primaryButton}>Avançar</button>
          </div>
        )}
        {step === 'amount' && (
          <div className={footerClass}>
            <button type="button" disabled={!complete || amountCents <= 0} onClick={addQuininhaGuesses} className={primaryButton}>Avançar</button>
          </div>
        )}
        {step === 'cart' && (
          <div className={footerClass}>
            {items.length < CAIXA_LIMITS.maxItems && <button type="button" onClick={more} className={secondaryButton}>Mais apostas</button>}
            <button type="button" disabled={!canReview} onClick={() => go('review')} className={primaryButton}>Avançar</button>
          </div>
        )}
        {step === 'review' && (
          <div className={footerClass}>
            <button type="button" disabled={pending} onClick={back} className={secondaryButton}>Voltar às apostas</button>
            <button type="button" disabled={pending || !canReview} onClick={() => void finalize()} className={primaryButton}>
              {pending ? 'Aguarde…' : 'Finalizar'}
            </button>
          </div>
        )}
        {errorDialog}
      </>
    );
  }

  if (step === 'cart') {
    return (
      <>
        <SectionBar
          title="Carrinho"
          back={{
            onClick: () => {
              if (!busy.current) go('pick');
            },
            label: 'Voltar',
          }}
          trailing={<BalancePill wallet={wallet} />}
        />
        <main className="px-3 py-3 pb-48 space-y-3">
          {contestCard}
          <button type="button" className="text-sm font-semibold text-brand-primary" onClick={() => go('date')}>
            Alterar datas ({selectedSales.length})
          </button>
          <ul aria-label="Volantes" className="space-y-2">
            {items.map((item, index) => (
              <li key={`${index}-${item.numbers.join('')}`} className={`${cardClass} px-4 py-3`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-bold text-gray-900">{caixaModalityLabel(game, item.numbers.length)}</p>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => changeCart(items.filter((_, i) => i !== index))}
                    aria-label={`Remover volante ${index + 1}`}
                    className="flex w-8 h-8 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap justify-center gap-2">
                  {item.numbers.map((number) => <GuessPill key={number} value={number} />)}
                </div>
                <p className="mt-1 text-[13px] text-gray-500 tabular-nums">
                  {formatBrl(item.amountCents)} · Prêmio possível {formatBrl(caixaItemPrize(item))}
                </p>
                {item.quoteCents <= 0 && (
                  <p className="text-[13px] text-red-600">
                    Quantidade indisponível. Remova este volante para continuar.
                  </p>
                )}
              </li>
            ))}
            {items.length === 0 && <li className="py-6 text-center text-[14px] text-gray-500">Carrinho vazio.</li>}
          </ul>
          {items.length < CAIXA_LIMITS.maxItems && (
            <button
              type="button"
              disabled={pending}
              onClick={() => go('pick')}
              className={`${cardClass} flex w-full items-center justify-center gap-2 py-3 text-[15px] font-bold text-brand-primary`}
            >
              <Plus className="w-4 h-4" aria-hidden /> Mais um volante
            </button>
          )}
        </main>
        <div className="fixed bottom-0 left-0 right-0 z-20 mx-auto max-w-[480px] space-y-2 bg-[#F4F6F6] px-3 pt-3 pb-3">
          <p className="flex justify-between rounded-xl bg-white px-4 py-3 text-[15px] font-bold shadow-card">
            <span>Total</span>
            <span className="tabular-nums">{formatBrl(total)}</span>
          </p>
          <button
            type="button"
            onClick={() => go('review')}
            disabled={pending || !canReview}
            className="h-14 w-full rounded-xl bg-brand-button text-[16px] font-bold text-white disabled:opacity-60"
          >
            Avançar
          </button>
        </div>
        {errorDialog}
      </>
    );
  }

  const board = caixaBoard(game);
  const columns = info.maxNumber <= 25 ? 'grid-cols-5' : 'grid-cols-10';
  return (
    <>
      {bar(info.label, () => go(items.length > 0 ? 'cart' : 'date'))}
      <main className="px-3 py-3 pb-48 space-y-3">
        {contestCard}
        {sale && sizes.length === 0 && (
          <p className={`${cardClass} px-4 py-3 text-[14px] text-gray-600`}>Jogo indisponível no momento.</p>
        )}
        {sale && sizes.length > 0 && (
          <>
            <section aria-label="Quantidade de dezenas" className={`${cardClass} px-4 py-3`}>
              <p className="text-[12px] font-bold uppercase tracking-wide text-gray-500">Quantas dezenas?</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {sizes.map((s) => (
                  <li key={s.size}>
                    <button
                      type="button"
                      aria-pressed={s.size === option?.size}
                      onClick={() => pickSize(s.size)}
                      className={`rounded-full px-3 py-1.5 text-[13px] font-bold tabular-nums ${
                        s.size === option?.size ? 'bg-brand-primary text-white' : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {s.size} · {quoteBadge(s.quoteCents)}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[12px] text-gray-500">
                Ganha se as {info.drawn} dezenas sorteadas no concurso estiverem entre as marcadas.
              </p>
            </section>

            <section aria-label="Volante" className={`${cardClass} px-3 py-3`}>
              <div className="flex items-center justify-between gap-2 px-1">
                <p className="text-[14px] font-bold text-gray-900 tabular-nums">
                  Marcadas {numbers.length}/{option?.size ?? 0}
                </p>
                <span className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => option && setNumbers(randomCaixaPick(game, option.size))}
                    className="flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1.5 text-[12px] font-bold text-gray-700"
                  >
                    <Dices className="w-4 h-4" aria-hidden /> Surpresinha
                  </button>
                  <button
                    type="button"
                    onClick={() => setNumbers([])}
                    disabled={numbers.length === 0}
                    className="flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1.5 text-[12px] font-bold text-gray-700 disabled:opacity-50"
                  >
                    <Eraser className="w-4 h-4" aria-hidden /> Limpar
                  </button>
                </span>
              </div>
              <ul className={`mt-3 grid ${columns} gap-1.5`}>
                {board.map((n) => {
                  const marked = numbers.includes(n);
                  return (
                    <li key={n}>
                      <button
                        type="button"
                        aria-pressed={marked}
                        aria-label={`Dezena ${n}`}
                        onClick={() => option && setNumbers((cur) => toggleCaixaNumber(cur, n, option.size))}
                        className={`aspect-square w-full rounded-full text-[13px] font-bold tabular-nums transition-colors ${
                          marked ? 'bg-brand-primary text-white' : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {n}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <label className={`${cardClass} block px-4 py-3`}>
              <span className="block text-[12px] font-bold uppercase tracking-wide text-gray-500">
                Valor do volante
              </span>
              <input
                inputMode="numeric"
                aria-label="Valor do volante"
                value={`R$ ${formatCents(amountCents)}`}
                onChange={(event) => {
                  const cents = parseCurrencyInput(event.target.value, CAIXA_LIMITS.maxAmountCents);
                  if (cents !== null) setAmountCents(cents);
                }}
                className="w-full bg-transparent text-[18px] font-bold text-gray-900 outline-none tabular-nums"
              />
              {option && amountCents > 0 && (
                <span className="mt-1 block text-[13px] text-gray-600 tabular-nums">
                  Prêmio possível: {formatBrl(caixaItemPrize({ amountCents, quoteCents: option.quoteCents }))}
                </span>
              )}
            </label>
          </>
        )}
      </main>
      {sale && sizes.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-20 mx-auto max-w-[480px] space-y-2 bg-[#F4F6F6] px-3 pt-3 pb-3">
          <button
            type="button"
            onClick={addToCart}
            disabled={!ready || items.length >= CAIXA_LIMITS.maxItems}
            className="h-14 w-full rounded-xl bg-brand-primary text-[16px] font-bold text-white disabled:opacity-60"
          >
            Adicionar ao carrinho
          </button>
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => go('cart')}
              className="h-12 w-full rounded-xl bg-brand-buttonOrange text-[15px] font-bold text-white"
            >
              Ver carrinho ({items.length}) · {formatBrl(total)}
            </button>
          )}
        </div>
      )}
      {errorDialog}
    </>
  );
}
