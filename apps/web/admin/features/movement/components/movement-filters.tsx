'use client';

import { type AdminPromoterOption, OPERATION_SUMMARY_MAX_DAYS } from '@sysjb/contracts';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { RegionFilter } from '@/admin/components/region-filter';
import { type PeriodValue, PeriodPicker } from '@/admin/components/period-picker';
import { PlayerCombobox } from '@/admin/components/player-combobox';
import type { PlayerOption } from '@/app/admin/actions';
import { Button } from '@/admin/components/ui/button';
import { Label } from '@/admin/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { MOVEMENT_MODE_LABELS } from '@/lib/admin/movement-format';
import { type MovementQuery, movementHref } from '@/lib/admin/movement-query';
import { isValidPeriod } from '@/lib/admin/period';

/** Radix Select não aceita item com valor vazio: "todas" usa este. */
const ALL = 'all';

type MovementFiltersProps = {
  query: MovementQuery;
  /** Agora (ISO) e hoje (YYYY-MM-DD, Brasília), do servidor. */
  nowIso: string;
  today: string;
  /** Regiões com movimento no período (do relatório); null = sem região. */
  regions: ReadonlyArray<string | null>;
  promoters?: AdminPromoterOption[];
  initialPlayer?: PlayerOption | null;
};

/** Filtros da tela (na URL): Pesquisar navega com eles, desde a primeira página, mantendo tamanho e ordenação. */
export function MovementFilters({ query, nowIso, today, regions, promoters = [], initialPlayer }: MovementFiltersProps) {
  const router = useRouter();
  const [period, setPeriod] = useState<PeriodValue>({ from: query.from, to: query.to });
  const [region, setRegion] = useState(query.region);
  const [promoter, setPromoter] = useState(query.promoterId || ALL);
  const [player, setPlayer] = useState<PlayerOption | null>(
    initialPlayer ?? (query.userId ? { id: query.userId, displayId: 0, name: 'Unidade filtrada' } : null),
  );
  const [mode, setMode] = useState(query.mode);
  const [error, setError] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const from = period.from;
    const to = period.to || period.from;
    if (!isValidPeriod(nowIso, from, to, OPERATION_SUMMARY_MAX_DAYS)) {
      setError(true);
      return;
    }
    setError(false);
    router.push(
      movementHref({
        ...query,
        from,
        to,
        region,
        mode: player ? 'analytic' : mode,
        promoterId: promoter === ALL ? undefined : promoter,
        userId: player?.id,
        page: 1,
      }),
    );
  }

  return (
    <form
      aria-label="Filtros"
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-md border p-4 sm:flex-row sm:flex-wrap sm:items-end print:hidden"
    >
      <div className="grid gap-2">
        <Label htmlFor="movement-period">Período</Label>
        <PeriodPicker
          id="movement-period"
          value={period}
          today={today}
          invalid={error}
          onChange={(value) => {
            setPeriod(value);
            setError(false);
          }}
        />
      </div>
      <RegionFilter
        id="movement-region"
        regions={regions.filter((name): name is string => name !== null)}
        value={region}
        onChange={setRegion}
      />
      <div className="grid gap-2">
        <Label htmlFor="movement-promoter">Cobradores</Label>
        <Select value={promoter} onValueChange={setPromoter}>
          <SelectTrigger id="movement-promoter" className="w-full sm:w-60"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todos os cobradores</SelectItem>
            {promoters.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
            {promoter !== ALL && !promoters.some(({ id }) => id === promoter) && (
              <SelectItem value={promoter}>Cobrador filtrado</SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="movement-unit">Unidades</Label>
        <PlayerCombobox id="movement-unit" value={player} onChange={setPlayer} allLabel="Todas as unidades" />
      </div>
      {!query.unitFinance && (
        <div className="grid gap-2">
          <Label htmlFor="movement-mode">Modo</Label>
          <Select
            value={player ? 'analytic' : mode}
            onValueChange={(value) => setMode(value === 'analytic' ? 'analytic' : 'synthetic')}
            disabled={player !== null}
          >
            <SelectTrigger id="movement-mode" className="w-full sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="synthetic">{MOVEMENT_MODE_LABELS.synthetic}</SelectItem>
              <SelectItem value="analytic">{MOVEMENT_MODE_LABELS.analytic}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit">
          <Search /> Pesquisar
        </Button>
        <Button variant="outline" asChild>
          <Link href={query.unitFinance ? ADMIN_ROUTES.unitFinance : ADMIN_ROUTES.movementReport}>Limpar</Link>
        </Button>
      </div>
      {error && (
        <p role="alert" className="w-full text-sm text-destructive">
          Escolha um período de até {OPERATION_SUMMARY_MAX_DAYS} dias, sem passar de hoje.
        </p>
      )}
    </form>
  );
}
