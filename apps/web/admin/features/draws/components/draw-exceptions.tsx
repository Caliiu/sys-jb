'use client';

import {
  type AdminDraw,
  type AdminDrawException,
  type AdminDrawsResponse,
  DRAW_EXCEPTION_LABELS,
  DRAW_LIMITS,
  type DrawExceptionKind,
  drawDateOf,
} from '@sysjb/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { createDrawExceptionAction, deleteDrawExceptionAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { FieldError } from '@/admin/components/field-error';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Badge } from '@/admin/components/ui/badge';
import { Button } from '@/admin/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/components/ui/dialog';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { type DrawExceptionForm, MAX_EXCEPTION_DAYS, drawExceptionBody } from '@/lib/admin/draws';
import { formatCalendarDate } from '@/lib/datetime';

/** Radix Select não aceita item com valor vazio: "todas as loterias" usa este. */
const ALL = 'all';

const KIND_CLASS: Record<DrawExceptionKind, string> = {
  CANCEL: 'border-transparent bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
  EXTRA: 'border-transparent bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
};

function ExceptionDialog({
  open,
  draws,
  nowIso,
  onClose,
  onSaved,
}: {
  open: boolean;
  draws: AdminDraw[];
  nowIso: string;
  onClose: () => void;
  onSaved: (data: AdminDrawsResponse) => void;
}) {
  const router = useRouter();
  const blank: DrawExceptionForm = { date: '', kind: 'CANCEL', drawId: '', note: '' };
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const today = drawDateOf(nowIso, 0);
  const lastDay = drawDateOf(nowIso, MAX_EXCEPTION_DAYS);

  const update = (patch: Partial<DrawExceptionForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setErrors({});
    setMessage(null);
  };
  const close = () => {
    setForm(blank);
    setErrors({});
    setMessage(null);
    onClose();
  };

  const save = () => {
    const result = drawExceptionBody(form, draws, nowIso);
    if (!result.ok) {
      setErrors(result.fieldErrors);
      return;
    }
    startTransition(async () => {
      const saved = await createDrawExceptionAction(result.body);
      if (!saved.ok) {
        if (saved.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setErrors(saved.fieldErrors ?? {});
        setMessage(saved.message);
        return;
      }
      toast.success('Exceção cadastrada.');
      onSaved(saved.data);
      close();
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nova exceção</DialogTitle>
          <DialogDescription>
            “Sem sorteio” cancela uma loteria (ou todas, num feriado) na data; “Sorteio extra” faz uma loteria correr
            num dia da semana em que ela não corre.
          </DialogDescription>
        </DialogHeader>
        <form
          id="draw-exception-form"
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="exception-date">Data</Label>
              <Input
                id="exception-date"
                type="date"
                min={today}
                max={lastDay}
                value={form.date}
                disabled={pending}
                aria-invalid={!!errors.date}
                aria-describedby={errors.date ? 'exception-date-error' : undefined}
                onChange={(event) => update({ date: event.target.value })}
              />
              <FieldError id="exception-date-error" message={errors.date} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="exception-kind">Tipo</Label>
              <Select
                value={form.kind}
                disabled={pending}
                onValueChange={(value) => update({ kind: value === 'EXTRA' ? 'EXTRA' : 'CANCEL' })}
              >
                <SelectTrigger id="exception-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CANCEL">{DRAW_EXCEPTION_LABELS.CANCEL}</SelectItem>
                  <SelectItem value="EXTRA">{DRAW_EXCEPTION_LABELS.EXTRA}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="exception-draw">Loteria</Label>
            <Select
              value={form.drawId || ALL}
              disabled={pending}
              onValueChange={(value) => update({ drawId: value === ALL ? '' : value })}
            >
              <SelectTrigger id="exception-draw" className="w-full" aria-invalid={!!errors.drawId}>
                <SelectValue placeholder="Escolha a loteria" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>
                  {form.kind === 'CANCEL' ? 'Todas as loterias (feriado)' : 'Escolha a loteria'}
                </SelectItem>
                {draws.map((draw) => (
                  <SelectItem key={draw.id} value={draw.id}>
                    {draw.name} ({draw.drawTime}){draw.active ? '' : ' · inativa'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError id="exception-draw-error" message={errors.drawId} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="exception-note">Observação</Label>
            <Input
              id="exception-note"
              value={form.note}
              maxLength={DRAW_LIMITS.noteMax}
              placeholder="Ex.: Feriado de Natal"
              disabled={pending}
              aria-invalid={!!errors.note}
              onChange={(event) => update({ note: event.target.value })}
            />
            <FieldError id="exception-note-error" message={errors.note} />
          </div>
          {message && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" form="draw-exception-form" disabled={pending}>
            {pending ? 'Salvando…' : 'Adicionar exceção'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Exceções de data de hoje em diante: lista, "Nova exceção" e remover (com `draws.manage`). */
export function DrawExceptions({
  draws,
  exceptions,
  nowIso,
  canManage,
  onChange,
}: {
  draws: AdminDraw[];
  exceptions: AdminDrawException[];
  nowIso: string;
  canManage: boolean;
  onChange: (data: AdminDrawsResponse) => void;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<AdminDrawException | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const remove = () => {
    if (!removing) return;
    startTransition(async () => {
      const result = await deleteDrawExceptionAction(removing.id);
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setRemoveError(result.message);
        return;
      }
      toast.success('Exceção removida.');
      onChange(result.data);
      setRemoving(null);
      router.refresh();
    });
  };

  return (
    <Card role="region" aria-label="Exceções de data">
      <CardHeader>
        <CardTitle>Exceções de data</CardTitle>
        <CardDescription>
          Feriado ou sorteio cancelado (“Sem sorteio”) e sorteio fora dos dias da loteria (“Sorteio extra”). De hoje em
          diante.
        </CardDescription>
        {canManage && (
          <CardAction>
            <Button type="button" variant="outline" onClick={() => setCreating(true)}>
              <Plus /> Nova exceção
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {exceptions.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            Nenhuma exceção programada.
          </p>
        ) : (
          <div className="w-full min-w-0 overflow-hidden rounded-md border">
            <Table aria-label="Exceções programadas">
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Loteria</TableHead>
                  <TableHead>Observação</TableHead>
                  {canManage && <TableHead className="text-end">Ações</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {exceptions.map((exception) => (
                  <TableRow key={exception.id}>
                    <TableCell className="tabular-nums">{formatCalendarDate(exception.date)}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={KIND_CLASS[exception.kind]}>
                        {DRAW_EXCEPTION_LABELS[exception.kind]}
                      </Badge>
                    </TableCell>
                    <TableCell>{exception.drawName ?? 'Todas'}</TableCell>
                    <TableCell className="text-muted-foreground">{exception.note ?? '—'}</TableCell>
                    {canManage && (
                      <TableCell className="text-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          aria-label={`Remover exceção de ${formatCalendarDate(exception.date)} (${exception.drawName ?? 'Todas'})`}
                          onClick={() => {
                            setRemoveError(null);
                            setRemoving(exception);
                          }}
                        >
                          <Trash2 />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      {canManage && (
        <>
          <ExceptionDialog
            open={creating}
            draws={draws}
            nowIso={nowIso}
            onClose={() => setCreating(false)}
            onSaved={onChange}
          />
          <ConfirmDialog
            open={removing !== null}
            onOpenChange={(open) => !open && !pending && setRemoving(null)}
            title="Remover exceção?"
            desc={
              <div className="flex flex-col gap-3">
                <p>
                  {removing &&
                    `${DRAW_EXCEPTION_LABELS[removing.kind]} em ${formatCalendarDate(removing.date)} (${removing.drawName ?? 'todas as loterias'}).`}
                </p>
                {removeError && (
                  <Alert variant="destructive">
                    <AlertDescription>{removeError}</AlertDescription>
                  </Alert>
                )}
              </div>
            }
            cancelBtnText="Cancelar"
            confirmText={pending ? 'Removendo…' : 'Remover'}
            destructive
            isLoading={pending}
            handleConfirm={remove}
          />
        </>
      )}
    </Card>
  );
}
