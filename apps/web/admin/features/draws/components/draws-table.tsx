'use client';

import { type AdminDraw, resultSourceLabel } from '@sysjb/contracts';
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/admin/components/ui/badge';
import { Button } from '@/admin/components/ui/button';
import { Card } from '@/admin/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/admin/components/ui/collapsible';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/admin/components/ui/tooltip';
import { gamesLabel, minutesBefore, weekdaysLabel } from '@/lib/admin/draws';

const GREEN = 'border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300';
const MUTED = 'border-transparent bg-muted text-muted-foreground';
const AMBER = 'text-amber-700 dark:text-amber-300';

export type DrawActions = { onEdit: (draw: AdminDraw) => void; onDelete: (draw: AdminDraw) => void };

/** As loterias de uma categoria (sem a coluna de categoria); no celular, a tabela rola dentro do card. */
function DrawsTable({ label, draws, actions }: { label: string; draws: AdminDraw[]; actions: DrawActions | null }) {
  return (
    <div className="w-full min-w-0 overflow-x-auto border-t">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            <TableHead className="ps-4">Loteria</TableHead>
            <TableHead>Horário</TableHead>
            <TableHead>Venda até</TableHead>
            <TableHead>Dias</TableHead>
            <TableHead>Jogos</TableHead>
            <TableHead>Resultado</TableHead>
            <TableHead>Situação</TableHead>
            {actions && <TableHead className="pe-4 text-end">Ações</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {draws.map((draw) => {
            const before = minutesBefore(draw.drawTime, draw.closesAt);
            return (
              <TableRow key={draw.id}>
                <TableHead scope="row" className="ps-4 font-normal">
                  <div className="flex flex-col py-1">
                    <span className="font-medium">{draw.name}</span>
                    <span className="text-xs text-muted-foreground">{draw.code}</span>
                  </div>
                </TableHead>
                <TableCell className="tabular-nums">{draw.drawTime}</TableCell>
                <TableCell>
                  <div className="flex flex-col tabular-nums">
                    <span>{draw.closesAt}</span>
                    {before !== null && <span className="text-xs text-muted-foreground">{before} min antes</span>}
                  </div>
                </TableCell>
                <TableCell>{weekdaysLabel(draw.weekdays)}</TableCell>
                <TableCell className="text-xs">{gamesLabel(draw.games)}</TableCell>
                <TableCell className="text-xs">
                  {draw.result ? resultSourceLabel(draw.result) : <span className={AMBER}>Sem resultado</span>}
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className={draw.active ? GREEN : MUTED}>
                    {draw.active ? 'Ativa' : 'Inativa'}
                  </Badge>
                </TableCell>
                {actions && (
                  <TableCell className="pe-4">
                    <div className="flex justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Editar ${draw.name}`}
                        onClick={() => actions.onEdit(draw)}
                      >
                        <Pencil />
                      </Button>
                      {draw.hasBets ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            {/* Botão desabilitado não recebe o ponteiro: a dica fica no invólucro. */}
                            <span tabIndex={0}>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled
                                aria-label={`Excluir ${draw.name}`}
                              >
                                <Trash2 />
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>Já há pules vendidas: a loteria não pode ser excluída.</TooltipContent>
                        </Tooltip>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          aria-label={`Excluir ${draw.name}`}
                          onClick={() => actions.onDelete(draw)}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

type DrawGroupCardProps = {
  label: string;
  /** Todas as loterias da categoria (o resumo do cabeçalho). */
  all: AdminDraw[];
  /** As que passam nos filtros (a tabela). */
  shown: AdminDraw[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = sem `draws.manage` (sem Nova loteria nem Ações). */
  actions: DrawActions | null;
  onCreate: (() => void) | null;
};

/** Uma categoria: o resumo no cabeçalho (clicável) e, aberta, a tabela das loterias. */
export function DrawGroupCard({ label, all, shown, open, onOpenChange, actions, onCreate }: DrawGroupCardProps) {
  const active = all.filter((draw) => draw.active).length;
  const noResult = all.filter((draw) => !draw.result).length;
  const summary = `${all.length} ${all.length === 1 ? 'loteria' : 'loterias'} · ${active} ${active === 1 ? 'ativa' : 'ativas'}`;
  const missing = noResult > 0 ? `${noResult} sem resultado` : null;
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} asChild>
      <Card role="region" aria-label={label} className="gap-0 overflow-hidden py-0">
        <div className="flex items-center gap-2 pe-4">
          <CollapsibleTrigger asChild>
            <button
              aria-label={`${label}: ${summary}${missing ? ` · ${missing}` : ''}`}
              type="button"
              className="flex min-w-0 flex-1 items-center gap-3 px-4 py-4 text-start outline-none hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <ChevronRight
                aria-hidden
                className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-semibold">{label}</span>
                <span className="text-sm text-muted-foreground">
                  {summary}
                  {missing && <span className={AMBER}> · {missing}</span>}
                </span>
              </span>
            </button>
          </CollapsibleTrigger>
          {onCreate && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Nova loteria em ${label}`}
              onClick={onCreate}
            >
              <Plus /> <span className="hidden sm:inline">Nova loteria</span>
            </Button>
          )}
        </div>
        <CollapsibleContent>
          <DrawsTable label={`Loterias ${label}`} draws={shown} actions={actions} />
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}
