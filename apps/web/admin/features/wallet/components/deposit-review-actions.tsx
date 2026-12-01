'use client';

import type { AdminDepositListItem } from '@sysjb/contracts';
import { useState } from 'react';
import { reviewDepositAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { Button } from '@/admin/components/ui/button';
import { formatBrl } from '@/lib/currency';
import { useWalletAction } from './use-wallet-action';

type Decision = 'approve' | 'reject';

/**
 * Recarga em análise: o Gerente libera o crédito ou recusa, depois de confirmar (é dinheiro). A API confere o perfil e a
 * situação de novo e audita.
 */
export function DepositReviewActions({ item }: { item: Pick<AdminDepositListItem, 'id' | 'amountCents' | 'user'> }) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const { busy, error, setError, run } = useWalletAction();
  const amount = formatBrl(item.amountCents);

  async function confirm() {
    if (!decision) return;
    const approve = decision === 'approve';
    const done = await run(
      () => reviewDepositAction(item.id, approve),
      approve ? 'Recarga aprovada: crédito liberado.' : 'Recarga recusada.',
    );
    if (done) setDecision(null);
  }

  return (
    <div className="flex flex-wrap gap-1.5 print:hidden">
      <Button size="sm" variant="outline" className="h-7" onClick={() => setDecision('approve')}>
        Aprovar
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-7 text-destructive hover:text-destructive"
        onClick={() => setDecision('reject')}
      >
        Recusar
      </Button>
      <ConfirmDialog
        open={decision !== null}
        onOpenChange={(open) => {
          if (busy) return;
          if (!open) setDecision(null);
          setError(null);
        }}
        title={decision === 'approve' ? 'Aprovar a recarga?' : 'Recusar a recarga?'}
        desc={
          <>
            <p>
              {decision === 'approve'
                ? `${amount} entram na carteira de ${item.user.name}. O Pix veio de outra conta (ou o gateway não disse de qual).`
                : `Nada é creditado a ${item.user.name}; a devolução de ${amount} ao pagador é feita fora do sistema.`}
            </p>
            {error && (
              <p role="alert" className="mt-2 text-destructive">
                {error}
              </p>
            )}
          </>
        }
        cancelBtnText="Cancelar"
        confirmText={decision === 'approve' ? 'Aprovar' : 'Recusar'}
        destructive={decision === 'reject'}
        isLoading={busy}
        handleConfirm={() => void confirm()}
      />
    </div>
  );
}
