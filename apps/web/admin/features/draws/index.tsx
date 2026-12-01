'use client';

import type { AdminDraw, AdminDrawsResponse } from '@sysjb/contracts';
import { groupDraws } from '@sysjb/contracts';
import { ChevronsDownUp, ChevronsUpDown, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { deleteDrawAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import {
  DRAW_SITUATION_LABELS,
  DRAW_SITUATIONS,
  type DrawFilters,
  type DrawSituation,
  filterDraws,
  nextSortOrder,
} from '@/lib/admin/draws';
import { DrawExceptions } from './components/draw-exceptions';
import { DrawSheet, type DrawSheetState } from './components/draw-sheet';
import { type DrawActions, DrawGroupCard } from './components/draws-table';

/** Radix Select não aceita item com valor vazio: "todas as categorias" usa este. */
const ALL = 'all';

export type DrawsProps = {
  data: AdminDrawsResponse;
  /** `draws.manage`: cadastrar, alterar, excluir e as exceções; sem ela, só consulta. */
  canManage: boolean;
  /** Agora (ISO), do servidor: a menor data das exceções. */
  nowIso: string;
};

/** Categorias abertas (por navegador): só conveniência, a tela funciona sem. */
const OPEN_KEY = 'sysjb.admin.draws.open';

function readOpen(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function writeOpen(groups: string[]) {
  try {
    window.localStorage.setItem(OPEN_KEY, JSON.stringify(groups));
  } catch {
    // Sem armazenamento (janela privada, bloqueado): só não lembra.
  }
}

/** Os dados de uma ação (já atualizados) até a próxima leitura do servidor (router.refresh) chegar. */
function useDrawsData(initial: AdminDrawsResponse) {
  const [data, setData] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setData(initial);
  }
  return [data, setData] as const;
}

/** Configurações da Operação > Loterias: os sorteios (extrações) da banca e as exceções de data. */
export function Draws({ data: initial, canManage, nowIso }: DrawsProps) {
  const router = useRouter();
  const [data, setData] = useDrawsData(initial);
  const [filters, setFilters] = useState<DrawFilters>({ group: '', situation: 'todas', search: '' });
  const [sheet, setSheet] = useState<DrawSheetState | null>(null);
  const [deleting, setDeleting] = useState<AdminDraw | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Sem filtro: as categorias abertas (lembradas no navegador). Com filtro: as que têm resultado abrem sozinhas, salvo
  // as que o operador fechou enquanto filtrava.
  const [open, setOpen] = useState<string[]>([]);
  const [closedWhileFiltering, setClosedWhileFiltering] = useState<string[]>([]);
  useEffect(() => {
    // O servidor não conhece o navegador: as categorias lembradas abrem depois de montar (sem divergir na hidratação).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(readOpen());
  }, []);

  const allGroups = groupDraws(data.draws);
  const groups = allGroups.map((group) => group.label);
  const shown = filterDraws(data.draws, filters);
  const filtered = filters.group !== '' || filters.situation !== 'todas' || filters.search.trim() !== '';
  const visible = allGroups
    .map((group) => ({ ...group, shown: shown.filter((draw) => draw.group === group.label) }))
    .filter((group) => !filtered || group.shown.length > 0);
  const isOpen = (group: string) => (filtered ? !closedWhileFiltering.includes(group) : open.includes(group));
  const setGroupsOpen = (labels: string[], value: boolean) => {
    if (filtered) {
      setClosedWhileFiltering((current) =>
        value ? current.filter((g) => !labels.includes(g)) : [...new Set([...current, ...labels])],
      );
      return;
    }
    const next = value ? [...new Set([...open, ...labels])] : open.filter((g) => !labels.includes(g));
    setOpen(next);
    writeOpen(next);
  };
  const changeFilters = (patch: Partial<DrawFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setClosedWhileFiltering([]);
  };
  const actions: DrawActions | null = canManage
    ? {
        onEdit: (draw) => setSheet({ mode: 'edit', draw }),
        onDelete: (draw) => {
          setDeleteError(null);
          setDeleting(draw);
        },
      }
    : null;
  const active = data.draws.filter((draw) => draw.active).length;

  const remove = () => {
    if (!deleting) return;
    startTransition(async () => {
      const result = await deleteDrawAction(deleting.id);
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setDeleteError(result.message);
        return;
      }
      toast.success('Loteria excluída.');
      setData(result.data);
      setDeleting(null);
      router.refresh();
    });
  };

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Loterias</h1>
          <p className="text-muted-foreground">
            Os sorteios da banca, para Loterias e Fazendinha: horário, venda, dias, jogos e a fonte do resultado.{' '}
            {data.draws.length} cadastradas, {active} ativas.
          </p>
        </div>
        {canManage && (
          <Button
            type="button"
            onClick={() => setSheet({ mode: 'new', sortOrder: nextSortOrder(data.draws), group: filters.group })}
          >
            <Plus /> Nova loteria
          </Button>
        )}
      </div>

      {!canManage && (
        <Alert>
          <AlertDescription>Somente consulta: seu perfil não altera as loterias nem as exceções.</AlertDescription>
        </Alert>
      )}

      <div
        role="search"
        aria-label="Filtros"
        className="flex flex-col gap-4 rounded-md border p-4 sm:flex-row sm:flex-wrap sm:items-end"
      >
        <div className="grid gap-2">
          <Label htmlFor="draws-group">Categoria</Label>
          <Select
            value={filters.group || ALL}
            onValueChange={(value) => changeFilters({ group: value === ALL ? '' : value })}
          >
            <SelectTrigger id="draws-group" className="w-full sm:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas as categorias</SelectItem>
              {groups.map((group) => (
                <SelectItem key={group} value={group}>
                  {group}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="draws-situation">Situação</Label>
          <Select
            value={filters.situation}
            onValueChange={(value) => changeFilters({ situation: value as DrawSituation })}
          >
            <SelectTrigger id="draws-situation" className="w-full sm:w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DRAW_SITUATIONS.map((situation) => (
                <SelectItem key={situation} value={situation}>
                  {DRAW_SITUATION_LABELS[situation]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="draws-search">Busca</Label>
          <Input
            id="draws-search"
            type="search"
            placeholder="Nome ou código..."
            value={filters.search}
            maxLength={40}
            onChange={(event) => changeFilters({ search: event.target.value })}
            className="h-9 w-full sm:w-64"
          />
        </div>
        {filtered && (
          <Button
            type="button"
            variant="outline"
            onClick={() => changeFilters({ group: '', situation: 'todas', search: '' })}
          >
            Limpar
          </Button>
        )}
      </div>

      {visible.length > 0 && (
        <div className="-mt-2 flex flex-wrap justify-end gap-2 sm:-mt-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setGroupsOpen(
                visible.map((g) => g.label),
                true,
              )
            }
          >
            <ChevronsUpDown /> Expandir todas
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setGroupsOpen(
                visible.map((g) => g.label),
                false,
              )
            }
          >
            <ChevronsDownUp /> Recolher todas
          </Button>
        </div>
      )}

      {visible.length === 0 ? (
        <p role="status" className="rounded-md border px-4 py-8 text-center text-sm text-muted-foreground">
          {filtered ? 'Nenhuma loteria encontrada.' : 'Nenhuma loteria cadastrada.'}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((group) => (
            <DrawGroupCard
              key={group.label}
              label={group.label}
              all={group.draws}
              shown={group.shown}
              open={isOpen(group.label)}
              onOpenChange={(value) => setGroupsOpen([group.label], value)}
              actions={actions}
              onCreate={
                canManage
                  ? () => setSheet({ mode: 'new', sortOrder: nextSortOrder(data.draws), group: group.label })
                  : null
              }
            />
          ))}
        </div>
      )}

      <DrawExceptions
        draws={data.draws}
        exceptions={data.exceptions}
        nowIso={nowIso}
        canManage={canManage}
        onChange={setData}
      />

      {canManage && (
        <>
          <DrawSheet
            state={sheet}
            groups={groups}
            onClose={() => setSheet(null)}
            onSaved={(next) => {
              setData(next);
              setSheet(null);
            }}
          />
          <ConfirmDialog
            open={deleting !== null}
            onOpenChange={(open) => !open && !pending && setDeleting(null)}
            title={`Excluir ${deleting?.name ?? 'loteria'}?`}
            desc={
              <div className="flex flex-col gap-3">
                <p>
                  A loteria sai da lista e da tela do apostador. Só é possível enquanto nunca houve pule vendida com
                  ela; para pausar, desative.
                </p>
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
