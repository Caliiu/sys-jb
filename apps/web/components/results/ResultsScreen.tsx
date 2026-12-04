'use client';

import Link from 'next/link';
import { FileText, House } from 'lucide-react';
import { useState } from 'react';
import { openReceiptPdf, type ReceiptPdfContent } from '@/lib/receipt-pdf';
import { ROUTES } from '@/lib/routes';
import ReceiptHeader from '../receipt/ReceiptHeader';
import ReceiptSections from '../receipt/ReceiptSections';
import SectionBar from '../section/SectionBar';
import { useTenant } from '../tenant/TenantProvider';
import type { BackAction } from '../ui/BackButton';
import { useToast } from '../ui/Toast';
import ResultsProgress from './ResultsProgress';

interface ResultsScreenProps {
  /** Volta para a escolha das extrações do dia, com as marcadas. */
  back: BackAction;
  /** Conteúdo do comprovante (resultsReceipt): o mesmo na tela e no PDF de "Compartilhar". */
  receipt: ReceiptPdfContent;
}

/** Resultados > Resultado loterias: resultado das extrações escolhidas no dia (número, grupo e bicho de cada prêmio). */
export default function ResultsScreen({ back, receipt }: ResultsScreenProps) {
  const tenant = useTenant();
  const toast = useToast();
  const [sharing, setSharing] = useState(false);
  async function share() {
    setSharing(true);
    try {
      if (!(await openReceiptPdf(tenant, receipt))) toast.show('Não foi possível gerar o PDF.');
    } catch {
      toast.show('Não foi possível gerar o PDF.');
    } finally {
      setSharing(false);
    }
  }
  return (
    <>
      <SectionBar title="Resultado" back={back}><ResultsProgress step={3} /></SectionBar>
      <main className="mx-2 my-3 overflow-hidden rounded-xl bg-white text-[15px] uppercase tracking-wide text-gray-900">
        <ReceiptHeader sellerId={receipt.sellerId} consultedAt={receipt.consultedAt} />
        <ReceiptSections sections={receipt.sections} />
      </main>
      <div className="mt-auto sticky bottom-0 space-y-2 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={sharing} onClick={share} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-green font-bold text-white disabled:opacity-60">
            <FileText className="size-4" aria-hidden /> Compartilhar
          </button>
          <Link href={ROUTES.home} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-buttonOrange font-bold text-white">
            <House className="size-4" aria-hidden /> Início
          </Link>
        </div>
        <Link href={ROUTES.lotteries} className="flex h-12 items-center justify-center rounded-xl bg-brand-button font-bold text-white">
          Apostar agora
        </Link>
      </div>
    </>
  );
}
