'use client';

import { type AdminWithdrawalListItem, WITHDRAWAL_LIMITS } from '@sysjb/contracts';
import { type FormEvent, useId, useState } from 'react';
import { resolveWithdrawalAction, reviewWithdrawalAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { FieldError } from '@/admin/components/field-error';
import { Button } from '@/admin/components/ui/button';
import { Label } from '@/admin/components/ui/label';
import { Textarea } from '@/admin/components/ui/textarea';
import { formatBrl } from '@/lib/currency';
import { useWalletAction } from './use-wallet-action';

type Step = 'approve' | 'reject' | 'paid' | 'not-paid';

const NOTE_ERROR = `O motivo deve ter de ${WITHDRAWAL_LIMITS.noteMin} a ${WITHDRAWAL_LIMITS.noteMax} caracteres.`;

type WithdrawalActionsProps = {
  item: Pick<AdminWithdrawalListItem, 'id' | 'amountCents' | 'user' | 'providerTransactionId'>;
  /** 'review': aprovar ou recusar (em análise); 'resolve': concluir à mão um envio sem resposta. */
  mode: 'review' | 'resolve';
};

/**
 * Ações do Gerente num saque, sempre com confirmação (é dinheiro). Recusar pede o motivo (o jogador vê). Concluir à mão
 * é só depois de conferir no painel do gateway: marcar "não pago" um saque que foi pago devolve o valor e paga duas
 * vezes. A API confere o perfil e a situação de novo e audita.
 */
export function WithdrawalActions({ item, mode }: WithdrawalActionsProps) {
  const formId = useId();
  const noteId = useId();
  const [step, setStep] = useState<Step | null>(null);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const { busy, error, setError, run } = useWalletAction();
  const amount = formatBrl(item.amountCents);
  const reference = item.providerTransactionId ? ` (transação ${item.providerTransactionId})` : '';

  const open = (next: Step) => {
    setStep(next);
    setNote('');
    setNoteError(null);
    setError(null);
  };

  async function confirm() {
    if (!step) return;
    let done = false;
    if (step === 'approve') {
      done = await run(() => reviewWithdrawalAction(item.id, true), 'Saque aprovado: enviado ao gateway.');
    } else if (step === 'reject') {
      const trimmed = note.trim();
      if (trimmed.length < WITHDRAWAL_LIMITS.noteMin || trimmed.length > WITHDRAWAL_LIMITS.noteMax) {
        setNoteError(NOTE_ERROR);
        return;
      }
      done = await run(() => reviewWithdrawalAction(item.id, false, trimmed), 'Saque recusado: valor devolvido.');
    } else {
      const paid = step === 'paid';
      done = await run(
        () => resolveWithdrawalAction(item.id, paid),
        paid ? 'Saque concluído como pago.' : 'Saque concluído como não pago: valor devolvido.',
      );
    }
    if (done) setStep(null);
  }

  const texts: Record<Step, { title: string; desc: string; confirm: string; destructive: boolean }> = {
    approve: {
      title: 'Aprovar o saque?',
      desc: `O saque de ${amount} de ${item.user.name} vai para o gateway agora.`,
      confirm: 'Aprovar',
      destructive: false,
    },
    reject: {
      title: 'Recusar o saque?',
      desc: `O valor de ${amount} volta para os prêmios de ${item.user.name}. O motivo aparece para o jogador.`,
      confirm: 'Recusar',
      destructive: true,
    },
    paid: {
      title: 'Marcar como pago?',
      desc: `Confirme no painel do gateway que o saque de ${amount}${reference} FOI PAGO. Ele será concluído como pago.`,
      confirm: 'Marcar como pago',
      destructive: false,
    },
    'not-paid': {
      title: 'Marcar como não pago?',
      desc:
        `Confirme no painel do gateway que o saque de ${amount}${reference} NÃO FOI PAGO. O valor volta para os ` +
        `prêmios de ${item.user.name}; se ele tiver sido pago, o jogador recebe duas vezes.`,
      confirm: 'Marcar como não pago',
      destructive: true,
    },
  };
  const current = step ? texts[step] : null;

  function submitNote(event: FormEvent) {
    event.preventDefault();
    void confirm();
  }

  return (
    <div className="flex flex-wrap gap-1.5 print:hidden">
      {mode === 'review' ? (
        <>
          <Button size="sm" variant="outline" className="h-7" onClick={() => open('approve')}>
            Aprovar
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-destructive hover:text-destructive"
            onClick={() => open('reject')}
          >
            Recusar
          </Button>
        </>
      ) : (
        <>
          <Button size="sm" variant="outline" className="h-7" onClick={() => open('paid')}>
            Marcar como pago
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-destructive hover:text-destructive"
            onClick={() => open('not-paid')}
          >
            Marcar como não pago
          </Button>
        </>
      )}
      <ConfirmDialog
        open={step !== null}
        onOpenChange={(isOpen) => {
          if (busy) return;
          if (!isOpen) setStep(null);
        }}
        title={current?.title ?? ''}
        desc={
          <>
            <p>{current?.desc}</p>
            {error && (
              <p role="alert" className="mt-2 text-destructive">
                {error}
              </p>
            )}
          </>
        }
        cancelBtnText="Cancelar"
        confirmText={current?.confirm}
        destructive={current?.destructive}
        isLoading={busy}
        {...(step === 'reject' ? { form: formId } : { handleConfirm: () => void confirm() })}
      >
        {step === 'reject' && (
          <form id={formId} onSubmit={submitNote} noValidate className="grid gap-2">
            <Label htmlFor={noteId}>Motivo da recusa</Label>
            <Textarea
              id={noteId}
              value={note}
              maxLength={WITHDRAWAL_LIMITS.noteMax}
              aria-invalid={noteError ? true : undefined}
              aria-describedby={noteError ? `${noteId}-error` : undefined}
              onChange={(event) => {
                setNote(event.target.value);
                setNoteError(null);
              }}
              placeholder={`De ${WITHDRAWAL_LIMITS.noteMin} a ${WITHDRAWAL_LIMITS.noteMax} caracteres`}
            />
            <FieldError id={`${noteId}-error`} message={noteError ?? undefined} />
          </form>
        )}
      </ConfirmDialog>
    </div>
  );
}
