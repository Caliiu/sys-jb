'use client';

import { Calculator, Clock, Moon, Sparkles } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ROUTES } from '@/lib/routes';
import { useToast } from '../ui/Toast';

const itemClass = 'flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl pt-2 pb-1.5';
const idleClass = 'text-slate-600 hover:bg-slate-50';

type Tool = 'prize' | 'horoscope' | 'overdue';

const LINKS: Array<{ id: Tool; label: string; href: string; icon: typeof Calculator }> = [
  { id: 'prize', label: 'Prêmio', href: ROUTES.prizeCalculator, icon: Calculator },
  { id: 'horoscope', label: 'Horóscopo', href: ROUTES.horoscope, icon: Sparkles },
  { id: 'overdue', label: 'Atrasados', href: ROUTES.overdue, icon: Clock },
];

const COMING_SOON = [{ label: 'Sonhos', icon: Moon }];

/**
 * Barra de ferramentas das Loterias: a opção ativa recebe a cor da banca.
 * Prêmio, Horóscopo e Atrasados abrem as páginas deles; Sonhos ainda avisa "em breve". `active` marca a ferramenta da
 * página atual; `above` fica fixo logo acima da barra (ex.: os signos do Horóscopo).
 */
export default function LotteryToolsNav({ active, above }: { active?: Tool; above?: ReactNode }) {
  const toast = useToast();

  return (
    <div className="fixed bottom-0 left-0 right-0 z-20 mx-auto max-w-[480px]">
      {above}
      <nav aria-label="Ferramentas" className="flex gap-1 border-t border-slate-100 bg-white px-1.5 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))]">
        {LINKS.map(({ id, label, href, icon: Icon }) => (
          <Link
            key={id}
            href={href}
            aria-current={active === id ? 'page' : undefined}
            className={`${itemClass} ${active === id ? 'bg-brand-primary text-white' : idleClass}`}
          >
            <Icon className="w-5 h-5" aria-hidden />
            <span className="text-[11px] font-semibold">{label}</span>
          </Link>
        ))}
        {COMING_SOON.map(({ label, icon: Icon }) => (
          <button key={label} type="button" onClick={() => toast.comingSoon(label)} className={`${itemClass} ${idleClass}`}>
            <Icon className="w-5 h-5" aria-hidden />
            <span className="text-[11px] font-semibold">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
