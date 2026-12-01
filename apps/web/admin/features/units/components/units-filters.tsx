'use client';

import type { AdminPromoterOption } from '@sysjb/contracts';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';
import { PlayerCombobox } from '@/admin/components/player-combobox';
import type { PlayerOption } from '@/app/admin/actions';
import { RegionFilter } from '@/admin/components/region-filter';
import { Label } from '@/admin/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import {
  UNIT_SITUATION_LABELS,
  UNIT_SITUATIONS,
  type UnitSituation,
  type UnitsQuery,
  unitsHref,
} from '@/lib/admin/units';

/** Radix Select não aceita item com valor vazio: "todos" usa este. */
const ALL = 'all';

type UnitsFiltersProps = {
  query: UnitsQuery;
  /** null = não deu para carregar (o filtro de promotor some; o da URL continua valendo). */
  promoters: AdminPromoterOption[] | null;
  regions?: string[];
  initialPlayer?: PlayerOption | null;
};

/** Filtros da lista (na URL): Pesquisar navega com eles, desde a primeira página e mantendo o tamanho da página. */
export function UnitsFilters({ query, promoters, regions = [], initialPlayer }: UnitsFiltersProps) {
  const router = useRouter();
  const [player, setPlayer] = useState<PlayerOption | null>(
    initialPlayer ?? (query.userId ? { id: query.userId, displayId: 0, name: 'Unidade filtrada' } : null),
  );
  const [region, setRegion] = useState(query.region ?? '');
  const [search, setSearch] = useState(query.search);
  const [situation, setSituation] = useState<UnitSituation>(query.situation);
  const [promoterId, setPromoterId] = useState(query.promoterId || ALL);

  function submit(event: FormEvent) {
    event.preventDefault();
    router.push(
      unitsHref({
        search: search.trim(),
        situation,
        region,
        userId: player?.id,
        promoterId: promoterId === ALL ? '' : promoterId,
        pageSize: query.pageSize,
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
        <Label htmlFor="units-search">Busca</Label>
        <Input
          id="units-search"
          type="search"
          aria-label="Nome, CPF, telefone ou número"
          placeholder="Nome, CPF, telefone ou número..."
          value={search}
          maxLength={100}
          onChange={(event) => setSearch(event.target.value)}
          className="h-9 w-full sm:w-72"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="units-situation">Situação</Label>
        <Select value={situation} onValueChange={(value) => setSituation(value as UnitSituation)}>
          <SelectTrigger id="units-situation" className="w-full sm:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {UNIT_SITUATIONS.map((value) => (
              <SelectItem key={value} value={value}>
                {UNIT_SITUATION_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <RegionFilter id="units-region" regions={regions} value={region} onChange={setRegion} />
      {promoters && (
        <div className="grid gap-2">
          <Label htmlFor="units-promoter">Cobradores</Label>
          <Select value={promoterId} onValueChange={setPromoterId}>
            <SelectTrigger id="units-promoter" className="w-full sm:w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos os cobradores</SelectItem>
              {promoters.map((promoter) => (
                <SelectItem key={promoter.id} value={promoter.id}>
                  {promoter.displayId} · {promoter.name}
                </SelectItem>
              ))}
              {/* Promotor da URL que não está nas opções: continua escolhido. */}
              {promoterId !== ALL && !promoters.some((p) => p.id === promoterId) && (
                <SelectItem value={promoterId}>Cobrador filtrado</SelectItem>
              )}
      <div className="grid gap-2">
        <Label htmlFor="units-player">Unidades</Label>
        <PlayerCombobox id="units-player" value={player} onChange={setPlayer} allLabel="Todas as unidades" />
      </div>
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit">
          <Search /> Pesquisar
        </Button>
        <Button variant="outline" asChild>
          <Link href={ADMIN_ROUTES.units}>Limpar</Link>
        </Button>
      </div>
    </form>
  );
}
