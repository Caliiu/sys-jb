'use client';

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
  randomCaixaPick,
} from '@sysjb/contracts';
import { CalendarClock, Dices, Eraser, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { startTransition, useRef, useState } from 'react';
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
import { quoteBadge, weekdayOf } from '@/lib/lotteries';
import { randomUuid } from '@/lib/uuid';
import BalancePill from '../fazendinha/BalancePill';
import ErrorDialog from '../fazendinha/ErrorDialog';
import SectionBar from '../section/SectionBar';
import LotteryReceipt from './LotteryReceipt';
import SuccessDialog from './SuccessDialog';

const cardClass = 'rounded-xl bg-white shadow-card';

interface CaixaFlowProps {
  game: CaixaGame;
  /** Concurso à venda (lido com a página); null = não foi possível consultar. */
  contest: PublicCaixaContest | null;
  quotes: PublicQuotes;
  wallet: PublicWallet;
  onWallet: (wallet: PublicWallet) => void;
  /** Agora (ISO 8601, relógio do servidor): confere o horário limite antes de enviar. */
  clock: () => string;
  onExit: () => void;
}

type Step = 'pick' | 'cart' | 'receipt';

/** "terça 20/10/2026 às 21:00". */
const when = (date: string, iso: string) =>
  `${weekdayOf(date).toLowerCase()} ${formatCalendarDate(date)} às ${formatTime(iso)}`;

/**
 * Quininha, Seninha e Super15 numa etapa só da rota de Loterias: o concurso à venda (número, data do sorteio e horário
 * limite), a quantidade de dezenas (as da tabela da banca), o volante, o valor e o prêmio possível; os volantes vão para
 * o carrinho e a compra gera um pule no concurso. Ganha quem tiver TODAS as dezenas sorteadas entre as marcadas.
 */
export default function CaixaFlow({ game, contest: initial, quotes, wallet, onWallet, clock, onExit }: CaixaFlowProps) {
  const router = useRouter();
  const info = CAIXA_GAME_INFO[game];
  const [updatedQuotes, setUpdatedQuotes] = useState<PublicQuotes | null>(null);
  const sizes = caixaSizeOptions(game, updatedQuotes ?? quotes);
  const [contest, setContest] = useState(initial);
  const [step, setStep] = useState<Step>('pick');
  const [size, setSize] = useState<number | null>(sizes[0]?.size ?? null);
  const [numbers, setNumbers] = useState<string[]>([]);
  const [amountCents, setAmountCents] = useState(0);
  const [items, setItems] = useState<CaixaCartItem[]>([]);
  const [receipt, setReceipt] = useState<PlaceLotteryTicketsResponse | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Uma chave por carrinho: reenviar o mesmo (ex.: após falha de rede) nunca compra duas vezes.
  const purchaseKey = useRef<string | null>(null);
  const busy = useRef(false);

  const sale = contest?.sale ?? null;
  const option = sizes.find((s) => s.size === size) ?? sizes[0] ?? null;
  const ready = option !== null && numbers.length === option.size && amountCents > 0;
  const total = caixaCartTotal(items);

  const go = (next: Step) => {
    setStep(next);
    window.scrollTo(0, 0);
  };
  const changeCart = (next: CaixaCartItem[]) => {
    purchaseKey.current = null;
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

  /** Concurso fechou com a tela aberta: busca o da venda agora e avisa (os volantes ficam no carrinho). */
  async function reloadContest(message: string) {
    const fresh = await loadCaixaContestsAction();
    const next = fresh?.contests.find((c) => c.game === game) ?? null;
    setContest(next);
    purchaseKey.current = null;
    setError(
      next?.sale ? `${message} Os volantes valem agora para o ${caixaContestLabel(next.sale.contest)}.` : message,
    );
  }

  async function finalize() {
    if (!sale || busy.current || items.length === 0 || items.some((item) => item.quoteCents <= 0)) return;
    busy.current = true;
    setPending(true);
    try {
      if (Date.parse(clock()) >= Date.parse(sale.closesAt)) {
        await reloadContest(`As apostas do ${caixaContestLabel(sale.contest)} encerraram.`);
        return;
      }
      purchaseKey.current ??= randomUuid();
      const result = await placeCaixaTicketAction({
        idempotencyKey: purchaseKey.current,
        game,
        contest: sale.contest,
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
        purchaseKey.current = null;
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
              A Caixa confirma a data depois do concurso atual. A aposta vale para este concurso, mesmo se a data mudar.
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
                <p className="mt-1 text-[14px] font-semibold tabular-nums text-gray-700">{item.numbers.join(' ')}</p>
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
            onClick={() => {
              if (busy.current) return;
              setPending(true);
              startTransition(finalize);
            }}
            disabled={pending || items.length === 0 || !sale || items.some((item) => item.quoteCents <= 0)}
            className="h-14 w-full rounded-xl bg-brand-button text-[16px] font-bold text-white disabled:opacity-60"
          >
            {pending ? 'Aguarde…' : 'Finalizar'}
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
      {bar(info.label, items.length > 0 ? () => go('cart') : onExit)}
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
