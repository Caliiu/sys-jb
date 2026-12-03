'use client';

import {
  type AdminMural,
  MURAL_DISPLAY_LABELS,
  MURAL_DISPLAY_MODES,
  MURAL_IMAGE_TYPES,
  MURAL_LIMITS,
  type MuralDisplayMode,
} from '@sysjb/contracts';
import { ImageUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type DragEvent, type ReactNode, useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveMuralAction } from '@/app/admin/actions';
import { FieldError } from '@/admin/components/field-error';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/admin/components/ui/radio-group';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/components/ui/dialog';
import { cn } from '@/admin/lib/utils';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import {
  MURAL_DISPLAY_HINTS,
  type MuralForm,
  formatMuralBytes,
  formatMuralDay,
  muralFileProblem,
  muralFormErrors,
} from '@/lib/admin/murals';
import { MuralPreview, type MuralPreviewTenant } from './mural-preview';

/** Gaveta aberta: mural novo ou a edição de um existente. */
const dateInput = (value: string) =>
  value
    .replace(/\D/g, '')
    .slice(0, 8)
    .replace(/^(\d{2})(\d)/, '$1/$2')
    .replace(/^(\d{2}\/\d{2})(\d)/, '$1/$2');

const isoDate = (value: string) => {
  if (value.length !== 10) return '';
  const iso = value.split('/').reverse().join('-');
  const parsed = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === iso ? iso : '';
};

export type MuralSheetState = { mode: 'new' } | { mode: 'edit'; mural: AdminMural };

function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      <FieldError id={`${htmlFor}-error`} message={error} />
    </div>
  );
}

function MuralFormBody({
  state,
  today,
  tenant,
  onSaved,
}: {
  state: MuralSheetState;
  today: string;
  tenant: MuralPreviewTenant;
  onSaved: (data: AdminMural[]) => void;
}) {
  const router = useRouter();
  const editing = state.mode === 'edit' ? state.mural : null;
  const [form, setForm] = useState<MuralForm>(() =>
    editing
      ? { name: editing.name, startsOn: editing.startsOn, endsOn: editing.endsOn, displayMode: editing.displayMode }
      : { name: '', startsOn: today, endsOn: today, displayMode: 'ONCE' },
  );
  const [startText, setStartText] = useState(() => formatMuralDay(form.startsOn));
  const [endText, setEndText] = useState(() => formatMuralDay(form.endsOn));
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // O endereço temporário do arquivo escolhido é liberado ao trocar de arquivo e quando o formulário fecha.
  const pickedUrl = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (pickedUrl.current) URL.revokeObjectURL(pickedUrl.current);
    },
    [],
  );

  const clear = (fields: string[]) => {
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
    setMessage(null);
  };
  const update = (patch: Partial<MuralForm>, fields: string[]) => {
    setForm((current) => ({ ...current, ...patch }));
    clear(fields);
  };
  const err = (field: string) => errors[field];
  const describedBy = (id: string, field: string, hint = false) =>
    errors[field] ? `${id}-error` : hint ? `${id}-hint` : undefined;

  function choose(next: File | null) {
    if (pickedUrl.current) URL.revokeObjectURL(pickedUrl.current);
    const url = next ? URL.createObjectURL(next) : null;
    pickedUrl.current = url;
    setPicked(next && url ? { file: next, url } : null);
  }

  function pick(next: File | undefined) {
    if (!next) return;
    const problem = muralFileProblem(next);
    if (problem) {
      setErrors((current) => ({ ...current, image: problem }));
      return;
    }
    clear(['image']);
    choose(next);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (!pending) pick(event.dataTransfer.files[0]);
  }

  const save = () => {
    const found = muralFormErrors(form, { today, hasImage: !!editing || !!picked, savedEndsOn: editing?.endsOn });
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setMessage('Corrija os campos destacados.');
      return;
    }
    const data = new FormData();
    if (editing) data.set('id', editing.id);
    data.set('name', form.name.trim());
    data.set('startsOn', form.startsOn);
    data.set('endsOn', form.endsOn);
    data.set('displayMode', form.displayMode);
    if (picked) data.set('image', picked.file);
    startTransition(async () => {
      try {
        const saved = await saveMuralAction(data);
        if (!saved.ok) {
          if (saved.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
          setErrors(saved.fieldErrors ?? {});
          setMessage(saved.message);
          return;
        }
        toast.success(editing ? 'Mural alterado.' : 'Mural cadastrado.');
        onSaved(saved.data);
        router.refresh();
      } catch {
        // Ex.: arquivo acima do limite de envio do servidor.
        setMessage('Não foi possível salvar. Tente novamente.');
      }
    });
  };

  const imageUrl = picked?.url ?? (editing ? ADMIN_ROUTES.muralImage(editing.id, editing.version) : null);

  return (
    <form
      className="flex flex-1 flex-col"
      aria-label={editing ? `Editar ${editing.name}` : 'Novo mural'}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="grid gap-6 pb-4 md:grid-cols-[1fr_260px]">
        <div className="flex flex-col gap-5">
          <Field
            label="Nome do mural"
            htmlFor="mural-name"
            hint={<span id="mural-name-hint">Só para o painel: o jogador vê apenas a imagem.</span>}
            error={err('name')}
          >
            <Input
              id="mural-name"
              value={form.name}
              maxLength={MURAL_LIMITS.nameMax}
              autoComplete="off"
              placeholder="Ex.: Raspadinha Coelho da Fortuna"
              disabled={pending}
              aria-invalid={!!err('name')}
              aria-describedby={describedBy('mural-name', 'name', true)}
              onChange={(event) => update({ name: event.target.value }, ['name'])}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Data inicial" htmlFor="mural-starts" error={err('startsOn')}>
              <Input
                id="mural-starts"
                inputMode="numeric"
                placeholder="DD/MM/AAAA"
                value={startText}
                className="tabular-nums"
                disabled={pending}
                aria-invalid={!!err('startsOn')}
                aria-describedby={describedBy('mural-starts', 'startsOn')}
                onChange={(event) => {
                  const text = dateInput(event.target.value);
                  const startsOn = isoDate(text);
                  setStartText(text);
                  const adjustEnd = startsOn && form.endsOn && form.endsOn < startsOn;
                  if (adjustEnd) setEndText(formatMuralDay(startsOn));
                  update({ startsOn, ...(adjustEnd ? { endsOn: startsOn } : {}) }, ['startsOn', 'endsOn']);
                }}
              />
            </Field>
            <Field label="Data final" htmlFor="mural-ends" error={err('endsOn')}>
              <Input
                id="mural-ends"
                inputMode="numeric"
                placeholder="DD/MM/AAAA"
                value={endText}
                className="tabular-nums"
                disabled={pending}
                aria-invalid={!!err('endsOn')}
                aria-describedby={describedBy('mural-ends', 'endsOn')}
                onChange={(event) => {
                  const text = dateInput(event.target.value);
                  setEndText(text);
                  update({ endsOn: isoDate(text) }, ['endsOn']);
                }}
              />
            </Field>
          </div>
          <p className="-mt-3 text-xs text-muted-foreground">Vigência em dias inteiros, no horário de Brasília.</p>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm leading-none font-medium">Tipo de exibição</legend>
            <RadioGroup
              value={form.displayMode}
              onValueChange={(value) => update({ displayMode: value as MuralDisplayMode }, ['displayMode'])}
              disabled={pending}
              className="grid gap-2 sm:grid-cols-2"
            >
              {MURAL_DISPLAY_MODES.map((mode) => (
                <Label
                  key={mode}
                  htmlFor={`mural-mode-${mode}`}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-md border p-3 font-normal',
                    form.displayMode === mode && 'border-primary bg-muted/40',
                  )}
                >
                  <RadioGroupItem id={`mural-mode-${mode}`} value={mode} className="mt-0.5" />
                  <span className="flex flex-col gap-1">
                    <span className="font-medium">{MURAL_DISPLAY_LABELS[mode]}</span>
                    <span className="text-xs text-muted-foreground">{MURAL_DISPLAY_HINTS[mode]}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
            <FieldError id="mural-mode-error" message={err('displayMode')} />
          </fieldset>

          <div className="flex flex-col gap-2">
            <span id="mural-image-label" className="text-sm leading-none font-medium">
              Imagem
            </span>
            <label
              htmlFor="mural-image"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border-2 border-dashed px-4 py-6 text-center has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
                dragging && 'border-primary bg-muted/40',
                err('image') && 'border-destructive',
              )}
            >
              <ImageUp className="size-6 text-muted-foreground" aria-hidden />
              <span className="text-sm font-medium">
                {picked ? picked.file.name : editing ? 'Trocar imagem' : 'Escolher imagem'}
              </span>
              <span className="text-xs text-muted-foreground">
                {picked
                  ? formatMuralBytes(picked.file.size)
                  : 'Clique ou arraste. PNG, JPG ou WebP até 3 MB. Formato de celular (em pé) fica melhor.'}
              </span>
              <input
                id="mural-image"
                type="file"
                accept={MURAL_IMAGE_TYPES.join(',')}
                aria-labelledby="mural-image-label"
                aria-invalid={!!err('image')}
                aria-describedby={err('image') ? 'mural-image-error' : undefined}
                disabled={pending}
                className="sr-only"
                onChange={(event) => {
                  pick(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </label>
            {editing && picked && (
              <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={() => choose(null)}>
                Manter a imagem atual
              </Button>
            )}
            {editing && !picked && (
              <p className="text-xs text-muted-foreground">
                Sem arquivo novo, a imagem atual continua ({formatMuralBytes(editing.imageBytes)}).
              </p>
            )}
            <FieldError id="mural-image-error" message={err('image')} />
          </div>

          {message && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
        </div>

        <MuralPreview tenant={tenant} imageUrl={imageUrl} name={form.name} className="md:sticky md:top-0" />
      </div>
      <DialogFooter className="mt-auto border-t pt-4">
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando…' : editing ? 'Salvar alterações' : 'Cadastrar mural'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Cadastro/edição do mural em um diálogo centralizado, com a pré-visualização na tela do jogador. */
export function MuralSheet({
  state,
  today,
  tenant,
  onClose,
  onSaved,
}: {
  /** null = fechada. */
  state: MuralSheetState | null;
  /** Hoje em Brasília (YYYY-MM-DD). */
  today: string;
  tenant: MuralPreviewTenant;
  onClose: () => void;
  onSaved: (data: AdminMural[]) => void;
}) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-4xl">
        <DialogHeader className="pe-12">
          <DialogTitle>{state?.mode === 'edit' ? `Editar ${state.mural.name}` : 'Novo mural'}</DialogTitle>
          <DialogDescription>
            Aparece para o jogador logado ao abrir o app, dentro da vigência. Tudo fica registrado na auditoria.
          </DialogDescription>
        </DialogHeader>
        {state && (
          <MuralFormBody
            // Outro mural (ou outra abertura) começa o formulário do zero.
            key={state.mode === 'edit' ? state.mural.id : 'new'}
            state={state}
            today={today}
            tenant={tenant}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
