'use client';

import {
  type AdminMural,
  MURAL_DISPLAY_LABELS,
  MURAL_STATUS_LABELS,
  type MuralStatus,
  muralStatus,
} from '@sysjb/contracts';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { deleteMuralAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Badge } from '@/admin/components/ui/badge';
import { Button } from '@/admin/components/ui/button';
import { Card } from '@/admin/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/admin/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { formatMuralDay } from '@/lib/admin/murals';
import { MuralPreview, type MuralPreviewTenant } from './components/mural-preview';
import { MuralSheet, type MuralSheetState } from './components/mural-sheet';

const STATUS_CLASS: Record<MuralStatus, string> = {
  ACTIVE: 'border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  SCHEDULED: 'border-transparent bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  ENDED: 'border-transparent bg-muted text-muted-foreground',
};

export type MuralsProps = {
  murals: AdminMural[];
  /** `murals.manage`: cadastrar, alterar e excluir; sem ela, só consulta. */
  canManage: boolean;
  /** Hoje em Brasília (YYYY-MM-DD), do servidor: a situação de cada mural. */
  today: string;
  /** A banca do operador: cores e logo na pré-visualização da tela do jogador. */
  tenant: MuralPreviewTenant;
};

/** A lista de uma ação (já atualizada) até a próxima leitura do servidor (router.refresh) chegar. */
function useMuralsData(initial: AdminMural[]) {
  const [data, setData] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setData(initial);
  }
  return [data, setData] as const;
}

/**
 * Configurações da Operação > Mural: avisos com imagem que o jogador vê ao abrir o app, dentro da vigência. "Apenas uma
 * vez" é registrado por jogador no servidor; "Sempre" aparece a cada abertura. Tudo é auditado.
 */
export function Murals({ murals: initial, canManage, today, tenant }: MuralsProps) {
  const router = useRouter();
  const [murals, setMurals] = useMuralsData(initial);
  const [sheet, setSheet] = useState<MuralSheetState | null>(null);
  const [previewing, setPreviewing] = useState<AdminMural | null>(null);
  const [deleting, setDeleting] = useState<AdminMural | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const live = murals.filter((mural) => muralStatus(mural, today) === 'ACTIVE').length;

  const remove = () => {
    if (!deleting) return;
    startTransition(async () => {
      const result = await deleteMuralAction(deleting.id);
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setDeleteError(result.message);
        return;
      }
      toast.success('Mural excluído.');
      setMurals(result.data);
      setDeleting(null);
      router.refresh();
    });
  };

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mural</h1>
          <p className="text-muted-foreground">
            Avisos com imagem que o jogador vê ao abrir o app, dentro da vigência. Com mais de um no ar, ele vê um
            depois do outro, do mais recente para o mais antigo.
          </p>
        </div>
        {canManage && (
          <Button type="button" onClick={() => setSheet({ mode: 'new' })}>
            <Plus /> Novo mural
          </Button>
        )}
      </div>

      {!canManage && (
        <Alert>
          <AlertDescription>Somente consulta: só o Gerente cadastra, altera ou exclui murais.</AlertDescription>
        </Alert>
      )}

      <Card role="region" aria-label="Murais" className="gap-0 overflow-hidden py-0">
        <div className="flex flex-col gap-0.5 px-4 py-4">
          <span className="font-semibold">Murais</span>
          <span className="text-sm text-muted-foreground">
            {murals.length} {murals.length === 1 ? 'cadastrado' : 'cadastrados'} · {live} no ar
          </span>
        </div>
        {murals.length === 0 ? (
          <p role="status" className="border-t px-4 py-8 text-center text-sm text-muted-foreground">
            Nenhum mural cadastrado.
          </p>
        ) : (
          <div className="w-full min-w-0 overflow-x-auto border-t">
            <Table aria-label="Murais cadastrados">
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-4">Mural</TableHead>
                  <TableHead>Vigência</TableHead>
                  <TableHead>Exibição</TableHead>
                  <TableHead>Já viram</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="pe-4 text-end">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {murals.map((mural) => {
                  const status = muralStatus(mural, today);
                  return (
                    <TableRow key={mural.id}>
                      <TableHead scope="row" className="ps-4 font-normal">
                        <span className="flex items-center gap-3 py-1">
                          {/* Miniatura da imagem salva (rota do painel). */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={ADMIN_ROUTES.muralImage(mural.id, mural.version)}
                            alt=""
                            width={36}
                            height={48}
                            loading="lazy"
                            className="h-12 w-9 shrink-0 rounded border bg-muted object-cover"
                          />
                          <span className="font-medium">{mural.name}</span>
                        </span>
                      </TableHead>
                      <TableCell className="tabular-nums">
                        {formatMuralDay(mural.startsOn)} a {formatMuralDay(mural.endsOn)}
                      </TableCell>
                      <TableCell>{MURAL_DISPLAY_LABELS[mural.displayMode]}</TableCell>
                      <TableCell className="tabular-nums">
                        {mural.displayMode === 'ONCE' ? `${mural.viewsCount.toLocaleString('pt-BR')} jogador(es)` : '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={STATUS_CLASS[status]}>
                          {MURAL_STATUS_LABELS[status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="pe-4">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Visualizar ${mural.name}`}
                            onClick={() => setPreviewing(mural)}
                          >
                            <Eye />
                          </Button>
                          {canManage && (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Editar ${mural.name}`}
                                onClick={() => setSheet({ mode: 'edit', mural })}
                              >
                                <Pencil />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="text-destructive hover:text-destructive"
                                aria-label={`Excluir ${mural.name}`}
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleting(mural);
                                }}
                              >
                                <Trash2 />
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog open={previewing !== null} onOpenChange={(open) => !open && setPreviewing(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{previewing?.name}</DialogTitle>
            <DialogDescription>Como o jogador vê o mural ao abrir o app.</DialogDescription>
          </DialogHeader>
          {previewing && (
            <MuralPreview
              tenant={tenant}
              imageUrl={ADMIN_ROUTES.muralImage(previewing.id, previewing.version)}
              name=""
            />
          )}
        </DialogContent>
      </Dialog>

      {canManage && (
        <>
          <MuralSheet
            state={sheet}
            today={today}
            tenant={tenant}
            onClose={() => setSheet(null)}
            onSaved={(next) => {
              setMurals(next);
              setSheet(null);
            }}
          />
          <ConfirmDialog
            open={deleting !== null}
            onOpenChange={(open) => !open && !pending && setDeleting(null)}
            title={`Excluir ${deleting?.name ?? 'mural'}?`}
            desc={
              <div className="flex flex-col gap-3">
                <p>O mural sai do app na hora e o registro de quem já viu é apagado. Não dá para desfazer.</p>
                {deleteError && (
                  <Alert variant="destructive">
                    <AlertDescription>{deleteError}</AlertDescription>
                  </Alert>
                )}
              </div>
            }
            cancelBtnText="Cancelar"
            confirmText={pending ? 'Excluindo…' : 'Excluir'}
            destructive
            isLoading={pending}
            handleConfirm={remove}
          />
        </>
      )}
    </Main>
  );
}
