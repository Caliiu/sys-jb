'use client';

import { RefreshCw, EyeOff, Eye, AlertTriangle, ChevronRight, Gift } from 'lucide-react';
import type { PublicWallet } from '@sysjb/contracts';
import { useState } from 'react';
import { useWallet } from '@/hooks/useWallet';
import { formatCents } from '@/lib/currency';
import { balanceAmounts } from '@/lib/wallet';
import { useInvite } from './InviteProvider';

export default function BalanceCard({ initialWallet }: { initialWallet: PublicWallet }) {
  const [visible, setVisible] = useState(true);
  const { wallet, error, refresh } = useWallet(initialWallet);
  const { openInvite } = useInvite();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const amounts = balanceAmounts(wallet);

  // "—" em erro é proposital: nunca mostrar "0,00" quando na verdade não
  // sabemos o saldo (fetch falhou), pra não parecer que o dinheiro sumiu
  const amount = (cents: number) => {
    if (!visible) return '••••';
    if (error) return '—';
    return formatCents(cents);
  };

  async function handleRefresh() {
    setIsRefreshing(true);
    try {
      await refresh();
    } finally {
      setIsRefreshing(false);
    }
  }

  return (
    <section aria-label="Saldo" className="relative -mt-5 space-y-3 px-4 pb-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <span className="text-sm font-semibold text-slate-700">Saldo</span>

        <div className="flex items-center justify-between mt-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" aria-live="polite">
            <span className="flex items-center gap-1">
              <span className="text-[15px] font-bold text-gray-900">R$</span>
              <span className="text-[clamp(1.35rem,6vw,1.9rem)] font-extrabold leading-none text-gray-900 tabular-nums">{amount(amounts.main)}</span>
            </span>
            <span className="text-[11px] font-semibold text-brand-teal bg-brand-teal/10 border border-brand-teal/30 rounded-full px-2 py-0.5">
              BÔNUS + R$ {amount(amounts.bonus)}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              aria-label="Atualizar saldo"
              className={`size-9 rounded-full bg-slate-100 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-60 ${
                error ? 'ring-2 ring-brand-primary' : ''
              }`}
            >
              <RefreshCw
                aria-hidden
                className={`w-3.5 h-3.5 ${error ? 'text-brand-primary' : 'text-gray-600'} ${isRefreshing ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              aria-label={visible ? 'Ocultar saldo' : 'Mostrar saldo'}
              aria-pressed={!visible}
              className="size-9 rounded-full bg-slate-100 flex items-center justify-center active:scale-95 transition-transform"
            >
              {visible ? (
                <Eye className="w-3.5 h-3.5 text-gray-600" aria-hidden />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-gray-600" aria-hidden />
              )}
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2">
          <span className="text-[13px] text-gray-500">Disponível Games</span>
          <span className="text-[13px] font-bold text-gray-900 tabular-nums">R$ {amount(amounts.games)}</span>
        </div>

        {error && (
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-1.5 text-[11.5px] font-semibold text-brand-primary mt-2 disabled:opacity-60"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden />
            Não foi possível carregar seu saldo. Toque para tentar novamente.
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={openInvite}
        className="flex w-full items-center gap-3 rounded-2xl border border-brand-primary/20 bg-brand-primary/5 px-4 py-3 text-left text-brand-primary transition-transform active:scale-[0.98]"
      >
        <Gift className="size-5 shrink-0" aria-hidden />
        <span className="flex-1 text-sm font-bold">Ganhe convidando seus amigos</span>
        <ChevronRight className="size-4 shrink-0" aria-hidden />
      </button>
    </section>
  );
}
