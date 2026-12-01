'use client';

import { LOTTERY_LIMITS, formatGuess } from '@sysjb/contracts';
import { ArrowUpRight, CalendarDays, Info, Pencil, Plus, Ticket, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { formatBrl, formatCents, parseCurrencyInput } from '@/lib/currency';
import { type CartItem, cartLineCount, centena3xPartCents, isCentena3x, itemTotal } from '@/lib/lotteries';
import BottomSheet from '../ui/BottomSheet';
import GuessInput from './GuessInput';

interface CartStepProps {
  items: CartItem[];
  /** Quantidade de loterias escolhidas (o total é por loteria). */
  draws: number;
  /** "Terça 29/09/2026". */
  dayLabel: string;
  giftGuess?: string | null;
  onRemoveGift?: () => void;
  total: number;
  onRecharge?: () => void;
  onUpdate: (index: number, item: CartItem) => void;
  onRemove: (index: number) => void;
  onMore: () => void;
  onEditValendo: (parent: number, child: number) => void;
  onValendo?: () => void;
  onNext: () => void;
}

const splitLabel = (item: CartItem) => (item.split === 'total' ? 'TODOS' : 'CADA');

/** Etapa 7: carrinho — revisar, editar ou remover apostas, adicionar mais. */
export default function CartStep({
  items,
  draws,
  dayLabel,
  giftGuess,
  onRemoveGift,
  total,
  onRecharge,
  onUpdate,
  onRemove,
  onMore,
  onEditValendo,
  onValendo,
  onNext,
}: CartStepProps) {
  const [editing, setEditing] = useState<number | null>(null);
  const canAddMore = cartLineCount(items) < LOTTERY_LIMITS.maxItems;
  const editedItem = editing === null ? undefined : items[editing];
  const totalLabel = draws === 0 ? 'Subtotal por loteria' : 'Total da aposta';

  return (
    <>
      <main className="px-3 py-3 pb-44 space-y-3">
        <section aria-label={totalLabel} className="rounded-xl bg-white p-4 text-center shadow-card">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-gray-400">{totalLabel}</p>
          <p className="mt-1 text-[30px] font-extrabold text-gray-900 tabular-nums">{formatBrl(total)}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2 text-[13px] font-semibold text-gray-600">
            <span className="flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1">
              <Ticket className="w-3.5 h-3.5" aria-hidden />
              Vale
            </span>
            <span className="flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1">
              <CalendarDays className="w-3.5 h-3.5" aria-hidden />
              {dayLabel}
            </span>
            {draws > 0 && (
              <span className="rounded-full bg-gray-100 px-2.5 py-1">
                {draws} loteria{draws === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </section>
        {onRecharge && (
          <button
            type="button"
            onClick={onRecharge}
            aria-label="Sem saldo suficiente? Recarga Pix"
            className="mx-auto flex items-center gap-1 p-1 text-xs text-gray-500"
          >
            <span>Sem saldo suficiente?</span>
            <span className="font-semibold text-brand-primary">Recarga Pix</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-brand-primary" aria-hidden />
          </button>
        )}

        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-gray-900">Suas Apostas</h2>
          <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-[12px] font-semibold text-brand-primary">
            {items.length} aposta{items.length === 1 ? '' : 's'}
          </span>
        </div>

        <ul aria-label="Suas apostas" className="space-y-3">
          {items.map((item, index) => (
            <li
              key={`${item.modality.id}-${item.placement.id}-${index}`}
              className="rounded-xl border-l-4 border-brand-primary bg-white p-4 shadow-card"
            >
              <div className="flex items-start gap-2">
                <h3 className="flex-1 text-[15px] font-bold text-gray-900">
                  {item.modality.label}
                  {!isCentena3x(item.modality) && ` · ${item.placement.label}`}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditing(index)}
                  aria-label={`Editar aposta ${index + 1}`}
                  className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center"
                >
                  <Pencil className="w-4 h-4 text-gray-600" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(index)}
                  aria-label={`Remover aposta ${index + 1}`}
                  className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4 text-brand-primary" aria-hidden />
                </button>
              </div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {item.guesses.map((guess) => (
                  <li key={guess} className="rounded-lg bg-gray-100 px-3 py-1 text-[14px] font-bold tabular-nums">
                    {formatGuess(item.modality, guess)}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[16px] font-bold text-gray-900 tabular-nums">
                {formatBrl(isCentena3x(item.modality) ? centena3xPartCents(item.amountCents) * 3 : item.amountCents)}{' '}
                <span className="text-[12px] font-medium text-gray-400">/ {splitLabel(item)}</span>
              </p>
              {isCentena3x(item.modality) && (
                <p className="mt-2 text-sm text-gray-600">
                  {formatBrl(centena3xPartCents(item.amountCents))} por parte: Centena 1º prêmio, Valendo Centena
                  Invertida 1º prêmio e Valendo Centena 1º ao 5º prêmio.
                </p>
              )}
              {item.valendos?.map((valendo, childIndex) => (
                <div key={childIndex} className="mt-3 border-t border-gray-100 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex-1 text-[13px] font-semibold text-gray-600">
                      Valendo · {valendo.modality.label} {valendo.placement.label}
                    </p>
                    <button
                      type="button"
                      onClick={() => onEditValendo(index, childIndex)}
                      aria-label={`Editar valendo ${childIndex + 1}`}
                      className="h-8 w-8 rounded-lg bg-gray-100"
                    >
                      <Pencil className="mx-auto h-4 w-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdate(index, {
                          ...item,
                          valendos: item.valendos?.filter((_, i) => i !== childIndex),
                        })
                      }
                      aria-label={`Remover valendo ${childIndex + 1}`}
                      className="h-8 w-8 rounded-lg bg-red-50"
                    >
                      <Trash2 className="mx-auto h-4 w-4 text-brand-primary" aria-hidden />
                    </button>
                  </div>
                  <p className="text-[15px] font-bold">
                    {formatBrl(valendo.amountCents)}{' '}
                    <span className="text-[12px] font-medium text-gray-400">/ {splitLabel(valendo)}</span>
                  </p>
                </div>
              ))}
            </li>
          ))}
        </ul>

        {giftGuess && (
          <section
            aria-label="Milhar Brinde"
            className="flex items-center justify-between rounded-xl bg-white p-4 shadow-card"
          >
            <div>
              <p className="font-bold">Milhar Brinde</p>
              <p className="tabular-nums">{giftGuess}</p>
            </div>
            <button
              type="button"
              onClick={onRemoveGift}
              aria-label="Remover brinde"
              className="rounded-lg bg-red-50 p-2"
            >
              <Trash2 className="h-4 w-4 text-brand-primary" aria-hidden />
            </button>
          </section>
        )}

        {canAddMore && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onMore}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 text-[15px] font-semibold text-gray-500"
            >
              <Plus className="w-4 h-4" aria-hidden />
              Mais apostas
            </button>
            {onValendo && (
              <button
                type="button"
                onClick={onValendo}
                className="h-12 w-full rounded-xl bg-slate-800 text-[15px] font-semibold text-white"
              >
                Valendo
              </button>
            )}
          </div>
        )}
      </main>

      <div className="fixed bottom-0 left-0 right-0 z-20 mx-auto max-w-[480px] space-y-2 bg-gradient-to-t from-[#F4F6F6] via-[#F4F6F6] px-3 pt-4 pb-3">
        {canAddMore && (
          <button
            type="button"
            onClick={onMore}
            className="h-12 w-full rounded-xl border border-brand-primary bg-white text-[15px] font-semibold text-brand-primary"
          >
            Mais apostas
          </button>
        )}
        <button
          type="button"
          onClick={onNext}
          disabled={items.length === 0}
          className="h-14 w-full rounded-xl bg-gradient-to-r from-brand-primary to-brand-primaryLight text-[17px] font-bold text-white disabled:opacity-40"
        >
          Avançar
        </button>
      </div>

      {editing !== null && editedItem && (
        <EditItemSheet
          item={editedItem}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            onUpdate(editing, next);
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

/** "Editar aposta": palpites (tocar remove) e valor. */
function EditItemSheet({
  item,
  onClose,
  onSave,
}: {
  item: CartItem;
  onClose: () => void;
  onSave: (item: CartItem) => void;
}) {
  const titleId = useId();
  const amountId = useId();
  const [guesses, setGuesses] = useState(item.guesses);
  const [amount, setAmount] = useState(item.amountCents);
  const invalid =
    guesses.length === 0 ||
    amount === 0 ||
    amount < (isCentena3x(item.modality) ? 3 : 1) * (item.split === 'total' ? guesses.length : 1) ||
    item.valendos?.some((child) => child.split === 'total' && child.amountCents < guesses.length);

  return (
    <BottomSheet open onClose={onClose} titleId={titleId}>
      <p className="text-[12px] font-bold uppercase text-brand-primary">Editar aposta</p>
      <h2 id={titleId} className="text-[17px] font-bold text-gray-900">
        {item.modality.label}
        {!isCentena3x(item.modality) && ` · ${item.placement.label}`}
      </h2>
      <p className="mt-4 text-[13px] font-semibold text-gray-600">Palpites</p>
      <div className="mt-1">
        <GuessInput modality={item.modality} guesses={guesses} onChange={setGuesses} inputClassName="h-12 bg-gray-50" />
      </div>
      <ul aria-label="Palpites da aposta" className="mt-1 flex flex-wrap gap-2">
        {guesses.map((guess) => (
          <li key={guess}>
            <button
              type="button"
              onClick={() => setGuesses(guesses.filter((g) => g !== guess))}
              aria-label={`Remover palpite ${formatGuess(item.modality, guess)}`}
              className="rounded-lg bg-gray-100 px-3 py-1.5 text-[14px] font-bold tabular-nums"
            >
              {formatGuess(item.modality, guess)}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex items-center gap-1 text-[12px] text-gray-500">
        <Info className="w-3.5 h-3.5" aria-hidden />
        Clique sobre um palpite para removê-lo.
      </p>
      <label htmlFor={amountId} className="mt-4 block text-[13px] font-semibold text-gray-600">
        Valor
      </label>
      <input
        id={amountId}
        inputMode="numeric"
        value={amount === 0 ? '' : `R$ ${formatCents(amount)}`}
        placeholder="R$ 0,00"
        onChange={(event) => {
          const cents = parseCurrencyInput(event.target.value, LOTTERY_LIMITS.maxAmountCents);
          if (cents !== null) setAmount(cents);
        }}
        className="mt-1 h-12 w-full rounded-xl border border-gray-200 bg-white px-4 text-[16px] tabular-nums outline-none"
      />
      <p className="mt-1 text-[12px] text-gray-500">
        {item.split === 'total' ? 'Distribuído entre os palpites (total)' : 'Valor de cada palpite'}
        {' · '}total {formatBrl(itemTotal({ ...item, guesses, amountCents: amount }))}
      </p>
      <button
        type="button"
        disabled={invalid}
        onClick={() => onSave({ ...item, guesses, amountCents: amount })}
        className="mt-5 h-14 w-full rounded-xl bg-gradient-to-r from-brand-primary to-brand-primaryLight text-[17px] font-bold text-white disabled:opacity-40"
      >
        Concluir
      </button>
    </BottomSheet>
  );
}
