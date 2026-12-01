'use client';

import {
  DEPOSIT_BONUS_LIMITS,
  type DepositBonusOffer,
  type DepositBonusRule,
  type DepositBonusSettings,
  depositBonusFor,
} from '@sysjb/contracts';
import { CalendarDays, Gift, Info, Trophy, UserPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveDepositBonusSettingsAction } from '@/app/admin/actions';
import { FieldError } from '@/admin/components/field-error';
import { Main } from '@/admin/components/layout/main';
import { MoneyInput } from '@/admin/components/money-input';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { Badge } from '@/admin/components/ui/badge';
import { Button } from '@/admin/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { Switch } from '@/admin/components/ui/switch';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { commissionInputValue, formatCommission, parseReferralRate } from '@/lib/admin/commission';
import { formatBrl } from '@/lib/currency';
// "Como funciona" desativado a pedido; para voltar, descomente este import e o uso no fim da página.
// import { BonusHowItWorks } from './components/bonus-how-it-works';

type RuleKey = 'firstDeposit' | 'daily' | 'federal';

/** Regras na ordem da tela: chave do formulário, regra da API (desempate), título e quando vale. */
const RULES: ReadonlyArray<{ key: RuleKey; rule: DepositBonusRule; title: string; hint: string; icon: typeof Gift }> = [
  {
    key: 'firstDeposit',
    rule: 'FIRST_DEPOSIT',
    title: 'Primeira recarga',
    hint: 'Vale na primeira recarga da conta.',
    icon: UserPlus,
  },
  {
    key: 'daily',
    rule: 'DAILY',
    title: 'Primeira recarga do dia',
    hint: 'Vale na primeira recarga de cada dia.',
    icon: CalendarDays,
  },
  {
    key: 'federal',
    rule: 'FEDERAL',
    title: 'Recarga em dia de Federal',
    hint: 'Vale na primeira recarga do dia, quando há sorteio da Federal.',
    icon: Trophy,
  },
];

/** Formulário: a % fica como texto (o que foi digitado); teto e mínimo em centavos (null = campo vazio). */
type RuleForm = { enabled: boolean; rate: string; maxCents: number | null };
type BonusForm = { minDepositCents: number | null } & Record<RuleKey, RuleForm>;

const toForm = (settings: DepositBonusSettings): BonusForm => ({
  minDepositCents: settings.minDepositCents,
  ...(Object.fromEntries(
    RULES.map(({ key }) => [
      key,
      {
        enabled: settings[key].enabled,
        rate: commissionInputValue(settings[key].bps),
        maxCents: settings[key].maxCents,
      },
    ]),
  ) as Record<RuleKey, RuleForm>),
});

const sameForm = (a: BonusForm, b: BonusForm) =>
  a.minDepositCents === b.minDepositCents &&
  RULES.every(
    ({ key }) =>
      a[key].enabled === b[key].enabled &&
      parseReferralRate(a[key].rate) === parseReferralRate(b[key].rate) &&
      (a[key].maxCents ?? 0) === (b[key].maxCents ?? 0),
  );

const RATE_HELP = 'Entre 0% e 100%, com até 2 casas decimais.';

/**
 * Problemas do formulário por campo (as chaves são as da API: "minDepositCents", "daily.bps"...); vazio = válido.
 * Regra pausada pode ficar zerada; ativa exige % e teto maiores que zero (o servidor confere de novo).
 */
export function validateBonusForm(form: BonusForm): Record<string, string> {
  const errors: Record<string, string> = {};
  const min = form.minDepositCents;
  if (min === null || min < DEPOSIT_BONUS_LIMITS.minDepositMinCents || min > DEPOSIT_BONUS_LIMITS.minDepositMaxCents) {
    errors.minDepositCents = `Entre ${formatBrl(DEPOSIT_BONUS_LIMITS.minDepositMinCents)} e ${formatBrl(DEPOSIT_BONUS_LIMITS.minDepositMaxCents)}.`;
  }
  for (const { key } of RULES) {
    const rule = form[key];
    const bps = rule.rate.trim() === '' ? 0 : parseReferralRate(rule.rate);
    if (bps === null || bps > DEPOSIT_BONUS_LIMITS.maxBps) errors[`${key}.bps`] = RATE_HELP;
    else if (rule.enabled && bps === 0) errors[`${key}.bps`] = 'Informe a % do bônus para ativar a regra.';
    if (rule.enabled && !rule.maxCents) errors[`${key}.maxCents`] = 'Informe o teto do bônus para ativar a regra.';
  }
  return errors;
}

/** O que vai para a API (só depois de validar). Campo de % vazio em regra pausada = 0%. */
const toSettings = (form: BonusForm): DepositBonusSettings => ({
  minDepositCents: form.minDepositCents ?? 0,
  ...(Object.fromEntries(
    RULES.map(({ key }) => [
      key,
      {
        enabled: form[key].enabled,
        bps: form[key].rate.trim() === '' ? 0 : (parseReferralRate(form[key].rate) ?? 0),
        maxCents: form[key].maxCents ?? 0,
      },
    ]),
  ) as Record<RuleKey, DepositBonusSettings[RuleKey]>),
});

/** Situações da simulação: as regras que valem em cada uma (na ordem de desempate da API). */
const SCENARIOS: ReadonlyArray<{ label: string; keys: RuleKey[] }> = [
  { label: 'Primeira recarga da conta', keys: ['firstDeposit', 'daily'] },
  { label: 'Primeira do dia, em dia de Federal', keys: ['federal', 'daily'] },
  { label: 'Primeira do dia', keys: ['daily'] },
];

const SAMPLE_DEFAULT_CENTS = 10_000;

type DepositBonusProps = {
  settings: DepositBonusSettings;
  /** `commissions.manage`: altera; sem ela, só consulta. */
  canManage: boolean;
};

/** Configurações da Operação > Bônus: as regras do bônus de recarga de Loterias e a recarga mínima. */
export function DepositBonus({ settings, canManage }: DepositBonusProps) {
  const router = useRouter();
  const [saved, setSaved] = useState(() => toForm(settings));
  const [form, setForm] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [sampleCents, setSampleCents] = useState<number | null>(SAMPLE_DEFAULT_CENTS);
  const [pending, startTransition] = useTransition();

  const readOnly = !canManage || pending;
  const changed = !sameForm(form, saved);
  const activeCount = RULES.filter(({ key }) => saved[key].enabled).length;

  const clearErrors = (keys: string[]) => {
    setErrors((current) => {
      const next = { ...current };
      for (const key of keys) delete next[key];
      return next;
    });
    setMessage(null);
  };
  const updateRule = (key: RuleKey, patch: Partial<RuleForm>) => {
    setForm((current) => ({ ...current, [key]: { ...current[key], ...patch } }));
    // Ligar/desligar muda o que é obrigatório: limpa os dois avisos da regra.
    clearErrors(
      'enabled' in patch ? [`${key}.bps`, `${key}.maxCents`] : 'rate' in patch ? [`${key}.bps`] : [`${key}.maxCents`],
    );
  };

  const discard = () => {
    setForm(saved);
    setErrors({});
    setMessage(null);
  };

  const save = () => {
    const invalid = validateBonusForm(form);
    setErrors(invalid);
    setMessage(null);
    if (Object.keys(invalid).length > 0) return;
    startTransition(async () => {
      const result = await saveDepositBonusSettingsAction(toSettings(form));
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setErrors(result.fieldErrors ?? {});
        setMessage(result.message);
        return;
      }
      const next = toForm(result.data);
      setSaved(next);
      setForm(next);
      toast.success('Bônus de recarga salvo.');
      router.refresh();
    });
  };

  // Simulação com o que está na tela (regras com % válida e teto; inválidas ficam de fora).
  const offers = (keys: RuleKey[]): DepositBonusOffer[] =>
    keys.flatMap((key) => {
      const rule = form[key];
      const bps = parseReferralRate(rule.rate);
      const meta = RULES.find((item) => item.key === key)!;
      return rule.enabled && bps && rule.maxCents ? [{ rule: meta.rule, bps, maxCents: rule.maxCents }] : [];
    });
  const titleOf = (rule: DepositBonusRule) => RULES.find((item) => item.rule === rule)!.title;
  const minDeposit = form.minDepositCents ?? DEPOSIT_BONUS_LIMITS.minDepositMinCents;

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Bônus</h1>
          <p className="text-muted-foreground">
            Bônus de recarga de Loterias: o percentual e o teto de cada regra e a recarga mínima para ganhar.
          </p>
        </div>
        <Badge variant="outline">
          {activeCount} de {RULES.length} regras ativas
        </Badge>
      </div>

      <Alert>
        <Info />
        <AlertTitle>Bônus não cumulativos</AlertTitle>
        <AlertDescription>
          Cada recarga ganha só o maior bônus entre as regras ativas que valem para ela.
        </AlertDescription>
      </Alert>

      {!canManage && (
        <p className="text-sm text-muted-foreground">Somente consulta: seu perfil não altera o bônus de recarga.</p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {RULES.map(({ key, title, hint, icon: Icon }) => {
          const rule = form[key];
          const id = `bonus-${key}`;
          const bpsError = errors[`${key}.bps`];
          const maxError = errors[`${key}.maxCents`];
          return (
            <Card key={key} role="group" aria-label={title}>
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Icon className="size-4" /> {title}
                  </span>
                  <Switch
                    id={`${id}-enabled`}
                    aria-label={`Regra ${title} ativa`}
                    checked={rule.enabled}
                    disabled={readOnly}
                    onCheckedChange={(enabled) => updateRule(key, { enabled })}
                  />
                </CardTitle>
                <CardDescription>
                  {hint} {rule.enabled ? 'Ativa.' : 'Pausada.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`${id}-rate`}>Bônus (%)</Label>
                  <div className="relative">
                    <Input
                      id={`${id}-rate`}
                      inputMode="decimal"
                      autoComplete="off"
                      className="pe-8 tabular-nums"
                      value={rule.rate}
                      disabled={readOnly}
                      aria-invalid={!!bpsError}
                      aria-describedby={bpsError ? `${id}-rate-error` : undefined}
                      onChange={(event) => updateRule(key, { rate: event.target.value })}
                    />
                    <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-sm text-muted-foreground">
                      %
                    </span>
                  </div>
                  <FieldError id={`${id}-rate-error`} message={bpsError} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`${id}-max`}>Teto do bônus</Label>
                  <MoneyInput
                    id={`${id}-max`}
                    value={rule.maxCents}
                    maxCents={DEPOSIT_BONUS_LIMITS.maxCapCents}
                    onValueChange={(maxCents) => updateRule(key, { maxCents })}
                    disabled={readOnly}
                    aria-invalid={!!maxError}
                    aria-describedby={maxError ? `${id}-max-error` : undefined}
                  />
                  <FieldError id={`${id}-max-error`} message={maxError} />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-4">
        <Card role="group" aria-label="Recarga mínima">
          <CardHeader>
            <CardTitle>Recarga mínima</CardTitle>
            <CardDescription>Abaixo deste valor a recarga não ganha bônus. Vale para todas as regras.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Label htmlFor="bonus-min-deposit">Recarga mínima para ganhar bônus</Label>
            <MoneyInput
              id="bonus-min-deposit"
              value={form.minDepositCents}
              maxCents={DEPOSIT_BONUS_LIMITS.minDepositMaxCents}
              onValueChange={(minDepositCents) => {
                setForm((current) => ({ ...current, minDepositCents }));
                clearErrors(['minDepositCents']);
              }}
              disabled={readOnly}
              aria-invalid={!!errors.minDepositCents}
              aria-describedby={errors.minDepositCents ? 'bonus-min-deposit-error' : undefined}
            />
            <FieldError id="bonus-min-deposit-error" message={errors.minDepositCents} />
          </CardContent>
        </Card>

        <Card role="group" aria-label="Simulação">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gift className="size-4" /> Simulação
            </CardTitle>
            <CardDescription>Quanto uma recarga ganharia com os valores da tela (ainda não salvos).</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="grid gap-2 rounded-lg border bg-muted/40 p-4">
              <Label htmlFor="bonus-sample">Valor da recarga</Label>
              <div className="w-full sm:max-w-xs">
                <MoneyInput
                  id="bonus-sample"
                  value={sampleCents}
                  maxCents={DEPOSIT_BONUS_LIMITS.minDepositMaxCents}
                  onValueChange={setSampleCents}
                />
              </div>
            </div>
            <ul className="grid gap-3 text-sm lg:grid-cols-3" aria-label="Bônus simulado" aria-live="polite">
              {SCENARIOS.map(({ label, keys }) => {
                const valid = offers(keys);
                const best =
                  sampleCents === null
                    ? null
                    : depositBonusFor(sampleCents, { offers: valid, minDepositCents: minDeposit });
                const bps = best && valid.find((offer) => offer.rule === best.rule)!.bps;
                return (
                  <li key={label} className="flex flex-col gap-2 rounded-lg border p-4">
                    <span className="font-medium">{label}</span>
                    {best && bps ? (
                      <span className="flex flex-col gap-1 tabular-nums">
                        <span className="text-lg font-semibold text-primary">bônus {formatBrl(best.amountCents)}</span>
                        <span className="text-xs text-muted-foreground">
                          {titleOf(best.rule)} · {formatCommission(bps)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">sem bônus</span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted-foreground">
              Outras recargas do dia não ganham bônus. Recargas do cassino nunca ganham.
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
            {pending ? 'Salvando…' : 'Salvar bônus'}
          </Button>
        </div>
      )}

      {/* <BonusHowItWorks /> */}
    </Main>
  );
}
