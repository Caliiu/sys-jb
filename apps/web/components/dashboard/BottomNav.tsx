'use client';

import Link from 'next/link';
import { BarChart2, FileText, DollarSign, Award } from 'lucide-react';
import PixIcon from '../icons/PixIcon';
import { ROUTES } from '@/lib/routes';
import { useToast } from '../ui/Toast';

interface Tab {
  label: string;
  icon: typeof BarChart2;
  /** Sem rota, a aba avisa que a funcionalidade vem em breve. */
  to?: string;
}

const LEFT_TABS: Tab[] = [
  { label: 'Resultados', icon: BarChart2, to: ROUTES.results },
  { label: 'Relatórios', icon: FileText, to: ROUTES.reports },
];

const RIGHT_TABS: Tab[] = [
  { label: 'Saque', icon: DollarSign, to: ROUTES.withdrawals },
  { label: 'Premiadas', icon: Award, to: ROUTES.prizes },
];

const tabClass = 'flex flex-col items-center justify-center gap-1 flex-1 pt-2.5 pb-2';

/** Navegação inferior. Abas sem página ainda avisam "em breve". */
export default function BottomNav() {
  const toast = useToast();

  const renderTab = ({ label, icon: Icon, to }: Tab) => {
    const content = (
      <>
        <Icon className="size-5 text-white" strokeWidth={2} aria-hidden />
        <span className="text-[10px] font-medium text-white">{label}</span>
      </>
    );
    return to ? (
      <Link key={label} href={to} className={tabClass}>
        {content}
      </Link>
    ) : (
      <button key={label} type="button" onClick={() => toast.comingSoon(label)} className={tabClass}>
        {content}
      </button>
    );
  };

  return (
    <nav
      aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-[480px] items-center bg-gradient-to-br from-brand-primary to-brand-primaryDark pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_26px_rgba(15,23,42,0.08)]"
    >
      {LEFT_TABS.map(renderTab)}

      <div className="flex flex-col items-center justify-center flex-1 pt-2.5 pb-2 relative">
        <Link
          href={ROUTES.pixTopUp}
          aria-label="Recarga Pix"
          className="absolute -top-4 flex size-[52px] items-center justify-center rounded-full border-2 border-[#7bd2c9] bg-gradient-to-b from-[#25b4a8] to-[#119d91] text-white shadow-sm transition-transform active:scale-95"
        >
          <PixIcon className="size-6" aria-hidden />
        </Link>
        <span className="mt-9 text-[10px] font-semibold text-white" aria-hidden>
          Recarga Pix
        </span>
      </div>

      {RIGHT_TABS.map(renderTab)}
    </nav>
  );
}
