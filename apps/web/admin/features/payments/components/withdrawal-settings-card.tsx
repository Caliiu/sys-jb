'use client';

import { WITHDRAWAL_LIMITS, type WithdrawalSettings, withdrawalFee } from '@sysjb/contracts';
import { Info } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveWithdrawalSettingsAction } from '@/app/admin/actions';
import { FieldError } from '@/admin/components/field-error';
import { MoneyInput } from '@/admin/components/money-input';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { Button } from '@/admin/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { Switch } from '@/admin/components/ui/switch';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { commissionInputValue, parseReferralRate } from '@/lib/admin/commission';
import { formatBrl } from '@/lib/currency';

/** Formulário: valores em centavos (null = campo vazio); saques por dia e % da taxa como texto (o que foi digitado). */
export type WithdrawalForm = {
  enabled: boolean;
  minCents: number | null;
  maxCents: number | null;
  dailyCount: string;
  autoLimitCents: number;
  feeFixedCents: number;
  feePercent: string;
};

const toForm = (settings: WithdrawalSettings): WithdrawalForm => ({
  enabled: settings.enabled,
  minCents: settings.minCents,
  maxCents: settings.maxCents,
  dailyCount: String(settings.dailyCount),
  autoLimitCents: settings.autoLimitCents,
  feeFixedCents: settings.feeFixedCents,
  feePercent: commissionInputValue(settings.feePercentBps),
});

const feeBps = (text: string) => (text.trim() === '' ? 0 : parseReferralRate(text));
const dailyOf = (text: string) => (/^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : null);

const sameForm = (a: WithdrawalForm, b: WithdrawalForm) =>
  a.enabled === b.enabled &&
  a.minCents === b.minCents &&
  a.maxCents === b.maxCents &&
  dailyOf(a.dailyCount) === dailyOf(b.dailyCount) &&
  a.autoLimitCents === b.autoLimitCents &&
  a.feeFixedCents === b.feeFixedCents &&
  feeBps(a.feePercent) === feeBps(b.feePercent);

const RANGE = `Entre ${formatBrl(WITHDRAWAL_LIMITS.minCents)} e ${formatBrl(WITHDRAWAL_LIMITS.maxCents)}.`;

/** Problemas do formulário por campo (chaves da API: minCents, feePercentBps...); vazio = válido. Espelha a API. */
export function validateWithdrawalForm(form: WithdrawalForm): Record<string, string> {
  const errors: Record<string, string> = {};
  const inRange = (cents: number | null) =>
    cents !== null && cents >= WITHDRAWAL_LIMITS.minCents && cents <= WITHDRAWAL_LIMITS.maxCents;
  if (!inRange(form.minCents)) errors.minCents = RANGE;
  if (!inRange(form.maxCents)) errors.maxCents = RANGE;
  if (!errors.minCents && !errors.maxCents && form.minCents! > form.maxCents!) {
    errors.minCents = 'O mínimo não pode passar do máximo.';
  }
  const daily = dailyOf(form.dailyCount);
  if (daily === null || daily < 1 || daily > WITHDRAWAL_LIMITS.maxDailyCount) {
    errors.dailyCount = `De 1 a ${WITHDRAWAL_LIMITS.maxDailyCount} saques por dia.`;
  }
  if (form.autoLimitCents < 0 || form.autoLimitCents > WITHDRAWAL_LIMITS.maxCents) {
    errors.autoLimitCents = `Até ${formatBrl(WITHDRAWAL_LIMITS.maxCents)}.`;
  } else if (form.maxCents !== null && form.autoLimitCents > form.maxCents) {
    errors.autoLimitCents = 'O limite automático não pode passar do máximo.';
  }
  if (form.feeFixedCents < 0 || form.feeFixedCents > WITHDRAWAL_LIMITS.maxFeeFixedCents) {
    errors.feeFixedCents = `Taxa fixa de até ${formatBrl(WITHDRAWAL_LIMITS.maxFeeFixedCents)}.`;
  }
  const bps = feeBps(form.feePercent);
  if (bps === null || bps > WITHDRAWAL_LIMITS.maxFeePercentBps) {
    errors.feePercentBps = 'Entre 0% e 100%, com até 2 casas decimais.';
  }
  return errors;
}

/** O que vai para a API (só depois de validar). */
export const toWithdrawalSettings = (form: WithdrawalForm): WithdrawalSettings => ({
  enabled: form.enabled,
  minCents: form.minCents ?? 0,
  maxCents: form.maxCents ?? 0,
  dailyCount: dailyOf(form.dailyCount) ?? 0,
  autoLimitCents: form.autoLimitCents,
  feeFixedCents: form.feeFixedCents,
  feePercentBps: feeBps(form.feePercent) ?? 0,
});

const SAMPLE_CENTS = 10_000;

type WithdrawalSettingsCardProps = {
  settings: WithdrawalSettings;
  /** `payments.manage`: altera; sem ela, só consulta. */
  canManage: boolean;
};

/**
 * Saques: liga/pausa, mínimo, máximo, quantos por dia, até quanto vai direto ao gateway (acima, o Gerente aprova em
 * Carteira > Saques) e a taxa do gateway, que é custo da banca: o cliente sempre recebe o valor pedido inteiro.
 */
export function WithdrawalSettingsCard({ settings, canManage }: WithdrawalSettingsCardProps) {
  const router = useRouter();
  const [saved, setSaved] = useState(() => toForm(settings));
  const [form, setForm] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const readOnly = !canManage || pending;
  const changed = !sameForm(form, saved);

  const update = (patch: Partial<WithdrawalForm>, errorKey?: string) => {
    setForm((current) => ({ ...current, ...patch }));
    if (errorKey) {
      setErrors((current) => {
        const next = { ...current };
        delete next[errorKey];
        return next;
      });
    }
    setMessage(null);
  };

  const discard = () => {
    setForm(saved);
    setErrors({});
    setMessage(null);
  };

  const save = () => {
    const invalid = validateWithdrawalForm(form);
    setErrors(invalid);
    setMessage(null);
    if (Object.keys(invalid).length > 0) return;
    startTransition(async () => {
      const result = await saveWithdrawalSettingsAction(toWithdrawalSettings(form));
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setErrors(result.fieldErrors ?? {});
        setMessage(result.message);
        return;
      }
      const next = toForm(result.data);
      setSaved(next);
      setForm(next);
      toast.success('Limites de saque salvos.');
      router.refresh();
    });
  };

  const sampleBps = feeBps(form.feePercent);
  const sampleFee =
    sampleBps === null
      ? null
      : withdrawalFee(SAMPLE_CENTS, { feeFixedCents: form.feeFixedCents, feePercentBps: sampleBps });

  const moneyField = (
    key: 'minCents' | 'maxCents' | 'autoLimitCents' | 'feeFixedCents',
    label: string,
    hint: string,
    maxCents: number,
    allowZero = false,
  ) => {
    const fieldId = `withdrawal-${key}`;
    const error = errors[key];
    return (
      <div className="flex flex-col gap-2">
        <Label htmlFor={fieldId}>{label}</Label>
        <MoneyInput
          id={fieldId}
          value={form[key]}
          maxCents={maxCents}
          allowZero={allowZero}
          onValueChange={(cents) => update({ [key]: allowZero ? (cents ?? 0) : cents }, key)}
          disabled={readOnly}
          aria-invalid={!!error}
          aria-describedby={`${fieldId}-hint${error ? ` ${fieldId}-error` : ''}`}
        />
        <p id={`${fieldId}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
        <FieldError id={`${fieldId}-error`} message={error} />
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card role="group" aria-label="Limites de saque">
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              Limites de saque
              <span className="flex items-center gap-2 text-sm font-normal">
                <Label htmlFor="withdrawal-enabled">Saques liberados</Label>
                <Switch
                  id="withdrawal-enabled"
                  checked={form.enabled}
                  disabled={readOnly}
                  onCheckedChange={(enabled) => update({ enabled })}
                />
              </span>
            </CardTitle>
            <CardDescription>
              {form.enabled
                ? 'Os jogadores podem pedir saque dos prêmios dentro destes limites.'
                : 'Saques pausados: nenhum jogador consegue pedir saque.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {moneyField(
              'minCents',
              'Mínimo por saque',
              'Menor valor que o jogador pode sacar.',
              WITHDRAWAL_LIMITS.maxCents,
            )}
            {moneyField('maxCents', 'Máximo por saque', 'Maior valor de um único saque.', WITHDRAWAL_LIMITS.maxCents)}
            <div className="flex flex-col gap-2">
              <Label htmlFor="withdrawal-dailyCount">Saques por dia</Label>
              <Input
                id="withdrawal-dailyCount"
                inputMode="numeric"
                autoComplete="off"
                className="tabular-nums"
                value={form.dailyCount}
                disabled={readOnly}
                aria-invalid={!!errors.dailyCount}
                aria-describedby={`withdrawal-dailyCount-hint${errors.dailyCount ? ' withdrawal-dailyCount-error' : ''}`}
                onChange={(event) =>
                  update({ dailyCount: event.target.value.replace(/\D/g, '').slice(0, 3) }, 'dailyCount')
                }
              />
              <p id="withdrawal-dailyCount-hint" className="text-xs text-muted-foreground">
                Por jogador, no dia (Brasília). Cancelados, recusados e falhos não contam.
              </p>
              <FieldError id="withdrawal-dailyCount-error" message={errors.dailyCount} />
            </div>
            {moneyField(
              'autoLimitCents',
              'Limite automático',
              'Até este valor o saque vai direto ao gateway; acima, fica em análise para o Gerente aprovar. R$ 0,00 = todos os saques vão para análise.',
              WITHDRAWAL_LIMITS.maxCents,
              true,
            )}
          </CardContent>
        </Card>

        <Card role="group" aria-label="Taxa do gateway (custo da banca)">
          <CardHeader>
            <CardTitle>Taxa do gateway (custo da banca)</CardTitle>
            <CardDescription>
              Quanto o gateway cobra da banca por saque pago. Só entra nos relatórios como custo.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert>
              <Info />
              <AlertTitle>O cliente recebe o valor cheio</AlertTitle>
              <AlertDescription>A taxa é paga pela banca e nunca é descontada do jogador.</AlertDescription>
            </Alert>
            <div className="grid gap-4 sm:grid-cols-2">
              {moneyField(
                'feeFixedCents',
                'Taxa fixa por saque',
                'R$ 0,00 = sem taxa fixa.',
                WITHDRAWAL_LIMITS.maxFeeFixedCents,
                true,
              )}
              <div className="flex flex-col gap-2">
                <Label htmlFor="withdrawal-feePercentBps">Taxa percentual</Label>
                <div className="relative">
                  <Input
                    id="withdrawal-feePercentBps"
                    inputMode="decimal"
                    autoComplete="off"
                    className="pe-8 tabular-nums"
                    value={form.feePercent}
                    disabled={readOnly}
                    aria-invalid={!!errors.feePercentBps}
                    aria-describedby={`withdrawal-feePercentBps-hint${errors.feePercentBps ? ' withdrawal-feePercentBps-error' : ''}`}
                    onChange={(event) => update({ feePercent: event.target.value }, 'feePercentBps')}
                  />
                  <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-sm text-muted-foreground">
                    %
                  </span>
                </div>
                <p id="withdrawal-feePercentBps-hint" className="text-xs text-muted-foreground">
                  Sobre o valor do saque. 0% = sem taxa percentual.
                </p>
                <FieldError id="withdrawal-feePercentBps-error" message={errors.feePercentBps} />
              </div>
            </div>
            <p className="text-sm" aria-label="Exemplo da taxa">
              {sampleFee === null
                ? 'Informe uma taxa percentual válida para ver o exemplo.'
                : `Exemplo: saque de ${formatBrl(SAMPLE_CENTS)} → banca paga ${formatBrl(sampleFee)} ao gateway; o cliente recebe ${formatBrl(SAMPLE_CENTS)}.`}
            </p>
          </CardContent>
        </Card>
      </div>

      {message && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}

      {canManage && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={discard} disabled={!changed || pending}>
            Descartar alterações
          </Button>
          <Button type="button" onClick={save} disabled={!changed || pending}>
            {pending ? 'Salvando…' : 'Salvar saques'}
          </Button>
        </div>
      )}
    </div>
  );
}
