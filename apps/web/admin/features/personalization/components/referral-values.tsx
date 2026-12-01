'use client';

import type { AdminCommissionSettings } from '@sysjb/contracts';
import { Info } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { setReferralRateAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { FieldError } from '@/admin/components/field-error';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Badge } from '@/admin/components/ui/badge';
import { Button } from '@/admin/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { REFERRAL_RATE_HELP, commissionInputValue, formatCommission, parseReferralRate } from '@/lib/admin/commission';

/** % de promotor do exemplo (só ilustração; a de cada promotor fica no cadastro dele). */
const SAMPLE_PROMOTER_BPS = 700;

type ReferralValuesProps = {
  settings: AdminCommissionSettings;
  /** `commissions.manage`: altera; sem ela, só consulta. */
  canManage: boolean;
};

/**
 * Aba Valores: a % do "Indique e ganhe" da banca (X%, igual para todos), que soma com a % própria de cada promotor.
 * Alterar vale para as próximas apostas; tudo é auditado.
 */
export function ReferralValues({ settings, canManage }: ReferralValuesProps) {
  const router = useRouter();
  const [savedBps, setSavedBps] = useState(settings.referralCommissionBps);
  const [value, setValue] = useState(commissionInputValue(settings.referralCommissionBps));
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();

  const typedBps = parseReferralRate(value);
  const changed = typedBps === null || typedBps !== savedBps;
  // Exemplo com o que está na tela (se inválido, o salvo).
  const sampleBps = typedBps ?? savedBps;

  const requestSave = () => {
    setMessage(null);
    if (typedBps === null) {
      setError(REFERRAL_RATE_HELP);
      return;
    }
    setError(null);
    setConfirming(typedBps);
  };

  const save = () => {
    if (confirming === null) return;
    const bps = confirming;
    startTransition(async () => {
      const result = await setReferralRateAction(bps);
      setConfirming(null);
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setError(result.fieldErrors?.referralCommissionBps ?? null);
        setMessage(result.message);
        return;
      }
      setSavedBps(result.data.referralCommissionBps);
      setValue(commissionInputValue(result.data.referralCommissionBps));
      toast.success('Percentual do "Indique e ganhe" salvo.');
      router.refresh();
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card role="group" aria-label="Indique e ganhe">
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-2">
            <span>Indique e ganhe</span>
            <Badge variant="outline">{savedBps === 0 ? 'Desligado' : formatCommission(savedBps)}</Badge>
          </CardTitle>
          <CardDescription>
            Percentual que quem indica ganha sobre o que o indicado aposta. Igual para toda a banca; 0% desliga.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {canManage ? (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="referral-rate">Percentual (%)</Label>
                <div className="relative w-36">
                  <Input
                    id="referral-rate"
                    inputMode="decimal"
                    autoComplete="off"
                    className="pe-8 tabular-nums"
                    value={value}
                    disabled={pending}
                    aria-invalid={!!error}
                    aria-describedby={error ? 'referral-rate-error' : 'referral-rate-hint'}
                    onChange={(event) => {
                      setValue(event.target.value);
                      setError(null);
                      setMessage(null);
                    }}
                  />
                  <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-sm text-muted-foreground">
                    %
                  </span>
                </div>
                {!error && (
                  <p id="referral-rate-hint" className="text-xs text-muted-foreground">
                    {REFERRAL_RATE_HELP}
                  </p>
                )}
                <FieldError id="referral-rate-error" message={error ?? undefined} />
              </div>

              {message && (
                <Alert variant="destructive">
                  <AlertDescription>{message}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!changed || pending}
                  onClick={() => {
                    setValue(commissionInputValue(savedBps));
                    setError(null);
                    setMessage(null);
                  }}
                >
                  Descartar alterações
                </Button>
                <Button type="button" onClick={requestSave} disabled={!changed || pending}>
                  {pending ? 'Salvando…' : 'Salvar percentual'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm">
                Percentual atual: <strong>{formatCommission(savedBps)}</strong>
              </p>
              <p className="text-sm text-muted-foreground">Somente consulta: seu perfil não altera este percentual.</p>
            </>
          )}
        </CardContent>
      </Card>

      <Card role="group" aria-label="Como funciona">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="size-4" /> Como funciona
          </CardTitle>
          <CardDescription>Regras da comissão de indicação em Loterias e Fazendinha.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex list-disc flex-col gap-2 ps-5 text-sm">
            <li>
              <strong>Indicação:</strong> quem indicou ganha {formatCommission(sampleBps)} sobre as apostas do indicado.
              O percentual é o mesmo para toda a banca.
            </li>
            <li>
              <strong>Promotor:</strong> recebe o percentual da banca mais o próprio (definido no cadastro dele). Ex.:
              promotor com {formatCommission(SAMPLE_PROMOTER_BPS)} ganha {formatCommission(sampleBps)} +{' '}
              {formatCommission(SAMPLE_PROMOTER_BPS)} = {formatCommission(sampleBps + SAMPLE_PROMOTER_BPS)}.
            </li>
            <li>
              <strong>Quando paga:</strong> a comissão fica pendente na aposta e é paga na apuração do pule (depois do
              resultado).
            </li>
            <li>
              <strong>Sobre o quê:</strong> só a parte da aposta paga com dinheiro; a parte paga com bônus não gera
              comissão.
            </li>
          </ul>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && !pending && setConfirming(null)}
        title="Alterar o percentual do Indique e ganhe?"
        desc={`De ${formatCommission(savedBps)} para ${formatCommission(confirming ?? savedBps)}. Vale para as próximas apostas dos indicados, de todos os jogadores e promotores. A alteração fica registrada na auditoria.`}
        cancelBtnText="Cancelar"
        confirmText={pending ? 'Salvando…' : 'Alterar'}
        isLoading={pending}
        handleConfirm={save}
      />
    </div>
  );
}
