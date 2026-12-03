'use client';

import {
  type AdminUserDetail,
  MAX_WALLET_CREDIT_CENTS,
  type PublicWallet,
  WALLET_CREDIT_BUCKETS,
  WALLET_DEBIT_BUCKETS,
  type WalletCreditBucket,
  type WalletDebitBucket,
} from '@sysjb/contracts';
import { useRouter } from 'next/navigation';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { toast } from 'sonner';
import { creditWalletAction, debitWalletAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { FieldError } from '@/admin/components/field-error';
import { MoneyInput } from '@/admin/components/money-input';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { formatBrl } from '@/lib/currency';
import { randomUuid } from '@/lib/uuid';

export type WalletOperation = 'credit' | 'debit';
type Bucket = WalletCreditBucket | WalletDebitBucket;

/** Nome de cada bolsa nos campos e na confirmação. */
export const WALLET_BUCKET_LABELS: Record<Bucket, string> = {
  balance: 'Saldo',
  bonus: 'Bônus',
  prizes: 'Prêmios (saque)',
  games: 'Games',
  games_prizes: 'Prêmios de Games',
};

/** Quanto há na bolsa (o que o débito pode tirar). Bônus não é debitável. */
export const bucketAvailable = (wallet: PublicWallet, bucket: Bucket): number =>
  ({
    balance: wallet.balanceJb,
    bonus: wallet.bonusJb,
    prizes: wallet.prizesJb,
    games: wallet.balanceGames,
    games_prizes: wallet.prizesGames,
  })[bucket];

const BUCKETS: Record<WalletOperation, readonly Bucket[]> = {
  credit: WALLET_CREDIT_BUCKETS,
  debit: WALLET_DEBIT_BUCKETS,
};

const NOTE_MIN = 3;
const NOTE_MAX = 200;

type Errors = Partial<Record<'amountCents' | 'note', string>>;

/**
 * Confere o lançamento antes da confirmação (a action e a API conferem de novo). O débito acima do disponível da
 * última leitura já para aqui; a API continua sendo a guarda de verdade (INSUFFICIENT_FUNDS).
 */
export function walletFormErrors(
  amountCents: number | null,
  note: string,
  debit?: { bucket: Bucket; available: number },
): Errors {
  const errors: Errors = {};
  if (!amountCents) errors.amountCents = 'Informe o valor.';
  else if (debit && amountCents > debit.available) {
    errors.amountCents = `Maior que o disponível em ${WALLET_BUCKET_LABELS[debit.bucket]} (${formatBrl(debit.available)} na última leitura).`;
  }
  const trimmed = note.trim().length;
  if (trimmed < NOTE_MIN || trimmed > NOTE_MAX)
    errors.note = `Informe o motivo (de ${NOTE_MIN} a ${NOTE_MAX} caracteres).`;
  return errors;
}

function Balance({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold tabular-nums">{formatBrl(cents)}</dd>
    </div>
  );
}

type UnitWalletProps = {
  unit: AdminUserDetail;
  /** `wallet.adjust`: sem ela, só os saldos (sem crédito nem débito). */
  canAdjust: boolean;
};

/**
 * Carteira da unidade: saldos e, com `wallet.adjust`, crédito ou débito manual com motivo e confirmação. Uma chave
 * por lançamento: repetir após uma falha reenvia a mesma (nunca lança duas vezes); mudar algo gera outra.
 */
export function UnitWallet({ unit, canAdjust }: UnitWalletProps) {
  const router = useRouter();
  const [wallet, setWallet] = useState(unit.wallet);
  const [operation, setOperation] = useState<WalletOperation>('credit');
  const [bucket, setBucket] = useState<Bucket>('balance');
  const [amount, setAmount] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const key = useRef<string | null>(null);

  const isDebit = operation === 'debit';
  const available = bucketAvailable(wallet, bucket);

  /** Qualquer mudança no lançamento pede uma chave nova. */
  const changed = () => {
    key.current = null;
    setFailure(null);
  };

  function chooseOperation(next: WalletOperation) {
    if (next === operation) return;
    changed();
    setOperation(next);
    if (!BUCKETS[next].includes(bucket)) setBucket('balance');
    setErrors({});
  }

  function review(event: FormEvent) {
    event.preventDefault();
    const found = walletFormErrors(amount, note, isDebit ? { bucket, available } : undefined);
    setErrors(found);
    if (Object.keys(found).length === 0) setConfirming(true);
  }

  async function confirm() {
    if (pending || !amount) return;
    key.current ??= randomUuid();
    setPending(true);
    setFailure(null);
    const body = { idempotencyKey: key.current, bucket, amountCents: amount, note: note.trim() };
    try {
      const result = isDebit ? await debitWalletAction(unit.id, body) : await creditWalletAction(unit.id, body);
      if (result.ok) {
        toast.success(
          isDebit
            ? `${formatBrl(amount)} debitados de ${WALLET_BUCKET_LABELS[bucket]}.`
            : `${formatBrl(amount)} creditados em ${WALLET_BUCKET_LABELS[bucket]}.`,
        );
        setWallet(result.data.wallet);
        setAmount(null);
        setNote('');
        key.current = null;
        setConfirming(false);
        router.refresh();
      } else if (result.code === 'SESSION_INVALID') {
        router.replace(ADMIN_ROUTES.login);
      } else if (result.code === 'INSUFFICIENT_FUNDS') {
        setFailure(
          `Saldo insuficiente em ${WALLET_BUCKET_LABELS[bucket]}: disponível ${formatBrl(available)} na última leitura.`,
        );
      } else {
        setFailure(result.fieldErrors ? Object.values(result.fieldErrors)[0]! : result.message);
      }
    } catch {
      setFailure('Não foi possível concluir. Tente novamente.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">
        Saldos da carteira
      </h3>
      <dl aria-label="Saldos da carteira" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Balance label="Saldo" cents={wallet.balanceJb} />
        <Balance label="Bônus" cents={wallet.bonusJb} />
        <Balance label="Prêmios (saque)" cents={wallet.prizesJb} />
        <Balance label="Games" cents={wallet.balanceGames} />
        <Balance label="Prêmios de Games" cents={wallet.prizesGames} />
      </dl>

      {canAdjust && (
        <form
          aria-label="Lançamento manual"
          onSubmit={review}
          noValidate
          className="flex flex-col gap-4 rounded-lg border p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">Lançamento manual</h3>
            <div role="group" aria-label="Operação" className="inline-flex rounded-md bg-muted p-0.5">
              {(['credit', 'debit'] as const).map((op) => (
                <Button
                  key={op}
                  type="button"
                  size="sm"
                  variant={operation === op ? (op === 'debit' ? 'destructive' : 'default') : 'ghost'}
                  aria-pressed={operation === op}
                  onClick={() => chooseOperation(op)}
                >
                  {op === 'debit' ? <ArrowUpRight aria-hidden /> : <ArrowDownLeft aria-hidden />}
                  {op === 'debit' ? 'Debitar' : 'Creditar'}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="wallet-bucket">{isDebit ? 'Debitar de' : 'Creditar em'}</Label>
              <Select
                value={bucket}
                onValueChange={(value) => {
                  changed();
                  setBucket(value as Bucket);
                  setErrors((current) => ({ ...current, amountCents: undefined }));
                }}
              >
                <SelectTrigger id="wallet-bucket" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BUCKETS[operation].map((id) => (
                    <SelectItem key={id} value={id}>
                      {WALLET_BUCKET_LABELS[id]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {isDebit && <p className="text-xs text-muted-foreground">Disponível: {formatBrl(available)}</p>}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="wallet-amount">Valor</Label>
              <MoneyInput
                id="wallet-amount"
                value={amount}
                maxCents={MAX_WALLET_CREDIT_CENTS}
                aria-invalid={!!errors.amountCents}
                aria-describedby={errors.amountCents ? 'wallet-amount-error' : undefined}
                onValueChange={(cents) => {
                  changed();
                  setAmount(cents);
                  setErrors((current) => ({ ...current, amountCents: undefined }));
                }}
              />
              <FieldError id="wallet-amount-error" message={errors.amountCents} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="wallet-note">Motivo</Label>
            <Input
              id="wallet-note"
              value={note}
              maxLength={NOTE_MAX}
              placeholder={isDebit ? 'Ex.: estorno de crédito lançado por engano' : 'Ex.: bônus de boas-vindas'}
              aria-invalid={!!errors.note}
              aria-describedby={errors.note ? 'wallet-note-error' : undefined}
              onChange={(event) => {
                changed();
                setNote(event.target.value);
                setErrors((current) => ({ ...current, note: undefined }));
              }}
            />
            <FieldError id="wallet-note-error" message={errors.note} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <p className="text-xs text-muted-foreground">
              Até {formatBrl(MAX_WALLET_CREDIT_CENTS)} por lançamento. O motivo fica no histórico da carteira.
            </p>
            <Button type="submit" variant={isDebit ? 'destructive' : 'default'}>
              {isDebit ? 'Revisar débito' : 'Revisar crédito'}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!pending) setConfirming(open);
        }}
        title={isDebit ? 'Confirmar débito' : 'Confirmar crédito'}
        desc={
          <p>
            {isDebit ? 'Debitar' : 'Creditar'} <strong>{formatBrl(amount ?? 0)}</strong> {isDebit ? 'de' : 'em'}{' '}
            {WALLET_BUCKET_LABELS[bucket]} de {unit.displayId} | {unit.name.toUpperCase()}?
          </p>
        }
        cancelBtnText="Cancelar"
        confirmText={pending ? 'Enviando…' : isDebit ? 'Debitar' : 'Creditar'}
        destructive={isDebit}
        isLoading={pending}
        handleConfirm={confirm}
      >
        {failure && (
          <Alert variant="destructive">
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        )}
      </ConfirmDialog>
    </div>
  );
}
