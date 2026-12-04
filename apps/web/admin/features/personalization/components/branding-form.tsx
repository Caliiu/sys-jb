'use client';

import {
  type AdminBranding,
  BRANDING_LIMITS,
  HEX_COLOR,
  LOGO_IMAGE_TYPES,
  digitsOnly,
  isValidBrPhone,
} from '@sysjb/contracts';
import { ImageUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type DragEvent, useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveBrandingAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { FieldError } from '@/admin/components/field-error';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Button } from '@/admin/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { Switch } from '@/admin/components/ui/switch';
import { cn } from '@/admin/lib/utils';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { maskPhoneInput } from '@/lib/masks';
import { BrandingPreview } from './branding-preview';

/** O que está na tela (o telefone com máscara, as cores como digitadas). */
export type BrandingForm = {
  name: string;
  primaryColor: string;
  secondaryColor: string;
  buttonColor?: string;
  inviteBarText: string;
  inviteBarEnabled: boolean;
  supportPhone: string;
};

const toForm = (branding: AdminBranding): BrandingForm => ({
  name: branding.name,
  primaryColor: branding.primaryColor,
  secondaryColor: branding.secondaryColor,
  buttonColor: branding.buttonColor ?? '',
  inviteBarText: branding.inviteBarText,
  inviteBarEnabled: branding.inviteBarEnabled,
  supportPhone: maskPhoneInput(branding.supportPhone ?? ''),
});

const sameForm = (a: BrandingForm, b: BrandingForm) =>
  a.name === b.name &&
  a.primaryColor.toUpperCase() === b.primaryColor.toUpperCase() &&
  a.secondaryColor.toUpperCase() === b.secondaryColor.toUpperCase() &&
  (a.buttonColor ?? '').toUpperCase() === (b.buttonColor ?? '').toUpperCase() &&
  a.inviteBarText === b.inviteBarText &&
  a.inviteBarEnabled === b.inviteBarEnabled &&
  digitsOnly(a.supportPhone) === digitsOnly(b.supportPhone);

/** Problemas do formulário por campo (as chaves são as da API); vazio = válido. O servidor confere de novo. */
export function validateBrandingForm(form: BrandingForm): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  if (name.length < BRANDING_LIMITS.nameMin) errors.name = `No mínimo ${BRANDING_LIMITS.nameMin} caracteres.`;
  else if (name.length > BRANDING_LIMITS.nameMax) errors.name = `No máximo ${BRANDING_LIMITS.nameMax} caracteres.`;
  if (!HEX_COLOR.test(form.primaryColor)) errors.primaryColor = 'Cor principal: use o formato #RRGGBB.';
  if (!HEX_COLOR.test(form.secondaryColor)) errors.secondaryColor = 'Cor secundária: use o formato #RRGGBB.';
  if (form.buttonColor && !HEX_COLOR.test(form.buttonColor)) errors.buttonColor = 'Cor dos botões: use o formato #RRGGBB.';
  const invite = form.inviteBarText.trim();
  if (!invite) errors.inviteBarText = 'Informe o texto da barra.';
  else if (invite.length > BRANDING_LIMITS.inviteBarMax) {
    errors.inviteBarText = `No máximo ${BRANDING_LIMITS.inviteBarMax} caracteres.`;
  }
  const phone = digitsOnly(form.supportPhone);
  if (phone && !isValidBrPhone(phone)) errors.supportPhone = 'Informe DDD + número (10 ou 11 dígitos).';
  return errors;
}

/** Confere o arquivo antes de enviar (o servidor confere de novo pelo conteúdo). null = ok. */
function logoProblem(file: File): string | null {
  if (!(LOGO_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Use uma imagem PNG, JPG ou WebP.';
  if (file.size > BRANDING_LIMITS.logoMaxBytes) return 'Logo acima de 3 MB.';
  return null;
}

const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.ceil(bytes / 1024)} KB`;

/** Só #, 0-9 e A-F, em maiúsculas, sempre começando por #. */
const cleanHex = (raw: string) => {
  const value = raw.toUpperCase().replace(/[^#0-9A-F]/g, '');
  return value.startsWith('#') ? value : `#${value.replace(/#/g, '')}`;
};

function ColorField({
  id,
  label,
  hint,
  value,
  error,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const valid = HEX_COLOR.test(value);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`Escolher a ${label.toLowerCase()}`}
          value={valid ? value.toLowerCase() : '#000000'}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="h-9 w-12 cursor-pointer rounded-md border bg-transparent p-1 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <Input
          id={id}
          value={value}
          maxLength={7}
          autoComplete="off"
          disabled={disabled}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : `${id}-hint`}
          onChange={(event) => onChange(cleanHex(event.target.value))}
          className="w-28 font-mono uppercase"
        />
      </div>
      {!error && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

type BrandingFormProps = {
  branding: AdminBranding;
  /** `branding.manage`: altera; sem ela, só consulta. */
  canManage: boolean;
};

/**
 * Aba Identidade visual: nome, logo, cores, barra de convite e WhatsApp do suporte, com a pré-visualização do app do
 * jogador. Vale na hora para os jogadores (o app lê a banca a cada página). Tudo é auditado.
 */
export function BrandingFormCard({ branding, canManage }: BrandingFormProps) {
  const router = useRouter();
  const [saved, setSaved] = useState(branding);
  const [form, setForm] = useState(() => toForm(branding));
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const readOnly = !canManage || pending;

  // O endereço temporário do arquivo escolhido é liberado ao trocar de arquivo e ao sair da página.
  const pickedUrl = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (pickedUrl.current) URL.revokeObjectURL(pickedUrl.current);
    },
    [],
  );

  const changed = !sameForm(form, toForm(saved)) || picked !== null || removeLogo;

  const clearError = (field: string) => {
    setErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setMessage(null);
  };
  const update = <K extends keyof BrandingForm>(field: K, value: BrandingForm[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
    clearError(field);
  };

  function choose(next: File | null) {
    if (pickedUrl.current) URL.revokeObjectURL(pickedUrl.current);
    const url = next ? URL.createObjectURL(next) : null;
    pickedUrl.current = url;
    setPicked(next && url ? { file: next, url } : null);
  }

  function pick(next: File | undefined) {
    if (!next) return;
    const problem = logoProblem(next);
    if (problem) {
      setErrors((current) => ({ ...current, logo: problem }));
      return;
    }
    clearError('logo');
    setRemoveLogo(false);
    choose(next);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (!readOnly) pick(event.dataTransfer.files[0]);
  }

  const discard = () => {
    setForm(toForm(saved));
    setRemoveLogo(false);
    choose(null);
    setErrors({});
    setMessage(null);
  };

  const requestSave = () => {
    const invalid = validateBrandingForm(form);
    setErrors(invalid);
    setMessage(null);
    if (Object.keys(invalid).length === 0) setConfirming(true);
  };

  const save = () => {
    const data = new FormData();
    data.set('name', form.name.trim());
    data.set('primaryColor', form.primaryColor.toUpperCase());
    if ((form.buttonColor ?? '') !== (saved.buttonColor ?? '')) {
      data.set('buttonColor', (form.buttonColor ?? '').toUpperCase());
    }
    data.set('secondaryColor', form.secondaryColor.toUpperCase());
    data.set('inviteBarText', form.inviteBarText.trim());
    data.set('inviteBarEnabled', form.inviteBarEnabled ? '1' : '0');
    data.set('supportPhone', digitsOnly(form.supportPhone));
    if (picked) data.set('logo', picked.file);
    else if (removeLogo) data.set('removeLogo', '1');

    startTransition(async () => {
      const saving: ReturnType<typeof saveBrandingAction> = picked
        ? fetch('/configuracoes/personalizacao/logo', { method: 'POST', body: data }).then((response) => response.json())
        : saveBrandingAction(data);
      const result = await saving.catch(() => null);
      setConfirming(false);
      if (result === null) {
        setMessage('Não foi possível confirmar o salvamento. Tente novamente. Se o erro persistir, atualize a página e selecione a imagem novamente.');
        return;
      }
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setErrors(result.fieldErrors ?? {});
        setMessage(result.message);
        return;
      }
      setSaved(result.data);
      setForm(toForm(result.data));
      setRemoveLogo(false);
      choose(null);
      toast.success('Identidade visual salva. Os jogadores já veem a nova versão.');
      // Menu do painel (nome e logo) com a identidade nova.
      router.refresh();
    });
  };

  const primaryValid = HEX_COLOR.test(form.primaryColor);
  const secondaryValid = HEX_COLOR.test(form.secondaryColor);
  const logoUrl = picked?.url ?? (removeLogo ? null : saved.logoUrl);
  const logoLabel = picked
    ? picked.file.name
    : removeLogo
      ? 'Sem logo enviada (volta à padrão ao salvar)'
      : saved.hasCustomLogo
        ? 'Logo enviada pelo painel'
        : saved.logoUrl
          ? 'Logo padrão da banca'
          : 'Sem logo (aparece a inicial do nome)';

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <Card role="form" aria-label="Identidade visual">
        <CardHeader>
          <CardTitle>Identidade visual</CardTitle>
          <CardDescription>
            Nome, logo e cores que o jogador vê no app. Vale na hora para todos os jogadores.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {!canManage && (
            <p className="text-sm text-muted-foreground">
              Somente consulta: seu perfil não altera a identidade visual.
            </p>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="branding-name">Nome da banca</Label>
            <Input
              id="branding-name"
              value={form.name}
              maxLength={BRANDING_LIMITS.nameMax}
              disabled={readOnly}
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? 'branding-name-error' : 'branding-name-hint'}
              onChange={(event) => update('name', event.target.value)}
            />
            {!errors.name && (
              <p id="branding-name-hint" className="text-xs text-muted-foreground">
                Aparece no login (sem logo), na aba do navegador, no atalho da tela inicial e no menu deste painel.
              </p>
            )}
            <FieldError id="branding-name-error" message={errors.name} />
          </div>

          <div className="flex flex-col gap-2">
            <span id="branding-logo-label" className="text-sm leading-none font-medium">
              Logo
            </span>
            <label
              htmlFor="branding-logo"
              onDragOver={(event) => {
                event.preventDefault();
                if (!readOnly) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                'flex items-center gap-4 rounded-md border-2 border-dashed px-4 py-4 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
                !readOnly && 'cursor-pointer',
                dragging && 'border-primary bg-muted/40',
                errors.logo && 'border-destructive',
              )}
            >
              <span
                style={{ backgroundColor: primaryValid ? form.primaryColor : saved.primaryColor }}
                className="flex size-14 shrink-0 items-center justify-center rounded-md"
              >
                {logoUrl ? (
                  // Arquivo local (blob:) ou a logo salva: <img> simples.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="" className="size-11 object-contain" />
                ) : (
                  <ImageUp className="size-6 text-white" aria-hidden />
                )}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{logoLabel}</span>
                <span className="block text-xs text-muted-foreground">
                  {picked
                    ? formatBytes(picked.file.size)
                    : 'Clique ou arraste. PNG, JPG ou WebP até 3 MB. Quadrada e com fundo transparente fica melhor.'}
                </span>
              </span>
              <input
                id="branding-logo"
                type="file"
                accept={LOGO_IMAGE_TYPES.join(',')}
                aria-labelledby="branding-logo-label"
                aria-invalid={!!errors.logo}
                aria-describedby={errors.logo ? 'branding-logo-error' : undefined}
                disabled={readOnly}
                className="sr-only"
                onChange={(event) => {
                  pick(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </label>
            {canManage && (picked || (saved.hasCustomLogo && !removeLogo)) && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="self-start px-0"
                disabled={pending}
                onClick={() => (picked ? choose(null) : setRemoveLogo(true))}
              >
                {picked ? 'Descartar a logo escolhida' : 'Remover a logo enviada'}
              </Button>
            )}
            <FieldError id="branding-logo-error" message={errors.logo} />
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <ColorField
              id="branding-primary"
              label="Cor principal"
              hint="Fundo do login, topo do app e destaques."
              value={form.primaryColor}
              error={errors.primaryColor}
              disabled={readOnly}
              onChange={(value) => update('primaryColor', value)}
            />
            <ColorField
              id="branding-secondary"
              label="Cor secundária"
              hint="Guardada para os próximos temas; hoje o app do jogador ainda não a usa."
              value={form.secondaryColor}
              error={errors.secondaryColor}
              disabled={readOnly}
              onChange={(value) => update('secondaryColor', value)}
            />
            <ColorField
              id="branding-button"
              label="Cor dos botões"
              hint="Usada nos botões principais do app. Apague o código para voltar às cores padrão."
              value={form.buttonColor ?? ''}
              error={errors.buttonColor}
              disabled={readOnly}
              onChange={(value) => update('buttonColor', value)}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-md border p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p id="branding-invite-title" className="text-sm font-medium">
                  Barra de convite
                </p>
                <p className="text-xs text-muted-foreground">
                  {form.inviteBarEnabled
                    ? 'Ligada: aparece no topo de todas as telas do jogador, com o botão Indicar.'
                    : 'Desligada: não aparece em nenhuma tela do jogador.'}
                </p>
              </div>
              <Switch
                aria-labelledby="branding-invite-title"
                checked={form.inviteBarEnabled}
                disabled={readOnly}
                onCheckedChange={(on) => update('inviteBarEnabled', on)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="branding-invite-text">Texto da barra de convite</Label>
              <Input
                id="branding-invite-text"
                value={form.inviteBarText}
                maxLength={BRANDING_LIMITS.inviteBarMax}
                disabled={readOnly}
                aria-invalid={!!errors.inviteBarText}
                aria-describedby={errors.inviteBarText ? 'branding-invite-text-error' : undefined}
                className={cn(!form.inviteBarEnabled && 'opacity-60')}
                onChange={(event) => update('inviteBarText', event.target.value)}
              />
              <FieldError id="branding-invite-text-error" message={errors.inviteBarText} />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="branding-support-phone">WhatsApp do suporte</Label>
            <Input
              id="branding-support-phone"
              value={form.supportPhone}
              inputMode="tel"
              autoComplete="off"
              placeholder="(11) 98765-4321"
              disabled={readOnly}
              aria-invalid={!!errors.supportPhone}
              aria-describedby={errors.supportPhone ? 'branding-support-phone-error' : 'branding-support-phone-hint'}
              className="w-56 tabular-nums"
              onChange={(event) => update('supportPhone', maskPhoneInput(event.target.value))}
            />
            {!errors.supportPhone && (
              <p id="branding-support-phone-hint" className="text-xs text-muted-foreground">
                Botão Atendimento do app. Jogador com promotor vinculado fala com o promotor; os demais, com este
                número. Vazio = sem atendimento da banca.
              </p>
            )}
            <FieldError id="branding-support-phone-error" message={errors.supportPhone} />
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
              <Button type="button" onClick={requestSave} disabled={!changed || pending}>
                {pending ? 'Salvando…' : 'Salvar identidade visual'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="h-fit lg:sticky lg:top-20">
        <CardHeader>
          <CardTitle>Como o jogador vê</CardTitle>
          <CardDescription>Com os valores da tela (ainda não salvos).</CardDescription>
        </CardHeader>
        <CardContent>
          <BrandingPreview
            name={form.name}
            primaryColor={primaryValid ? form.primaryColor : saved.primaryColor}
            buttonColor={form.buttonColor && HEX_COLOR.test(form.buttonColor) ? form.buttonColor : null}
            secondaryColor={secondaryValid ? form.secondaryColor : saved.secondaryColor}
            inviteBarText={form.inviteBarText.trim() || saved.inviteBarText}
            inviteBarEnabled={form.inviteBarEnabled}
            logoUrl={logoUrl}
          />
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !open && !pending && setConfirming(false)}
        title="Salvar a identidade visual?"
        desc="Nome, logo, cores e barra de convite mudam na hora para todos os jogadores da banca. A alteração fica registrada na auditoria."
        cancelBtnText="Cancelar"
        confirmText={pending ? 'Salvando…' : 'Salvar'}
        isLoading={pending}
        handleConfirm={save}
      />
    </div>
  );
}
