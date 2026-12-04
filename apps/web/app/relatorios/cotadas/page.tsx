import { unauthorized } from 'next/navigation';
import ReceiptScreen from '@/components/receipt/ReceiptScreen';
import ReceiptSections from '@/components/receipt/ReceiptSections';
import PlayerShell from '@/components/section/PlayerShell';
import { TenantUnavailable } from '@/components/ui/Notice';
import { formatDateTimeSeconds } from '@/lib/datetime';
import type { ReceiptPdfContent } from '@/lib/receipt-pdf';
import { resolveRequest } from '@/lib/request-context';
import { ROUTES } from '@/lib/routes';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const ctx = await resolveRequest();
  if (!ctx.ok) return <TenantUnavailable hostname={ctx.hostname} message={ctx.message} />;
  if (!ctx.me) unauthorized();

  const receipt: ReceiptPdfContent = {
    title: 'Relatório cotadas',
    sellerId: ctx.me.displayId,
    consultedAt: formatDateTimeSeconds(new Date().toISOString()),
    sections: [
      [{ left: 'Relatório cotadas' }],
      [{ left: [{ text: 'Cotadas', bold: true }] }],
    ],
  };

  return (
    <PlayerShell tenant={ctx.tenant} inviteCode={ctx.me.inviteCode} surface="white">
      <ReceiptScreen title="Relatórios" back={{ href: ROUTES.reports, label: 'Voltar para relatórios' }} receipt={receipt}>
        <ReceiptSections sections={receipt.sections} />
      </ReceiptScreen>
    </PlayerShell>
  );
}
