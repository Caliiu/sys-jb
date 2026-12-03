'use client';

import type { ReactNode } from 'react';
import { Headset } from 'lucide-react';
import { brandStyle } from '@/lib/brand-style';
import TenantLogo from '../tenant/TenantLogo';
import { useTenant } from '../tenant/TenantProvider';
import { useToast } from '../ui/Toast';
import { useOpenSupport } from '@/hooks/useOpenSupport';

/**
 * Moldura das telas de cadastro e login (visual do app original). White label: logo e cor
 * primária vêm da banca atual.
 */
export default function AuthLayout({ children, banner }: { children: ReactNode; banner?: ReactNode }) {
  const tenant = useTenant();
  const toast = useToast();
  const openSupport = useOpenSupport();

  return (
    <main data-brand-status-bar style={brandStyle(tenant)} className="app-shell flex min-h-dvh flex-col bg-[#f9f9fa] font-body text-slate-950">
      <div aria-hidden className="h-[env(safe-area-inset-top,0px)] shrink-0 bg-brand-primary" />
      <div
        className={`flex flex-col bg-gradient-to-b from-brand-primary via-brand-primaryLight to-brand-primary px-6 text-white ${banner ? 'min-h-48 justify-end pt-8 pb-12' : 'min-h-56 items-center justify-center pb-6'}`}
      >
        {banner ?? (tenant.logoUrl ? (
          <TenantLogo size={96} className="w-24 h-auto mx-auto shrink-0" />
        ) : (
          <span className="mx-auto shrink-0 text-center font-display text-[22px] leading-tight text-white">
            {tenant.name}
          </span>
        ))}
      </div>
      <div className="relative -mt-6 flex flex-1 flex-col rounded-t-[28px] bg-[#f9f9fa] px-6 pt-8">
        {children}

        <div className="mt-auto flex flex-col items-center gap-2 pt-10 pb-8">
          <button
            type="button"
            onClick={() => toast.comingSoon('Central de dúvidas')}
            className="text-slate-600 text-[13px] font-semibold"
          >
            Dúvidas?
          </button>
          <button
            type="button"
            onClick={openSupport}
            className="flex min-h-10 items-center gap-2 text-[14px] font-semibold"
          >
            <Headset className="size-5 text-brand-primary" aria-hidden />
            Fale com o suporte
          </button>
        </div>
      </div>
    </main>
  );
}
