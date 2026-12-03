'use client';

import { Inbox, Sparkles, Trash2 } from 'lucide-react';
import { caixaBoard } from '@/lib/caixa-picker';

const board = caixaBoard('quininha');
const card = 'rounded-2xl bg-white p-4 shadow-card';

interface QuininhaGuessesProps {
  modality: string;
  date: string;
  remaining: number;
  selected: string[];
  guesses: string[][];
  full: boolean;
  onNumber: (number: string) => void;
  onSurprise: () => void;
  onRemove: (index: number) => void;
}

export const surpriseClass =
  'flex items-center justify-center gap-2 rounded-xl bg-brand-primary/10 px-3 py-2 font-semibold text-brand-primary disabled:opacity-50';

export default function QuininhaGuesses({
  modality, date, remaining, selected, guesses, full, onNumber, onSurprise, onRemove,
}: QuininhaGuessesProps) {
  return (
    <>
      <section className={card} aria-label="Resumo dos palpites">
        <div className="flex flex-wrap justify-between gap-2 text-xs font-medium">
          <span className="rounded-full bg-brand-primary/10 px-2 py-1 text-brand-primary">{modality}</span>
          <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-600">{date}</span>
        </div>
        <div className="mt-3 flex justify-between border-t border-slate-100 pt-3 text-xs text-slate-600" aria-live="polite">
          <span>Dezenas restantes<strong className="block text-2xl text-brand-primary">{remaining}</strong></span>
          <span className="text-right">Palpites<strong className="block text-2xl text-slate-900">{guesses.length}</strong></span>
        </div>
      </section>
      <section className={card} aria-label="Volante">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Escolha as dezenas</h2>
          <button type="button" disabled={full} onClick={onSurprise} className={`${surpriseClass} text-xs`}>
            <Sparkles className="size-4" aria-hidden /> Surpresinha
          </button>
        </div>
        <ul className="mt-3 grid grid-cols-7 gap-1.5 sm:gap-2">
          {board.map((number) => {
            const marked = selected.includes(number);
            return (
              <li key={number}>
                <button
                  type="button"
                  aria-label={`Dezena ${number}`}
                  aria-pressed={marked}
                  disabled={full}
                  onClick={() => onNumber(number)}
                  className={`aspect-square w-full rounded-full border text-sm font-semibold shadow-sm disabled:opacity-60 ${
                    marked ? 'border-brand-primary bg-brand-primary text-white' : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {number}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className={card} aria-label="Meus palpites">
        <h2 className="flex items-center justify-between text-sm font-semibold">
          Meus palpites
          {guesses.length > 0 && <span className="rounded-full bg-brand-primary/10 px-2 py-1 text-xs text-brand-primary">{guesses.length}</span>}
        </h2>
        {guesses.length === 0 ? (
          <div className="grid justify-items-center gap-2 py-8 text-center text-sm text-slate-500">
            <Inbox className="size-9 rounded-full bg-slate-100 p-2" aria-hidden />
            Complete as dezenas para adicionar um palpite.
          </div>
        ) : (
          <ul className="mt-3 space-y-2">
            {guesses.map((guess, index) => (
              <li key={index} className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
                <div className="flex flex-1 flex-wrap gap-1">
                  {guess.map((number) => (
                    <span key={number} className="grid size-7 place-items-center rounded-full bg-brand-primary text-xs font-bold text-white">
                      {number}
                    </span>
                  ))}
                </div>
                <button type="button" onClick={() => onRemove(index)} aria-label={`Remover palpite ${index + 1}`} className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-brand-primary shadow-sm">
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
