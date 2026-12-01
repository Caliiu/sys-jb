'use client';

import {
  type AdminCaixaGame,
  type AdminCaixaOverview,
  CAIXA_CLOSED_MESSAGES,
  CAIXA_GAME_INFO,
  CAIXA_RESULT_SOURCE_LABELS,
  type CaixaGame,
  caixaContestLabel,
} from '@sysjb/contracts';
import { Ban, ClipboardPen, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { cancelCaixaContestAction, saveCaixaResultAction, syncCaixaAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { FieldError } from '@/admin/components/field-error';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Badge } from '@/admin/components/ui/badge';
import { Button } from '@/admin/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/admin/components/ui/tabs';
import { Textarea } from '@/admin/components/ui/textarea';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { parseCaixaNumbers } from '@/lib/admin/caixa';
import { formatBrl } from '@/lib/currency';
import { formatCalendarDate, formatDateTime } from '@/lib/datetime';

export type CaixaProps = {
  data: AdminCaixaOverview;
  /** `draws.manage`: lançar resultado, cancelar concurso e buscar agora; sem ela, só consulta. */
  canManage: boolean;
};

/** Concurso escolhido para lançar o resultado ou cancelar. */
type Target = { game: CaixaGame; contest: number; drawDate: string };

/**
 * Configurações da Operação > Concursos Caixa (Quininha, Seninha e Super15): o próximo concurso de cada jogo pela
 * sincronização com a Caixa, a venda agora, os concursos com pules à espera, os últimos resultados e os cancelamentos.
 * Com `draws.manage`: lançar o resultado à mão (as APIs falharam; vale só para esta banca, até o oficial chegar),
 * cancelar um concurso cancelado de vez pela Caixa (devolve as apostas) e pedir a busca na Caixa agora.
 */
export function Caixa({ data: initial, canManage }: CaixaProps) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setData(initial);
  }
  const [pending, startTransition] = useTransition();
  const [resultFor, setResultFor] = useState<Target | null>(null);
  const [cancelFor, setCancelFor] = useState<Target | null>(null);

  const failed = (result: { code: string; message: string }) => {
    if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
    else toast.error(result.message);
  };

  const sync = () =>
    startTransition(async () => {
      const result = await syncCaixaAction();
      if (!result.ok) return failed(result);
      setData(result.data);
      toast.success('Busca na Caixa concluída.');
      router.refresh();
    });

  const { clock } = data;
  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Concursos Caixa</h1>
          <p className="text-muted-foreground">
            Quininha (Quina), Seninha (Mega-Sena) e Super15 (Lotofácil): sorteio às {clock.weekdayHour}h de segunda a
            sábado e às {clock.sundayHour}h no domingo; venda até {clock.cutoffMinutes} min antes. O concurso e a data
            vêm da Caixa.
          </p>
        </div>
        {canManage && data.syncEnabled && (
          <Button type="button" variant="outline" onClick={sync} disabled={pending}>
            <RefreshCw /> Buscar agora na Caixa
          </Button>
        )}
      </div>

      {!data.syncEnabled && (
        <Alert>
          <AlertDescription>
            A busca automática na Caixa está desligada neste servidor: os resultados precisam ser lançados à mão.
          </AlertDescription>
        </Alert>
      )}
      {!canManage && (
        <Alert>
          <AlertDescription>Somente consulta: seu perfil não lança resultados nem cancela concursos.</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="quininha">
        <TabsList>
          {data.games.map((g) => (
            <TabsTrigger key={g.game} value={g.game}>
              {CAIXA_GAME_INFO[g.game].label}
            </TabsTrigger>
          ))}
        </TabsList>
        {data.games.map((g) => (
          <TabsContent key={g.game} value={g.game} className="flex flex-col gap-4">
            <GamePanel
              game={g}
              canManage={canManage}
              onResult={(target) => setResultFor(target)}
              onCancel={(target) => setCancelFor(target)}
            />
          </TabsContent>
        ))}
      </Tabs>

      <ManualResultDialog
        target={resultFor}
        onClose={() => setResultFor(null)}
        onSaved={(next) => {
          setData(next);
          setResultFor(null);
          router.refresh();
        }}
        onFailed={failed}
      />
      <CancelContestDialog
        target={cancelFor}
        onClose={() => setCancelFor(null)}
        onDone={() => {
          setCancelFor(null);
          router.refresh();
        }}
        onFailed={failed}
      />
    </Main>
  );
}

function GamePanel({
  game,
  canManage,
  onResult,
  onCancel,
}: {
  game: AdminCaixaGame;
  canManage: boolean;
  onResult: (target: Target) => void;
  onCancel: (target: Target) => void;
}) {
  const info = CAIXA_GAME_INFO[game.game];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Próximo concurso da {info.contestName}</CardTitle>
            <CardDescription>
              {game.next
                ? `Sincronizado em ${formatDateTime(game.next.syncedAt)}`
                : 'Ainda não sincronizado com a Caixa.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {game.next ? (
              <p>
                <strong>{caixaContestLabel(game.next.contest)}</strong> · {formatCalendarDate(game.next.date)}
              </p>
            ) : (
              <p className="text-muted-foreground">—</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Venda agora</CardTitle>
            <CardDescription>O concurso que recebe as apostas do app.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {game.sale ? (
              <p>
                <strong>{caixaContestLabel(game.sale.contest)}</strong> até {formatDateTime(game.sale.closesAt)}
                {game.sale.provisional && (
                  <Badge variant="secondary" className="ms-2">
                    data prevista
                  </Badge>
                )}
              </p>
            ) : (
              <p className="text-destructive">Fechada: {CAIXA_CLOSED_MESSAGES[game.closedReason ?? 'UNAVAILABLE']}</p>
            )}
          </CardContent>
        </Card>
      </div>

      <section aria-label={`Concursos com pules ${info.label}`} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">Concursos com pules aguardando</h2>
        <div className="overflow-hidden rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Concurso</TableHead>
                <TableHead>Data prevista</TableHead>
                <TableHead className="text-end">Pules</TableHead>
                <TableHead className="text-end">Total</TableHead>
                {canManage && <TableHead className="text-end">Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {game.pending.map((p) => {
                const target = { game: game.game, contest: p.contest, drawDate: p.drawDate };
                return (
                  <TableRow key={p.contest}>
                    <TableCell className="tabular-nums">{p.contest}</TableCell>
                    <TableCell>{formatCalendarDate(p.drawDate)}</TableCell>
                    <TableCell className="text-end tabular-nums">{p.tickets}</TableCell>
                    <TableCell className="text-end tabular-nums">{formatBrl(p.totalCents)}</TableCell>
                    {canManage && (
                      <TableCell className="text-end">
                        <div className="flex justify-end gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => onResult(target)}>
                            <ClipboardPen /> Lançar resultado
                          </Button>
                          <Button type="button" size="sm" variant="destructive" onClick={() => onCancel(target)}>
                            <Ban /> Cancelar concurso
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
              {game.pending.length === 0 && (
                <TableRow>
                  <TableCell colSpan={canManage ? 5 : 4} className="py-6 text-center text-muted-foreground">
                    Nenhuma pule aguardando resultado.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <section aria-label={`Resultados ${info.label}`} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">Últimos resultados</h2>
        <div className="overflow-hidden rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Concurso</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Dezenas</TableHead>
                <TableHead>Fonte</TableHead>
                <TableHead>Recebido</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {game.results.map((r) => (
                <TableRow key={r.contest}>
                  <TableCell className="tabular-nums">{r.contest}</TableCell>
                  <TableCell>{formatCalendarDate(r.drawDate)}</TableCell>
                  <TableCell className="tabular-nums whitespace-normal">{r.numbers.join(' ')}</TableCell>
                  <TableCell>
                    <Badge variant={r.source === 'MANUAL' ? 'secondary' : 'outline'}>
                      {CAIXA_RESULT_SOURCE_LABELS[r.source]}
                    </Badge>
                    {r.revision > 1 && <span className="ms-2 text-xs text-muted-foreground">revisão {r.revision}</span>}
                  </TableCell>
                  <TableCell>{formatDateTime(r.receivedAt)}</TableCell>
                </TableRow>
              ))}
              {game.results.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                    Nenhum resultado ainda.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      {game.cancellations.length > 0 && (
        <section aria-label={`Concursos cancelados ${info.label}`} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Concursos cancelados</h2>
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Concurso</TableHead>
                  <TableHead>Motivo</TableHead>
                  <TableHead className="text-end">Devolvido</TableHead>
                  <TableHead>Por</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {game.cancellations.map((c) => (
                  <TableRow key={c.contest}>
                    <TableCell className="tabular-nums">{c.contest}</TableCell>
                    <TableCell className="whitespace-normal">{c.reason}</TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatBrl(c.refundedCents)} ({c.refundedCount} {c.refundedCount === 1 ? 'pule' : 'pules'})
                    </TableCell>
                    <TableCell>
                      {c.operatorName} · {formatDateTime(c.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
    </>
  );
}

function ManualResultDialog({
  target,
  onClose,
  onSaved,
  onFailed,
}: {
  target: Target | null;
  onClose: () => void;
  onSaved: (data: AdminCaixaOverview) => void;
  onFailed: (result: { code: string; message: string }) => void;
}) {
  const [numbers, setNumbers] = useState('');
  const [drawDate, setDrawDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [opened, setOpened] = useState<Target | null>(null);
  if (opened !== target) {
    setOpened(target);
    setNumbers('');
    setDrawDate(target?.drawDate ?? '');
    setError(null);
  }
  const info = target ? CAIXA_GAME_INFO[target.game] : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!target || !info) return;
    const parsed = parseCaixaNumbers(target.game, numbers);
    if (!parsed.ok) return setError(parsed.message);
    startTransition(async () => {
      const result = await saveCaixaResultAction({
        game: target.game,
        contest: target.contest,
        drawDate,
        numbers: parsed.numbers,
      });
      if (!result.ok) {
        setError(result.message);
        return onFailed(result);
      }
      toast.success(`Resultado do ${caixaContestLabel(target.contest)} lançado.`);
      onSaved(result.data);
    });
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>
              Lançar resultado · {info?.label} {target && caixaContestLabel(target.contest)}
            </DialogTitle>
            <DialogDescription>
              Só quando as APIs da Caixa falharem. Vale só para esta banca e até o resultado oficial chegar (que
              substitui este; diferença em pule já paga vira aviso em Pules Premiadas). Fica na auditoria.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="caixa-date">Data do sorteio</Label>
            <Input
              id="caixa-date"
              type="date"
              required
              value={drawDate}
              onChange={(event) => setDrawDate(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="caixa-numbers">
              Dezenas sorteadas ({info?.drawn}, de 01 a {info?.maxNumber})
            </Label>
            <Input
              id="caixa-numbers"
              required
              inputMode="numeric"
              placeholder="Ex.: 05 12 33 47 71"
              value={numbers}
              onChange={(event) => setNumbers(event.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? 'caixa-numbers-error' : undefined}
            />
            <FieldError id="caixa-numbers-error" message={error ?? undefined} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Voltar
            </Button>
            <Button type="submit" disabled={pending}>
              Lançar resultado
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CancelContestDialog({
  target,
  onClose,
  onDone,
  onFailed,
}: {
  target: Target | null;
  onClose: () => void;
  onDone: () => void;
  onFailed: (result: { code: string; message: string }) => void;
}) {
  const [reason, setReason] = useState('');
  const [pending, startTransition] = useTransition();
  const [opened, setOpened] = useState<Target | null>(null);
  if (opened !== target) {
    setOpened(target);
    setReason('');
  }
  const valid = reason.trim().length >= 3 && reason.trim().length <= 200;

  const confirm = () => {
    if (!target || !valid) return;
    startTransition(async () => {
      const result = await cancelCaixaContestAction({ game: target.game, contest: target.contest, reason });
      if (!result.ok) return onFailed(result);
      toast.success(
        `Concurso cancelado: ${result.data.refundedCount} pule(s), ${formatBrl(result.data.refundedCents)} devolvidos.`,
      );
      onDone();
    });
  };

  return (
    <ConfirmDialog
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={target ? `Cancelar o ${caixaContestLabel(target.contest)} da ${CAIXA_GAME_INFO[target.game].label}?` : ''}
      desc="Só para concurso cancelado de vez pela Caixa (concurso adiado continua valendo). As apostas de todas as pules dele voltam para os apostadores, as comissões são anuladas e a venda dele fecha. Não dá para desfazer."
      confirmText="Cancelar concurso"
      cancelBtnText="Voltar"
      destructive
      disabled={!valid}
      isLoading={pending}
      handleConfirm={confirm}
    >
      <div className="grid gap-2">
        <Label htmlFor="caixa-cancel-reason">Motivo (fica no registro e na auditoria)</Label>
        <Textarea
          id="caixa-cancel-reason"
          value={reason}
          maxLength={200}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
    </ConfirmDialog>
  );
}
