'use client';

import {
  type AdminQuoteTableSummary,
  type AdminDraw,
  type AdminPromoterOption,
  type AdminUserDetail,
  MAX_DAILY_LIMIT_CENTS,
  UNIT_TYPES,
  UNIT_TYPE_LABELS,
  type UnitType,
} from '@sysjb/contracts';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { setUnitStatusAction, updateUnitProfileAction, updateUnitSettingsAction } from '@/app/admin/actions';
import { MoneyInput } from '@/admin/components/money-input';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/admin/components/ui/alert-dialog';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/components/ui/dialog';
import { Skeleton } from '@/admin/components/ui/skeleton';
import { Switch } from '@/admin/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/admin/components/ui/tabs';
import { Textarea } from '@/admin/components/ui/textarea';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { commissionInputValue, formatCommission, parseReferralRate, REFERRAL_RATE_HELP } from '@/lib/admin/commission';
import {
  dailyLimitText,
  UNIT_COMMISSION_HELP,
  type UnitSettingsForm,
  unitSettingsForm,
  unitSettingsPatch,
} from '@/lib/admin/units';
import { formatBrl } from '@/lib/currency';
import { FieldError } from '@/admin/components/field-error';
import { UnitWallet } from './unit-wallet';
import { UnitDrawAccess } from './unit-draw-access';
import { UnitModalityCommissions } from './unit-modality-commissions';
import { UnitSettingsField as Field } from './unit-settings-field';

/** Unidade aberta pela URL (?unidade=...), carregada pelo servidor. */
export type UnitDetailState = { id: string } & (
  { status: 'ok'; unit: AdminUserDetail } | { status: 'not-found' } | { status: 'error'; message: string }
);

const BANK_DEFAULT = 'default';
const INHERITED_COLLECTOR = 'inherited';
const NO_COLLECTOR = 'none';
const UNIT_TABS = ['Perfil', 'Carteira', 'Cobrador', 'Cotação', 'Loterias', 'Fazendinha', 'Web'] as const;

type UnitSettingsSheetProps = {
  /** Unidade aberta (null = fechada). */
  openId: string | null;
  /** Dados da unidade aberta; null enquanto carregam. */
  detail: UnitDetailState | null;
  /** Tabelas da banca para escolher; null = sem `quotes.read` ou falha ao carregar. */
  quoteTables: AdminQuoteTableSummary[] | null;
  draws?: AdminDraw[] | null;
  promoters?: AdminPromoterOption[] | null;
  regions?: string[];
  /** `units.manage`: pode alterar; sem ela, só consulta. */
  canManage: boolean;
  canUpdateProfile?: boolean;
  canChangeStatus?: boolean;
  /** `wallet.adjust`: crédito e débito manual na carteira; sem ela, só os saldos. */
  canAdjustWallet?: boolean;
  onClose: () => void;
};

function SwitchField({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border p-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

/**
 * Opções da tabela de cotação além de "Padrão da banca" (null): as outras tabelas. A padrão não se repete na lista —
 * só aparece se a unidade já estiver presa a ela, para não trocar a configuração dela sem querer. Sem a lista, só a
 * atual.
 */
function quoteTableOptions(unit: AdminUserDetail, tables: AdminQuoteTableSummary[] | null) {
  const current =
    unit.quoteTable.own && unit.quoteTable.id ? { id: unit.quoteTable.id, name: unit.quoteTable.name } : null;
  if (!tables) return current ? [current] : [];
  const options = tables
    .filter((table) => !table.isDefault || table.id === current?.id)
    .map((table) => ({
      id: table.id,
      name: table.isDefault ? `${table.name} (fixa nesta unidade)` : table.name,
    }));
  return current && !options.some((option) => option.id === current.id) ? [current, ...options] : options;
}

function UnitSettingsBody({
  unit: initial,
  quoteTables,
  canManage,
  canAdjustWallet,
  canUpdateProfile,
  canChangeStatus,
  draws,
  promoters,
  regions,
}: {
  unit: AdminUserDetail;
  quoteTables: AdminQuoteTableSummary[] | null;
  canManage: boolean;
  canAdjustWallet: boolean;
  canUpdateProfile: boolean;
  canChangeStatus: boolean;
  draws: AdminDraw[] | null;
  promoters: AdminPromoterOption[] | null;
  regions: string[];
}) {
  const router = useRouter();
  const [unit, setUnit] = useState(initial);
  const [form, setForm] = useState<UnitSettingsForm>(() => unitSettingsForm(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState<string>('Perfil');
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone);
  const [notes, setNotes] = useState(initial.unitNotes ?? '');
  const currentType = unit.unitType ?? (unit.promoterCommissionBps === null ? 'UNIT' : 'PROMOTER');
  const [unitType, setUnitType] = useState<UnitType>(currentType);
  const [webAccess, setWebAccess] = useState(initial.webAccessEnabled ?? true);
  const [password, setPassword] = useState('');
  const currentCollector = unit.collectorId ?? (unit.collectorCommissionBps === 0 ? NO_COLLECTOR : INHERITED_COLLECTOR);
  const [collector, setCollector] = useState(currentCollector);
  const [collectorRate, setCollectorRate] = useState(
    unit.collectorId && unit.collectorCommissionBps != null ? commissionInputValue(unit.collectorCommissionBps) : '',
  );
  const [commissionBase, setCommissionBase] = useState(unit.collectorCommissionBase ?? 'gross');
  const [fazendinhaRate, setFazendinhaRate] = useState(
    unit.fazendinhaCollectorCommissionBps == null ? '' : commissionInputValue(unit.fazendinhaCollectorCommissionBps),
  );
  const [disabledDrawIds, setDisabledDrawIds] = useState(() => new Set(initial.disabledDrawIds ?? []));
  const [fazendinhaEnabled, setFazendinhaEnabled] = useState(initial.fazendinhaEnabled ?? true);
  const [casinoEnabled, setCasinoEnabled] = useState(initial.casinoEnabled ?? true);
  const [modalityRates, setModalityRates] = useState(initial.unitModalityCommissionBps ?? {});
  const readOnly = !canManage || pending;
  const defaultTable = quoteTables?.find((table) => table.isDefault);

  const update = (patch: Partial<UnitSettingsForm>, fields: string[]) => {
    setForm((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
    setMessage(null);
  };

  const result = unitSettingsPatch(unit, form);
  const savedDisabledDrawIds = unit.disabledDrawIds ?? [];
  const drawsChanged =
    disabledDrawIds.size !== savedDisabledDrawIds.length || savedDisabledDrawIds.some((id) => !disabledDrawIds.has(id));
  const explicitCollector = collector !== INHERITED_COLLECTOR && collector !== NO_COLLECTOR;
  const collectorBps = explicitCollector && collectorRate.trim() ? parseReferralRate(collectorRate) : null;
  const fazendinhaBps = explicitCollector && fazendinhaRate.trim() ? parseReferralRate(fazendinhaRate) : null;
  const invalidCollectorRate = explicitCollector && !!collectorRate.trim() && collectorBps === null;
  const invalidFazendinhaRate = explicitCollector && !!fazendinhaRate.trim() && fazendinhaBps === null;
  const nextCollectorRate = collector === NO_COLLECTOR ? 0 : collectorBps;
  const collectorPatch = {
    ...(collector !== currentCollector && { collectorId: explicitCollector ? collector : null }),
    ...(nextCollectorRate !== (unit.collectorCommissionBps ?? null) && { collectorCommissionBps: nextCollectorRate }),
    ...(commissionBase !== (unit.collectorCommissionBase ?? 'gross') && { collectorCommissionBase: commissionBase }),
    ...(fazendinhaBps !== (unit.fazendinhaCollectorCommissionBps ?? null) && {
      fazendinhaCollectorCommissionBps: fazendinhaBps,
    }),
  };
  const previousModalityRates = unit.unitModalityCommissionBps ?? {};
  const modalityRatesChanged = [
    ...new Set([...Object.keys(modalityRates), ...Object.keys(previousModalityRates)]),
  ].some((id) => modalityRates[id] !== previousModalityRates[id]);
  const changed =
    drawsChanged ||
    fazendinhaEnabled !== (unit.fazendinhaEnabled ?? true) ||
    casinoEnabled !== (unit.casinoEnabled ?? true) ||
    modalityRatesChanged ||
    invalidCollectorRate ||
    invalidFazendinhaRate ||
    Object.keys(collectorPatch).length > 0 ||
    !result.ok ||
    Object.keys(result.patch).length > 0;
  const profilePatch = {
    ...(name.trim() !== unit.name && { name: name.trim() }),
    ...(phone.trim() !== unit.phone && { phone: phone.trim() }),
    ...(notes.trim() !== (unit.unitNotes ?? '') && { unitNotes: notes.trim() || null }),
    ...(unitType !== currentType && { unitType }),
  };
  const profileChanged = canUpdateProfile && Object.keys(profilePatch).length > 0;
  const settingsChanged = canManage && changed;
  const webPatch = {
    ...(webAccess !== (unit.webAccessEnabled ?? true) && { webAccessEnabled: webAccess }),
    ...(password && { password }),
  };

  const saveAccount = (accountPatch: typeof webPatch) => {
    setMessage(null);
    setErrors({});
    startTransition(async () => {
      const saved = await updateUnitProfileAction(unit.id, accountPatch);
      if (!saved.ok) {
        if (saved.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setErrors(saved.fieldErrors ?? {});
        setMessage(saved.message);
        return;
      }
      setUnit(saved.data);
      if ('password' in accountPatch) setPassword('');
      toast.success('Dados da unidade salvos.');
      router.refresh();
    });
  };

  const changeStatus = () => {
    const status = unit.status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE';
    setMessage(null);
    startTransition(async () => {
      const saved = await setUnitStatusAction(unit.id, status);
      if (!saved.ok) {
        if (saved.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setMessage(saved.message);
        return;
      }
      setUnit(saved.data);
      toast.success(status === 'BLOCKED' ? 'Unidade bloqueada.' : 'Unidade desbloqueada.');
      router.refresh();
    });
  };

  const save = () => {
    if (settingsChanged && (invalidCollectorRate || invalidFazendinhaRate)) {
      setErrors({
        ...(invalidCollectorRate && { collectorCommissionBps: REFERRAL_RATE_HELP }),
        ...(invalidFazendinhaRate && { fazendinhaCollectorCommissionBps: REFERRAL_RATE_HELP }),
      });
      setTab(invalidCollectorRate ? 'Cobrador' : 'Fazendinha');
      return;
    }
    if (settingsChanged && !result.ok) {
      setErrors(result.fieldErrors);
      return;
    }
    if (!profileChanged && !settingsChanged) return;
    const patch = {
      ...(result.ok ? result.patch : {}),
      ...collectorPatch,
      ...(fazendinhaEnabled !== (unit.fazendinhaEnabled ?? true) && { fazendinhaEnabled }),
      ...(casinoEnabled !== (unit.casinoEnabled ?? true) && { casinoEnabled }),
      ...(drawsChanged && { disabledDrawIds: [...disabledDrawIds] }),
      ...(modalityRatesChanged && { unitModalityCommissionBps: modalityRates }),
    };
    setMessage(null);
    startTransition(async () => {
      if (profileChanged) {
        const saved = await updateUnitProfileAction(unit.id, profilePatch);
        if (!saved.ok) {
          if (saved.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
          setTab('Perfil');
          setErrors(saved.fieldErrors ?? {});
          setMessage(saved.message);
          return;
        }
        setUnit(saved.data);
        setName(saved.data.name);
        setPhone(saved.data.phone);
        setNotes(saved.data.unitNotes ?? '');
      }
      if (settingsChanged) {
        const saved = await updateUnitSettingsAction(unit.id, patch);
        if (!saved.ok) {
          if (saved.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
          setErrors(saved.fieldErrors ?? {});
          setMessage(profileChanged ? `Perfil salvo. ${saved.message}` : saved.message);
          if (profileChanged) router.refresh();
          return;
        }
        setUnit(saved.data);
        setForm(unitSettingsForm(saved.data));
        setDisabledDrawIds(new Set(saved.data.disabledDrawIds ?? []));
        setModalityRates(saved.data.unitModalityCommissionBps ?? {});
      }
      setErrors({});
      toast.success('Configurações da unidade salvas.');
      router.refresh();
    });
  };

  const err = (field: string) => errors[field];
  const describedBy = (id: string, field: string) => (errors[field] ? `${id}-error` : undefined);

  return (
    <>
      <Tabs value={tab} onValueChange={setTab} className="min-w-0 gap-5">
        <div className="overflow-x-auto border-b">
          <TabsList aria-label="Edição da unidade" className="h-auto min-w-max justify-start bg-transparent">
            {UNIT_TABS.map((label) => (
              <TabsTrigger key={label} value={label} className="px-3 py-2">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="Carteira" className="space-y-4">
          <dl aria-label="Uso de hoje" className="grid grid-cols-2 gap-4 rounded-md border bg-muted/40 p-3">
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Apostado hoje</dt>
              <dd className="text-sm font-medium tabular-nums">{formatBrl(unit.todaySpentCents)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Limite diário</dt>
              <dd className="text-sm font-medium tabular-nums">{dailyLimitText(unit)}</dd>
            </div>
          </dl>

          <UnitWallet unit={initial} canAdjust={canAdjustWallet} />
        </TabsContent>

        <TabsContent value="Cobrador" className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Cobrador" htmlFor="unit-collector" error={err('collectorId')}>
            <Select
              value={collector}
              disabled={readOnly || !promoters}
              onValueChange={(value) => {
                setCollector(value);
                setCollectorRate('');
                setFazendinhaRate('');
                setCommissionBase('gross');
              }}
            >
              <SelectTrigger id="unit-collector" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={INHERITED_COLLECTOR}>
                  {unit.referredBy?.promoterCommissionBps != null
                    ? `Indicação · ${unit.referredBy.name}`
                    : 'Padrão por indicação'}
                </SelectItem>
                <SelectItem value={NO_COLLECTOR}>Sem cobrador</SelectItem>
                {unit.collectorId && !promoters?.some((option) => option.id === unit.collectorId) && (
                  <SelectItem value={unit.collectorId}>{unit.collectorName ?? 'Cobrador atual'}</SelectItem>
                )}
                {promoters
                  ?.filter((option) => option.id !== unit.id)
                  .map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.displayId} | {option.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Região" htmlFor="unit-region" error={err('region')}>
            <Select
              value={form.region ? `region:${form.region}` : 'none'}
              onValueChange={(value) =>
                update({ region: value === 'none' ? null : value.slice('region:'.length) }, ['region'])
              }
              disabled={readOnly}
            >
              <SelectTrigger id="unit-region" className="w-full" aria-invalid={!!err('region')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Não informada</SelectItem>
                {form.region && !regions.includes(form.region) && (
                  <SelectItem value={`region:${form.region}`} disabled>
                    {form.region}
                  </SelectItem>
                )}
                {regions.map((region) => (
                  <SelectItem key={region} value={`region:${region}`}>
                    {region}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            label="Comissão do cobrador (%)"
            htmlFor="unit-collector-rate"
            hint="Em branco, usa a comissão do promotor."
            error={err('collectorCommissionBps')}
          >
            <Input
              id="unit-collector-rate"
              inputMode="decimal"
              disabled={readOnly || !explicitCollector}
              value={collectorRate}
              onChange={(event) => setCollectorRate(event.target.value)}
            />
          </Field>
          <Field
            label="Comissão sobre"
            htmlFor="unit-collector-base"
            hint="Líquido desconta os prêmios pagos e a comissão da unidade."
            error={err('collectorCommissionBase')}
          >
            <Select
              value={commissionBase}
              disabled={readOnly || !explicitCollector}
              onValueChange={(value) => setCommissionBase(value === 'net' ? 'net' : 'gross')}
            >
              <SelectTrigger id="unit-collector-base" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="gross">Bruto</SelectItem>
                <SelectItem value="net">Líquido</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </TabsContent>
        <TabsContent value="Cotação" className="grid items-start gap-4 sm:grid-cols-2">
          <Field
            label="Comissão da unidade (%)"
            htmlFor="unit-commission"
            hint={`${UNIT_COMMISSION_HELP} Atual: ${formatCommission(unit.unitCommissionBps)}.`}
            error={err('unitCommissionBps')}
          >
            <Input
              id="unit-commission"
              inputMode="decimal"
              autoComplete="off"
              value={form.commission}
              disabled={readOnly}
              aria-invalid={!!err('unitCommissionBps')}
              aria-describedby={describedBy('unit-commission', 'unitCommissionBps')}
              onChange={(event) => update({ commission: event.target.value }, ['unitCommissionBps'])}
            />
          </Field>
          <UnitModalityCommissions
            modalityRates={modalityRates}
            setModalityRates={setModalityRates}
            canManage={canManage}
            readOnly={readOnly}
            error={err('unitModalityCommissionBps')}
          />

          <Field
            label="Tabela de cotação"
            htmlFor="unit-quote-table"
            hint={quoteTables ? undefined : 'Sem a lista de tabelas: dá para manter a atual ou voltar à padrão.'}
            error={err('quoteTableId')}
          >
            <Select
              value={form.quoteTableId ?? BANK_DEFAULT}
              onValueChange={(value) =>
                update({ quoteTableId: value === BANK_DEFAULT ? null : value }, ['quoteTableId'])
              }
              disabled={readOnly}
            >
              <SelectTrigger id="unit-quote-table" className="w-full" aria-invalid={!!err('quoteTableId')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={BANK_DEFAULT}>
                  Padrão da banca{defaultTable ? ` (${defaultTable.name})` : ''}
                </SelectItem>
                {quoteTableOptions(unit, quoteTables).map((table) => (
                  <SelectItem key={table.id} value={table.id}>
                    {table.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </TabsContent>

        <TabsContent value="Perfil" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome da unidade" htmlFor="unit-name" error={err('name')}>
              <Input
                id="unit-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={!canUpdateProfile || pending}
                aria-invalid={!!err('name')}
                aria-describedby={describedBy('unit-name', 'name')}
              />
            </Field>
            <Field label="WhatsApp" htmlFor="unit-phone" error={err('phone')}>
              <Input
                id="unit-phone"
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                disabled={!canUpdateProfile || pending}
                aria-invalid={!!err('phone')}
                aria-describedby={describedBy('unit-phone', 'phone')}
              />
            </Field>
            <Field label="Tipo" htmlFor="unit-type" error={err('unitType')}>
              <Select
                value={unitType}
                onValueChange={(value: UnitType) => setUnitType(value)}
                disabled={!canUpdateProfile || pending}
              >
                <SelectTrigger id="unit-type" className="w-full" aria-invalid={!!err('unitType')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNIT_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {UNIT_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field label="Observações" htmlFor="unit-notes" error={err('unitNotes')}>
            <Textarea
              id="unit-notes"
              value={notes}
              maxLength={1000}
              onChange={(event) => setNotes(event.target.value)}
              disabled={!canUpdateProfile || pending}
            />
          </Field>
          <SwitchField
            id="unit-gift"
            label="Milhar Brinde"
            hint="A unidade ganha o brinde só se o Milhar Brinde da banca também estiver ligado."
            checked={form.giftMilharEnabled}
            disabled={readOnly}
            onChange={(giftMilharEnabled) => update({ giftMilharEnabled }, ['giftMilharEnabled'])}
          />
          <FieldError id="unit-gift-error" message={err('giftMilharEnabled')} />
          <SwitchField
            id="unit-retain"
            label="Reter prêmios"
            hint="Prêmios de Loterias e Fazendinha não saem em saque enquanto ligado."
            checked={form.retainPrizes}
            disabled={readOnly}
            onChange={(retainPrizes) => update({ retainPrizes }, ['retainPrizes'])}
          />
          <FieldError id="unit-retain-error" message={err('retainPrizes')} />
        </TabsContent>
        <TabsContent value="Web" className="space-y-4">
          <SwitchField
            id="unit-web"
            label="Ativar acesso Web"
            hint="Permite o acesso da unidade ao aplicativo."
            checked={webAccess}
            disabled={!canUpdateProfile || !canChangeStatus || pending}
            onChange={setWebAccess}
          />
          <Field label="Login (CPF)" htmlFor="unit-login">
            <Input id="unit-login" value={unit.document} readOnly />
          </Field>
          {initial.webAccessDomain && (
            <div className="flex flex-col gap-2">
              <span id="unit-access-link-label" className="text-sm font-medium leading-none">
                Link de acesso
              </span>
              <a
                aria-labelledby="unit-access-link-label unit-access-link-domain"
                className="flex min-h-9 items-center rounded-md border border-input px-3 py-1 text-base shadow-xs underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
                href={
                  initial.webAccessDomain.endsWith('.localhost')
                    ? `http://${initial.webAccessDomain}:3000/`
                    : `https://${initial.webAccessDomain}/`
                }
                target="_blank"
                rel="noreferrer"
              >
                <span id="unit-access-link-domain" className="break-all">
                  {initial.webAccessDomain}
                </span>
              </a>
            </div>
          )}
          {canUpdateProfile && canChangeStatus && (
            <>
              <Field label="Nova senha" htmlFor="unit-password" error={err('password')}>
                <Input
                  id="unit-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={pending}
                  aria-invalid={!!err('password')}
                  aria-describedby={describedBy('unit-password', 'password')}
                />
              </Field>
              <Button
                type="button"
                variant="outline"
                disabled={!Object.keys(webPatch).length || pending}
                onClick={() => saveAccount(webPatch)}
              >
                Salvar acesso Web
              </Button>
            </>
          )}
        </TabsContent>
        <TabsContent value="Loterias" className="space-y-4">
          <SwitchField
            id="unit-casino"
            label="Cassino"
            hint="Permite iniciar jogos e fazer novas apostas no cassino."
            checked={casinoEnabled}
            disabled={readOnly}
            onChange={setCasinoEnabled}
          />
          <UnitDrawAccess
            draws={draws}
            disabledDrawIds={disabledDrawIds}
            readOnly={readOnly}
            setDisabledDrawIds={setDisabledDrawIds}
          />
          <SwitchField
            id="unit-daily-limit"
            label="Limite diário de apostas"
            hint="Loterias + Fazendinha no dia (Brasília), sem os cancelados. Desligado, o valor fica guardado."
            checked={form.dailyLimitEnabled}
            disabled={readOnly}
            onChange={(dailyLimitEnabled) => update({ dailyLimitEnabled }, ['dailyLimitEnabled', 'dailyLimitCents'])}
          />
          <FieldError id="unit-daily-limit-error" message={err('dailyLimitEnabled')} />
          {form.dailyLimitEnabled && (
            <Field label="Valor do limite diário" htmlFor="unit-daily-limit-value" error={err('dailyLimitCents')}>
              <MoneyInput
                id="unit-daily-limit-value"
                value={form.dailyLimitCents}
                maxCents={MAX_DAILY_LIMIT_CENTS}
                disabled={readOnly}
                aria-invalid={!!err('dailyLimitCents')}
                aria-describedby={describedBy('unit-daily-limit-value', 'dailyLimitCents')}
                onValueChange={(dailyLimitCents) => update({ dailyLimitCents }, ['dailyLimitCents'])}
              />
            </Field>
          )}
        </TabsContent>
        <TabsContent value="Fazendinha" className="space-y-4">
          <SwitchField
            id="unit-fazendinha"
            label="Fazendinha"
            hint="Permite novas apostas na Fazendinha."
            checked={fazendinhaEnabled}
            disabled={readOnly}
            onChange={setFazendinhaEnabled}
          />
          <Field
            label="Comissão do cobrador na Fazendinha (%)"
            htmlFor="unit-fazendinha-rate"
            hint="Em branco, usa a comissão definida na aba Cobrador."
            error={err('fazendinhaCollectorCommissionBps')}
          >
            <Input
              id="unit-fazendinha-rate"
              inputMode="decimal"
              disabled={readOnly || !explicitCollector}
              value={fazendinhaRate}
              onChange={(event) => setFazendinhaRate(event.target.value)}
            />
          </Field>
        </TabsContent>
      </Tabs>

      {!canManage && (
        <Alert>
          <AlertDescription>Somente consulta: seu perfil não altera as configurações da unidade.</AlertDescription>
        </Alert>
      )}
      {message && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {(canManage || canUpdateProfile || canChangeStatus) && (
        <DialogFooter className="border-t pt-4">
          {canChangeStatus && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant={unit.status === 'ACTIVE' ? 'destructive' : 'outline'} disabled={pending}>
                  {unit.status === 'ACTIVE' ? 'Bloquear' : 'Desbloquear'}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {unit.status === 'ACTIVE' ? 'Bloquear unidade?' : 'Desbloquear unidade?'}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {unit.status === 'ACTIVE'
                      ? 'O acesso será bloqueado e as sessões da unidade serão encerradas.'
                      : 'A unidade voltará a ficar ativa. A permissão de acesso Web é controlada na aba Web.'}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction onClick={changeStatus}>
                    {unit.status === 'ACTIVE' ? 'Confirmar bloqueio' : 'Confirmar desbloqueio'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {(canManage || canUpdateProfile) && (
            <Button type="button" onClick={save} disabled={(!settingsChanged && !profileChanged) || pending}>
              {pending ? 'Salvando…' : 'Salvar Unidade'}
            </Button>
          )}
        </DialogFooter>
      )}
    </>
  );
}

/** Configurações da unidade num diálogo centralizado; fechar volta a URL da lista. */
export function UnitSettingsSheet({
  openId,
  detail,
  quoteTables,
  draws = null,
  promoters = null,
  regions = [],
  canManage,
  canUpdateProfile = false,
  canChangeStatus = false,
  canAdjustWallet = false,
  onClose,
}: UnitSettingsSheetProps) {
  const unit = detail?.status === 'ok' ? detail.unit : null;
  return (
    <Dialog open={openId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain sm:max-w-5xl">
        {!detail ? (
          <>
            <DialogHeader>
              <DialogTitle>Carregando unidade…</DialogTitle>
              <DialogDescription className="sr-only">Buscando os dados da unidade.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-3 px-4" aria-hidden>
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-40 w-full" />
            </div>
          </>
        ) : detail.status === 'not-found' ? (
          <DialogHeader>
            <DialogTitle>Unidade não encontrada</DialogTitle>
            <DialogDescription>O apostador pode não ser desta banca.</DialogDescription>
          </DialogHeader>
        ) : detail.status === 'error' ? (
          <DialogHeader>
            <DialogTitle>Não foi possível carregar a unidade</DialogTitle>
            <DialogDescription>{detail.message}</DialogDescription>
          </DialogHeader>
        ) : (
          unit && (
            <>
              <DialogHeader className="pe-12">
                <DialogTitle className="text-lg">
                  <span className="text-muted-foreground tabular-nums">{unit.displayId}</span> |{' '}
                  {unit.name.toUpperCase()}
                </DialogTitle>
                <DialogDescription>Configurações da unidade</DialogDescription>
              </DialogHeader>
              {/* key: outra unidade (ou a mesma recarregada) começa o formulário do zero. */}
              <UnitSettingsBody
                key={unit.id}
                unit={unit}
                quoteTables={quoteTables}
                draws={draws}
                promoters={promoters}
                regions={regions}
                canManage={canManage}
                canUpdateProfile={canUpdateProfile}
                canChangeStatus={canChangeStatus}
                canAdjustWallet={canAdjustWallet}
              />
            </>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}
