'use client';

import {
  type AdminDraw,
  type AdminDrawsResponse,
  DRAW_GAME_LABELS,
  DRAW_GAMES,
  DRAW_LIMITS,
  RESULT_SOURCE_OPTIONS,
  WEEKDAY_LABELS,
  extractionLabel,
} from '@sysjb/contracts';
import { Lock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useId, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveDrawAction } from '@/app/admin/actions';
import { FieldError } from '@/admin/components/field-error';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/admin/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/admin/components/ui/sheet';
import { Switch } from '@/admin/components/ui/switch';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import {
  type DrawForm,
  closesAtFrom,
  drawFormBody,
  drawFormOf,
  emptyDrawForm,
  resultSourceFrom,
  resultSourceValue,
} from '@/lib/admin/draws';

/** Radix Select não aceita item com valor vazio. */
const NO_RESULT = 'none';

/** Gaveta aberta: loteria nova (com a ordem e a categoria sugeridas) ou a edição de uma existente. */
export type DrawSheetState = { mode: 'new'; sortOrder: number; group: string } | { mode: 'edit'; draw: AdminDraw };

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

/** Botão liga/desliga em forma de etiqueta (dias e jogos). */
function Chip({ label, pressed, onToggle }: { label: string; pressed: boolean; onToggle: () => void }) {
  return (
    <Button
      type="button"
      size="sm"
      variant={pressed ? 'default' : 'outline'}
      aria-pressed={pressed}
      className="rounded-full"
      onClick={onToggle}
    >
      {label}
    </Button>
  );
}

const toggled = <T,>(list: readonly T[], value: T) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

function DrawFormBody({
  state,
  groups,
  onSaved,
}: {
  state: DrawSheetState;
  groups: string[];
  onSaved: (data: AdminDrawsResponse) => void;
}) {
  const router = useRouter();
  const editing = state.mode === 'edit' ? state.draw : null;
  const locked = editing?.hasBets ? { name: editing.name, hour: editing.hour } : undefined;
  const [form, setForm] = useState<DrawForm>(() =>
    editing
      ? drawFormOf(editing)
      : emptyDrawForm(state.mode === 'new' ? state.sortOrder : 0, state.mode === 'new' ? state.group : ''),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const groupsId = useId();

  const update = (patch: Partial<DrawForm>, fields: string[]) => {
    setForm((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
    setMessage(null);
  };
  const err = (field: string) => errors[field];
  const describedBy = (id: string, field: string, hint = false) =>
    errors[field] ? `${id}-error` : hint ? `${id}-hint` : undefined;

  const limit = /^\d+$/.test(form.limitMinutes.trim()) ? Number(form.limitMinutes.trim()) : null;
  const closesPreview = limit === null ? null : closesAtFrom(form.drawTime, limit);

  const save = () => {
    const result = drawFormBody(form, locked);
    if (!result.ok) {
      setErrors(result.fieldErrors);
      setMessage('Corrija os campos destacados.');
      return;
    }
    startTransition(async () => {
      const saved = await saveDrawAction(editing?.id ?? null, result.body);
      if (!saved.ok) {
        if (saved.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setErrors(saved.fieldErrors ?? {});
        setMessage(saved.message);
        return;
      }
      toast.success(editing ? 'Loteria alterada.' : 'Loteria cadastrada.');
      onSaved(saved.data);
      router.refresh();
    });
  };

  return (
    <form
      className="flex flex-1 flex-col"
      aria-label={editing ? `Editar ${editing.name}` : 'Nova loteria'}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="flex flex-col gap-5 px-4 pb-4">
        {locked && (
          <Alert>
            <Lock />
            <AlertDescription>
              Esta loteria já tem pules vendidas: o nome e a hora do sorteio ficam travados (saem impressos nas pules).
              Desativar, tirar dias ou jogos também é recusado enquanto houver pules a apurar.
            </AlertDescription>
          </Alert>
        )}

        <Field
          label="Categoria"
          htmlFor="draw-group"
          hint="Agrupa as loterias na tela do apostador (ex.: RIO/FEDERAL)."
          error={err('group')}
        >
          <Input
            id="draw-group"
            list={groupsId}
            value={form.group}
            maxLength={DRAW_LIMITS.groupMax}
            autoComplete="off"
            placeholder="Ex.: RIO/FEDERAL"
            disabled={pending}
            aria-invalid={!!err('group')}
            aria-describedby={describedBy('draw-group', 'group')}
            onChange={(event) => update({ group: event.target.value.toUpperCase() }, ['group'])}
          />
          <datalist id={groupsId}>
            {groups.map((group) => (
              <option key={group} value={group} />
            ))}
          </datalist>
        </Field>

        <Field
          label="Nome da Loteria"
          htmlFor="draw-name"
          hint={
            <span id="draw-name-hint">
              {locked
                ? 'Travado: já há pules vendidas com este nome.'
                : 'Sai impresso nas pules (ex.: LT PT RIO 09HS). Com “FEDERAL” no nome, o dia conta como dia de Federal (bônus de recarga da Federal).'}
            </span>
          }
          error={err('name')}
        >
          <Input
            id="draw-name"
            value={form.name}
            maxLength={DRAW_LIMITS.nameMax}
            autoComplete="off"
            placeholder="Ex.: LT PT RIO 09HS"
            disabled={pending || !!locked}
            aria-invalid={!!err('name')}
            aria-describedby={describedBy('draw-name', 'name', true)}
            onChange={(event) => update({ name: event.target.value.toUpperCase() }, ['name'])}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Código"
            htmlFor="draw-code"
            hint="Letras e números (relatórios). Vazio = gerado do nome."
            error={err('code')}
          >
            <Input
              id="draw-code"
              value={form.code}
              maxLength={DRAW_LIMITS.codeMax}
              autoComplete="off"
              placeholder="Ex.: PT09"
              disabled={pending}
              aria-invalid={!!err('code')}
              aria-describedby={describedBy('draw-code', 'code')}
              onChange={(event) =>
                update({ code: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') }, ['code'])
              }
            />
          </Field>
          <Field label="Ordem na lista" htmlFor="draw-order" hint="Menor aparece primeiro." error={err('sortOrder')}>
            <Input
              id="draw-order"
              inputMode="numeric"
              value={form.sortOrder}
              autoComplete="off"
              disabled={pending}
              aria-invalid={!!err('sortOrder')}
              aria-describedby={describedBy('draw-order', 'sortOrder')}
              onChange={(event) => update({ sortOrder: event.target.value.replace(/\D/g, '') }, ['sortOrder'])}
            />
          </Field>
          <Field
            label="Horário"
            htmlFor="draw-time"
            hint={
              <span id="draw-time-hint">
                {locked
                  ? `Hora travada em ${String(locked.hour).padStart(2, '0')}h (há pules vendidas): só os minutos mudam.`
                  : 'Horário do sorteio (Brasília).'}
              </span>
            }
            error={err('drawTime')}
          >
            <Input
              id="draw-time"
              type="time"
              value={form.drawTime}
              className="tabular-nums"
              disabled={pending}
              aria-invalid={!!err('drawTime')}
              aria-describedby={describedBy('draw-time', 'drawTime', true)}
              onChange={(event) => update({ drawTime: event.target.value }, ['drawTime', 'closesAt'])}
            />
          </Field>
          <Field
            label="Limite (minutos antes)"
            htmlFor="draw-limit"
            hint={closesPreview ? `Venda até ${closesPreview}.` : 'Quantos minutos antes do sorteio a venda fecha.'}
            error={err('closesAt')}
          >
            <Input
              id="draw-limit"
              inputMode="numeric"
              value={form.limitMinutes}
              autoComplete="off"
              disabled={pending}
              aria-invalid={!!err('closesAt')}
              aria-describedby={describedBy('draw-limit', 'closesAt')}
              onChange={(event) => update({ limitMinutes: event.target.value.replace(/\D/g, '') }, ['closesAt'])}
            />
          </Field>
        </div>

        <fieldset
          className="flex flex-col gap-2"
          aria-describedby={err('weekdays') ? 'draw-weekdays-error' : undefined}
        >
          <legend className="mb-2 text-sm leading-none font-medium">Dias da Semana</legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAY_LABELS.map((label, day) => (
              <Chip
                key={label}
                label={label}
                pressed={form.weekdays.includes(day)}
                onToggle={() => update({ weekdays: toggled(form.weekdays, day) }, ['weekdays'])}
              />
            ))}
          </div>
          <FieldError id="draw-weekdays-error" message={err('weekdays')} />
        </fieldset>

        <fieldset className="flex flex-col gap-2" aria-describedby={err('games') ? 'draw-games-error' : undefined}>
          <legend className="mb-2 text-sm leading-none font-medium">Vale para</legend>
          <div className="flex flex-wrap gap-1.5">
            {DRAW_GAMES.map((game) => (
              <Chip
                key={game}
                label={DRAW_GAME_LABELS[game]}
                pressed={form.games.includes(game)}
                onToggle={() => update({ games: toggled(form.games, game) }, ['games'])}
              />
            ))}
          </div>
          <FieldError id="draw-games-error" message={err('games')} />
        </fieldset>

        <Field
          label="Resultado (fonte)"
          htmlFor="draw-result"
          hint="Extração do provedor de resultados que vale para esta loteria."
          error={err('result')}
        >
          <Select
            value={form.result ? resultSourceValue(form.result) : NO_RESULT}
            onValueChange={(value) => update({ result: resultSourceFrom(value) }, ['result'])}
            disabled={pending}
          >
            <SelectTrigger id="draw-result" className="w-full" aria-invalid={!!err('result')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_RESULT}>Sem resultado</SelectItem>
              {RESULT_SOURCE_OPTIONS.map((option) => (
                <SelectGroup key={option.name}>
                  <SelectLabel>{option.name}</SelectLabel>
                  {option.sources.map((source) => (
                    <SelectItem key={resultSourceValue(source)} value={resultSourceValue(source)}>
                      {option.name} {extractionLabel(source.extraction)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {!form.result && (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertDescription className="text-inherit">
              Sem a fonte do resultado, as pules desta loteria não são apuradas automaticamente.
            </AlertDescription>
          </Alert>
        )}

        <div className="flex items-start justify-between gap-4 rounded-md border p-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="draw-active">Ativa</Label>
            <p className="text-xs text-muted-foreground">Inativa some da tela do apostador e não vende.</p>
          </div>
          <Switch
            id="draw-active"
            checked={form.active}
            disabled={pending}
            onCheckedChange={(active) => update({ active }, ['active'])}
          />
        </div>

        {message && (
          <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
      </div>
      <SheetFooter className="mt-auto border-t">
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando…' : editing ? 'Salvar alterações' : 'Cadastrar loteria'}
        </Button>
      </SheetFooter>
    </form>
  );
}

/** Cadastro/edição da loteria numa gaveta à direita. */
export function DrawSheet({
  state,
  groups,
  onClose,
  onSaved,
}: {
  /** null = fechada. */
  state: DrawSheetState | null;
  groups: string[];
  onClose: () => void;
  onSaved: (data: AdminDrawsResponse) => void;
}) {
  return (
    <Sheet open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="pe-12">
          <SheetTitle>{state?.mode === 'edit' ? `Editar ${state.draw.name}` : 'Nova loteria'}</SheetTitle>
          <SheetDescription>Horários de Brasília. A venda fecha no limite antes do sorteio.</SheetDescription>
        </SheetHeader>
        {state && (
          <DrawFormBody
            // Outra loteria (ou outra abertura) começa o formulário do zero.
            key={state.mode === 'edit' ? state.draw.id : 'new'}
            state={state}
            groups={groups}
            onSaved={onSaved}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
