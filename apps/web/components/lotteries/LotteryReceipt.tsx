'use client';

import type { PlaceLotteryTicketsResponse, PublicWallet } from '@sysjb/contracts';
import { FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatBrl } from '@/lib/currency';
import { openReceiptPdf } from '@/lib/receipt-pdf';
import { lotteryShareLine, lotteryTicketCard, puleReceipt, ticketLotteryLabel } from '@/lib/report-receipts';
import BalancePill from '../fazendinha/BalancePill';
import SectionBar from '../section/SectionBar';
import { useTenant } from '../tenant/TenantProvider';
import { useToast } from '../ui/Toast';
import TicketCard, { ticketStamp } from './TicketCard';

interface LotteryReceiptProps {
  receipt: PlaceLotteryTicketsResponse;
  wallet: PublicWallet;
  /** Botão de baixo (laranja) e o voltar da barra: "Nova aposta" na compra, "Menu" no Repetir pule. */
  exitLabel: string;
  onExit: () => void;
  onQuickBet?: () => void;
  /** Avisos sobre o recibo (ex.: "Aposta realizada com sucesso"). */
  children?: ReactNode;
}

/** Recibo de uma compra de Loterias ou dos jogos da Caixa (um cartão por pule), com Compartilhar e a saída. */
export default function LotteryReceipt({ receipt, wallet, exitLabel, onExit, onQuickBet, children }: LotteryReceiptProps) {
  const toast = useToast();
  const tenant = useTenant();
  const cards = receipt.tickets.map(lotteryTicketCard);

  async function share() {
    const documents = cards.map((card) => puleReceipt(card, ticketStamp(card.stampIso)));
    const [first] = documents;
    if (first) {
      const document =
        documents.length === 1
          ? first
          : {
              ...first,
              title: 'Recibos das apostas',
              sections: documents.flatMap((pule) => [
                [{ left: pule.title, right: pule.consultedAt }],
                ...pule.sections,
              ]),
            };
      if (await openReceiptPdf(tenant, document)) return;
    }
    const text = receipt.tickets
      .map((t) =>
        [
          `${ticketLotteryLabel(t)} #${t.puleNumber}`,
          ...t.items.map(lotteryShareLine),
          `TOTAL: ${formatBrl(t.totalCents)}`,
        ].join('\n'),
      )
      .join('\n\n');
    try {
      if (navigator.share) return void (await navigator.share({ title: 'Recibo da aposta', text }));
      await navigator.clipboard.writeText(text);
      toast.show('Recibo copiado.');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) toast.show('Não foi possível compartilhar.');
    }
  }

  return (
    <>
      <SectionBar
        title="Sucesso"
        tone="success"
        back={{ onClick: onExit, label: exitLabel }}
        trailing={<BalancePill wallet={wallet} />}
      />
      <main className="px-2 py-3 pb-40 space-y-3">
        {cards.map((card) => (
          <TicketCard key={card.puleNumber} heading="RECIBO DA APOSTA" {...card} />
        ))}
      </main>
      <div className="fixed bottom-0 left-0 right-0 z-20 mx-auto max-w-[480px] space-y-2 bg-[#F4F6F6] px-2 pt-3 pb-3">
        <button
          type="button"
          onClick={share}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand-green text-[17px] font-bold text-white"
        >
          <FileText className="w-5 h-5" aria-hidden />
          Compartilhar
        </button>
        <div className="flex gap-2">
          {onQuickBet && (
            <button
              type="button"
              onClick={onQuickBet}
              className="h-14 flex-1 rounded-xl border-2 border-brand-buttonOrange bg-white text-[17px] font-bold text-brand-buttonOrange"
            >
              + PULE
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            className="h-14 flex-1 rounded-xl bg-brand-buttonOrange text-[17px] font-bold text-white"
          >
            {exitLabel}
          </button>
        </div>
      </div>
      {children}
    </>
  );
}
