'use client';

import { type AdminQuoteTable, MAX_QUOTE_PRIZE_CENTS, type TraditionalQuoteModality } from '@sysjb/contracts';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Fragment, useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveQuoteValuesAction } from '@/app/admin/actions';
import { MoneyInput } from '@/admin/components/money-input';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Badge } from '@/admin/components/ui/badge';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table';
import { FieldError } from '@/admin/components/field-error';
import { cn } from '@/admin/lib/utils';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import {
  filterQuoteRows,
  QUOTE_PRIZE_HELP,
  type QuoteGameId,
  type QuoteRow,
  quoteRows,
  quoteValuesDiff,
} from '@/lib/admin/quotes';
import { formatCents } from '@/lib/currency';

const GAMES: ReadonlyArray<{ id: QuoteGameId; title: string; hint: string }> = [
  { id: 'tradicional', title: 'Tradicional', hint: 'prêmio para cada R$ 1,00 apostado' },
  { id: 'fazendinha', title: 'Fazendinha', hint: 'prêmio de cada número, pelo valor da aposta' },
  {
    id: 'caixa',
    title: 'Quininha, Seninha e Super15',
    hint: 'prêmio para cada R$ 1,00 com todas as dezenas sorteadas entre as marcadas (0 = não vende)',
  },
];

const FILTER_MAX = 60;
const QUOTE_VIEWS = {
  traditional10: 'Tradicional 1/10',
  uruguaia: 'Lot. Uruguaia',
  quininha: 'Quininha',
  seninha: 'Seninha',
  super15: 'Super15',
} as const;
type QuoteView = keyof typeof QUOTE_VIEWS;
const URUGUAIAN_REFERENCE = new Set<TraditionalQuoteModality>([
  'unidade',
  'grupo',
  'dezena',
  'centena',
  'duque_gp',
  'terno_gp',
  'quadra_gp',
  'quina_gp_8_5',
  'sena_gp_10_6',
  'duque_dez',
  'terno_dez_seco',
  'terno_dez',
  'palpitao',
  'passe_vai',
  'passe_vai_vem',
]);

const TRADITIONAL_10_ORDER = [
  'centena',
  'centena_invertida',
  'centena_3x',
  'centena_esquerda',
  'centena_inv_esq',
  'milhar',
  'milhar_centena',
  'milhar_invertida',
  'unidade',
  'dezena',
  'dezena_esq',
  'dezena_meio',
  'duque_dez',
  'duque_dez_esq',
  'duque_dez_meio',
  'terno_dez_seco',
  'terno_dez_seco_esq',
  'terno_dez_seco_meio',
  'terno_dez',
  'terno_dez_esq',
  'terno_dez_meio',
  'grupo',
  'grupo_esq',
  'grupo_meio',
  'duque_gp',
  'duque_gp_esq',
  'duque_gp_meio',
  'terno_gp',
  'terno_gp_esq',
  'terno_gp_meio',
  'quadra_gp',
  'quadra_gp_esq',
  'quadra_gp_meio',
  'quina_gp_8_5',
  'quina_gp_8_5_esq',
  'quina_gp_8_5_meio',
  'sena_gp_10_6',
  'sena_gp_10_6_esq',
  'palpitao',
  'sena_gp_10_6_meio',
  'passe_vai',
  'passe_vai_vem',
] as const satisfies readonly (TraditionalQuoteModality | 'centena_3x')[];
const TRADITIONAL_10_REFERENCE = new Set<string>(TRADITIONAL_10_ORDER);
const CENTENA_3X = { key: 'reference:centena_3x', code: 'C3X', description: 'CENTENA 3X' } as const;

type QuoteValuesTableProps = {
  table: AdminQuoteTable;
  /** `quotes.manage`: pode editar os valores; sem ela, só consulta. */
  canManage: boolean;
  /** Avisa a tela quando entra/sai da edição (para travar a troca de tabela com alterações abertas). */
  onEditingChange?: (editing: boolean) => void;
};

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/**
 * Valores de pagamento da tabela (Código, Descrição, Valor), com filtro na tela. As linhas ficam agrupadas por família
 * (Centena, Milhar, Duque de dezena…) com cabeçalhos recolhíveis: a tabela abre recolhida e o filtro mostra abertas as
 * famílias com resultado. Com `quotes.manage`, os valores são editados na própria tabela e salvar envia só os
 * alterados. Montada por tabela (key = id): trocar de tabela zera a edição.
 */
export function QuoteValuesTable({ table, canManage, onEditingChange }: QuoteValuesTableProps) {
  const router = useRouter();
  // A tabela salva: a do servidor ou a devolvida pelo último salvar (até o refresh trazer a nova do servidor).
  const [synced, setSynced] = useState({ source: table, current: table });
  if (synced.source !== table) setSynced({ source: table, current: table });
  const current = synced.source === table ? synced.current : table;

  const rows = useMemo(() => quoteRows(current), [current]);
  const [filter, setFilter] = useState('');
  const [reference, setReference] = useState<QuoteView | null>(null);
  const visible = filterQuoteRows(
    reference
      ? rows.filter((row) => {
          if (reference !== 'traditional10' && reference !== 'uruguaia') {
            return row.family === `caixa-${reference}`;
          }
          return (
            row.game === 'tradicional' &&
            (reference === 'uruguaia' ? URUGUAIAN_REFERENCE : TRADITIONAL_10_REFERENCE).has(row.modality)
          );
        })
      : rows,
    filter,
  );

  const [editing, setEditingState] = useState(false);
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Famílias abertas (a tabela abre recolhida). Com filtro, as famílias com resultado aparecem abertas.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const filtering = reference !== null || filter.trim() !== '';

  const toggleGroup = (family: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(family)) next.delete(family);
      else next.add(family);
      return next;
    });

  /** Abre as famílias destas linhas (as que voltaram com erro): o erro não fica escondido. */
  const expandRows = (keys: readonly string[]) => {
    const families = rows.filter((row) => keys.includes(row.key)).map((row) => row.game);
    const hasTraditional10Errors = rows.some(
      (row) => row.game === 'tradicional' && TRADITIONAL_10_REFERENCE.has(row.modality) && keys.includes(row.key),
    );
    if (families.length > 0) {
      setExpanded((prev) => new Set([...prev, ...families, ...(hasTraditional10Errors ? ['traditional10'] : [])]));
    }
  };

  const changedCount = useMemo(
    () => rows.filter((row) => draft[row.key] !== undefined && draft[row.key] !== row.prizeCents).length,
    [rows, draft],
  );

  const setEditing = (value: boolean) => {
    setEditingState(value);
    onEditingChange?.(value);
  };

  const stopEditing = () => {
    setDraft({});
    setErrors({});
    setMessage(null);
    setEditing(false);
  };

  const change = (row: QuoteRow, cents: number) => {
    setDraft((prev) => {
      const next = { ...prev };
      if (cents === row.prizeCents) delete next[row.key];
      else next[row.key] = cents;
      return next;
    });
    setErrors((prev) => {
      if (!(row.key in prev)) return prev;
      const next = { ...prev };
      delete next[row.key];
      return next;
    });
    setMessage(null);
  };

  const save = () => {
    const diff = quoteValuesDiff(rows, draft);
    if (!diff.ok) {
      setErrors(diff.fieldErrors);
      expandRows(Object.keys(diff.fieldErrors));
      setMessage('Corrija os valores destacados.');
      return;
    }
    if (diff.count === 0) {
      stopEditing();
      return;
    }
    startTransition(async () => {
      const result = await saveQuoteValuesAction(current.id, diff.changes);
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') {
          router.replace(ADMIN_ROUTES.login);
          return;
        }
        const rowKeys = new Set(rows.map((row) => row.key));
        const fieldErrors = result.fieldErrors ?? {};
        const general = Object.entries(fieldErrors)
          .filter(([field]) => !rowKeys.has(field))
          .map(([, text]) => text);
        const rowErrors = Object.fromEntries(Object.entries(fieldErrors).filter(([field]) => rowKeys.has(field)));
        setErrors(rowErrors);
        expandRows(Object.keys(rowErrors));
        setMessage([result.message, ...general].join(' '));
        // Parte pode ter sido salva (um jogo antes do outro) ou a tabela pode ter mudado: recarrega.
        router.refresh();
        return;
      }
      setSynced((prev) => ({ ...prev, current: result.data }));
      stopEditing();
      toast.success(`${diff.count} ${plural(diff.count, 'valor salvo', 'valores salvos')}.`);
      router.refresh();
    });
  };

  const groups: Array<{ id: string; title: string; hint: string; rows: Array<QuoteRow | typeof CENTENA_3X> }> =
    GAMES.map((game) => ({
      ...game,
      title: reference ? QUOTE_VIEWS[reference] : game.title,
      rows: visible.filter((row) => row.game === game.id),
    })).filter((group) => group.rows.length > 0);
  if (reference === null || reference === 'traditional10') {
    const byModality = new Map(
      visible.flatMap((row) => (row.game === 'tradicional' ? [[row.modality, row] as const] : [])),
    );
    const term = filter.trim().toLowerCase();
    const rows = TRADITIONAL_10_ORDER.flatMap<QuoteRow | typeof CENTENA_3X>((modality) => {
      if (modality === 'centena_3x') {
        return CENTENA_3X.description.toLowerCase().includes(term) || CENTENA_3X.code.toLowerCase().includes(term)
          ? [CENTENA_3X]
          : [];
      }
      const row = byModality.get(modality);
      return row ? [row] : [];
    });
    if (reference === 'traditional10') groups.length = 0;
    if (rows.length)
      groups.splice(reference === null ? 1 : 0, 0, {
        id: 'traditional10',
        title: QUOTE_VIEWS.traditional10,
        hint: 'prêmio para cada R$ 1,00 apostado · cotações compartilhadas com a Tradicional',
        rows,
      });
  }
  const allGroups = groups.map((group) => group.id);
  const allExpanded = allGroups.every((id) => expanded.has(id));

  return (
    <section aria-label="Valores de pagamento" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Input
          type="search"
          aria-label="Filtrar por código ou descrição"
          placeholder="Filtrar por código ou descrição..."
          value={filter}
          maxLength={FILTER_MAX}
          onChange={(event) => setFilter(event.target.value)}
          className="h-9 w-full sm:w-72"
        />
        <div className="flex flex-wrap gap-2">
          {(Object.keys(QUOTE_VIEWS) as QuoteView[]).map((view) => (
            <Button
              key={view}
              type="button"
              variant={reference === view ? 'secondary' : 'outline'}
              aria-pressed={reference === view}
              onClick={() => setReference((current) => (current === view ? null : view))}
            >
              {QUOTE_VIEWS[view]}
            </Button>
          ))}
          {!filtering && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setExpanded(allExpanded ? new Set() : new Set(allGroups))}
            >
              {allExpanded ? <ChevronsDownUp /> : <ChevronsUpDown />}
              {allExpanded ? 'Recolher todas' : 'Expandir todas'}
            </Button>
          )}
          {canManage && !editing && (
            <Button type="button" variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Editar valores
            </Button>
          )}
        </div>
      </div>

      {reference === 'traditional10' && (
        <p className="text-sm text-muted-foreground">
          As cotações destas modalidades são compartilhadas com a Tradicional 1/7.
        </p>
      )}
      {reference === 'uruguaia' && (
        <p className="text-sm text-muted-foreground">
          Em Duque GP e Terno GP, o valor vale para aposta seca. Esta visão usa as cotações da tabela Tradicional.
        </p>
      )}

      {editing && (
        <p className="text-sm text-muted-foreground">
          Edite os valores na tabela. {QUOTE_PRIZE_HELP} Salvar envia só o que mudou.
        </p>
      )}

      <div
        role="group"
        aria-label={`Tabela de pagamento ${current.name}`}
        aria-busy={pending || undefined}
        className="space-y-5"
      >
        {groups.map((group) => {
          const open = filtering || expanded.has(group.id);
          const changes = group.rows.filter(
            (row) => 'prizeCents' in row && draft[row.key] !== undefined && draft[row.key] !== row.prizeCents,
          ).length;
          const failed = group.rows.some((row) => errors[row.key]);
          return (
            <div key={group.id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
              <button
                type="button"
                aria-expanded={open}
                disabled={filtering}
                onClick={() => toggleGroup(group.id)}
                className="flex w-full items-center gap-3 px-4 py-4 text-left text-sm font-medium outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:hover:bg-transparent"
              >
                {open ? (
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span className="min-w-0">
                  <span className="block text-base font-semibold">{group.title}</span>{' '}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {group.rows.length} {plural(group.rows.length, 'código', 'códigos')} · {group.hint}
                  </span>
                </span>
                <span className="ms-auto flex gap-1">
                  {changes > 0 && (
                    <Badge variant="secondary">
                      {changes} {plural(changes, 'alterado', 'alterados')}
                    </Badge>
                  )}
                  {failed && <Badge variant="destructive">Com erro</Badge>}
                </span>
              </button>
              {open && (
                <div className="border-t">
                  <Table aria-label={group.title}>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-16 sm:w-28">Código</TableHead>
                        <TableHead>Descrição</TableHead>
                        <TableHead className="w-28 text-right whitespace-normal sm:w-48">
                          Valor do pagamento (R$)
                        </TableHead>
                      </TableRow>
                    </TableHeader>

                    <TableBody>
                      {group.rows.map((row) => {
                        if (!('prizeCents' in row)) {
                          return (
                            <TableRow key={row.key}>
                              <TableCell className="ps-4 font-mono text-xs font-medium sm:ps-8">{row.code}</TableCell>
                              <TableCell>{row.description}</TableCell>
                              <TableCell className="text-right text-muted-foreground">Sem cotação própria</TableCell>
                            </TableRow>
                          );
                        }
                        const value = draft[row.key] ?? row.prizeCents;
                        const error = errors[row.key];
                        const changed = value !== row.prizeCents;
                        const id = [group.id, row.key].join('-').replace(/:/g, '-');
                        const errorId = `quote-${id}-error`;
                        const hintId = row.hint ? `quote-${id}-hint` : undefined;
                        const describedBy = [error ? errorId : null, hintId].filter(Boolean).join(' ');
                        return (
                          <Fragment key={row.key}>
                            <TableRow
                              data-changed={changed || undefined}
                              className={cn(changed && 'bg-accent/50', row.hint && 'border-b-0')}
                            >
                              <TableCell className="ps-4 font-mono text-xs font-medium sm:ps-8">{row.code}</TableCell>
                              <TableCell className="whitespace-normal">{row.description}</TableCell>
                              <TableCell className="text-right tabular-nums">
                                {editing ? (
                                  <div className="ms-auto flex w-28 flex-col gap-1 sm:w-44">
                                    <MoneyInput
                                      aria-label={`Valor do pagamento ${row.code} (${row.description})`}
                                      value={value}
                                      allowZero
                                      maxCents={MAX_QUOTE_PRIZE_CENTS}
                                      onValueChange={(cents) => change(row, cents ?? 0)}
                                      disabled={pending}
                                      aria-invalid={!!error}
                                      aria-describedby={describedBy || undefined}
                                      className="h-8 text-right"
                                    />
                                    <FieldError id={errorId} message={error} />
                                  </div>
                                ) : row.prizeCents === 0 ? (
                                  <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-muted-foreground">
                                    <Badge variant="outline">Desligada</Badge>
                                    {formatCents(0)}
                                  </span>
                                ) : (
                                  formatCents(row.prizeCents)
                                )}
                              </TableCell>
                            </TableRow>
                            {/* Dica abaixo da linha, na largura toda (no celular não espreme a descrição). */}
                            {row.hint && (
                              <TableRow className={cn('hover:bg-transparent', changed && 'bg-accent/50')}>
                                <TableCell colSpan={3} className="ps-4 pt-0 whitespace-normal sm:ps-8">
                                  <p id={hintId} className="max-w-prose text-xs text-muted-foreground">
                                    {row.hint}
                                  </p>
                                </TableCell>
                              </TableRow>
                            )}
                          </Fragment>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          );
        })}
        {groups.length === 0 && (
          <p role="status" className="border-t px-4 py-8 text-center text-sm text-muted-foreground">
            {filter.trim() ? 'Nenhuma modalidade encontrada para esse filtro.' : 'Tabela sem modalidades.'}
          </p>
        )}
      </div>

      {editing && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-4 py-3 shadow-sm">
          <span role="status" className="text-sm text-muted-foreground">
            {changedCount === 0
              ? 'Nenhuma alteração.'
              : `${changedCount} ${plural(changedCount, 'valor alterado', 'valores alterados')}.`}
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={stopEditing} disabled={pending}>
              Cancelar
            </Button>
            <Button type="button" onClick={save} disabled={pending || changedCount === 0}>
              {pending ? 'Salvando…' : 'Salvar valores'}
            </Button>
          </div>
        </div>
      )}

      {message && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}
