'use client';

import type { HomeLayoutCard } from '@sysjb/contracts';
import { Calculator, CalendarDays, Moon, Sun, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { ROUTES } from '@/lib/routes';
import { useToast } from '../ui/Toast';
import { arrangeCards } from './modality-tiles';

/** Sem rota, o atalho avisa que a ferramenta vem em breve. */
const ITEMS: Array<{ id: string; label: string; icon: LucideIcon; href?: string }> = [
  { id: 'horoscopo', label: 'Horóscopo', icon: Sun, href: `${ROUTES.horoscope}?origem=inicio` },
  { id: 'calcular', label: 'Calcular', icon: Calculator, href: `${ROUTES.prizeCalculator}?origem=inicio` },
  { id: 'sonhos', label: 'Sonhos', icon: Moon },
  { id: 'atrasados', label: 'Atrasados', icon: CalendarDays, href: `${ROUTES.overdue}?origem=inicio` },
];

const tileClass =
  'flex min-w-0 flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 py-3 shadow-sm transition-transform active:scale-[0.97]';

/** Atalhos; `cards` = ordem e visibilidade definidas pelo Gerente. Com menos de 4, os que sobram ocupam a linha. */
export default function UtilityTiles({ cards }: { cards?: HomeLayoutCard[] }) {
  const toast = useToast();
  const items = arrangeCards(ITEMS, (item) => item.id, cards);
  if (items.length === 0) return null;

  return (
    <div className="grid gap-2 px-4" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map(({ label, icon: Icon, href }) => {
        const content = (
          <>
            <Icon className="size-5 text-brand-primary" aria-hidden />
            <span className="px-1 text-center text-[10.5px] font-semibold leading-none text-slate-800">{label}</span>
          </>
        );
        return href ? (
          <Link key={label} href={href} className={tileClass}>
            {content}
          </Link>
        ) : (
          <button key={label} type="button" onClick={() => toast.comingSoon(label)} className={tileClass}>
            {content}
          </button>
        );
      })}
    </div>
  );
}
