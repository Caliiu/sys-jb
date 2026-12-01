'use client';

import { type AdminPromoterOption, OPERATION_SUMMARY_MAX_DAYS } from '@sysjb/contracts';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import type { PlayerOption } from '@/app/admin/actions';
import { type PeriodValue, PeriodPicker } from '@/admin/components/period-picker';
import { PlayerCombobox } from '@/admin/components/player-combobox';
import { Button } from '@/admin/components/ui/button';
import { RegionFilter } from '@/admin/components/region-filter';
import { Label } from '@/admin/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import { isValidPeriod } from '@/lib/admin/period';
import {
  WALLET_MOVEMENTS,
  type WalletMovementKind,
  type WalletMovementsQuery,
  walletMovementsHref,
} from '@/lib/admin/wallet-movements-query';

/** Radix Select não aceita item com valor vazio: "todos" usa este. */
const ALL = 'all';

type WalletFiltersProps = {
  kind: WalletMovementKind;
  query: WalletMovementsQuery;
  /** Agora (ISO) e hoje (YYYY-MM-DD, Brasília), do servidor. */
  nowIso: string;
  today: string;
  /** null = não deu para carregar (o filtro fica só com "todos"). */
  promoters: AdminPromoterOption[] | null;
  regions?: string[];
  /** Unidade (apostador) da URL, com o nome para o campo. */
  player: PlayerOption | null;
};

/** Filtros de Recargas e Saques (na URL): Pesquisar navega com eles, desde a primeira página, mantendo a busca. */
export function WalletFilters({ kind, query, nowIso, today, promoters, regions = [], player: initialPlayer }: WalletFiltersProps) {
  const router = useRouter();
  const [region, setRegion] = useState(query.region ?? '');
  const idPrefix = `wallet-${kind}`;
  const [period, setPeriod] = useState<PeriodValue>({ from: query.from, to: query.to });
  const [promoterId, setPromoterId] = useState(query.promoterId || ALL);
  const [status, setStatus] = useState(query.status || ALL);
  // Unidade da URL sem o nome (falha ao carregar): continua filtrada.
  const [player, setPlayer] = useState<PlayerOption | null>(
    initialPlayer ?? (query.userId ? { id: query.userId, displayId: 0, name: 'Unidade filtrada' } : null),
  );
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
      walletMovementsHref(kind, {
        from,
        to,
        userId: player?.id ?? '',
        region,
        promoterId: promoterId === ALL ? '' : promoterId,
        status: status === ALL ? '' : status,
        search: query.search,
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
        <Label htmlFor={`${idPrefix}-period`}>Período</Label>
        <PeriodPicker
          id={`${idPrefix}-period`}
          value={period}
          today={today}
          invalid={error}
          onChange={(value) => {
            setPeriod(value);
            setError(false);
          }}
        />
      </div>
      <RegionFilter id={`${idPrefix}-region`} regions={regions} value={region} onChange={setRegion} />
      <div className="grid gap-2">
        <Label htmlFor={`${idPrefix}-promoter`}>Cobradores</Label>
        <Select value={promoterId} onValueChange={setPromoterId}>
          <SelectTrigger id={`${idPrefix}-promoter`} className="w-full sm:w-60">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todos os cobradores</SelectItem>
            {(promoters ?? []).map((promoter) => (
              <SelectItem key={promoter.id} value={promoter.id}>
                {promoter.displayId} · {promoter.name}
              </SelectItem>
            ))}
            {promoterId !== ALL && !promoters?.some((p) => p.id === promoterId) && (
              <SelectItem value={promoterId}>Cobrador filtrado</SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${idPrefix}-unit`}>Unidades</Label>
        <PlayerCombobox id={`${idPrefix}-unit`} value={player} onChange={setPlayer} allLabel="Todas as unidades" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${idPrefix}-status`}>Status</Label>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger id={`${idPrefix}-status`} className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todos</SelectItem>
            {WALLET_MOVEMENTS[kind].statuses.map((option) => (
              <SelectItem key={option.param} value={option.param}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex gap-2">
        <Button type="submit">
          <Search /> Pesquisar
        </Button>
        <Button variant="outline" asChild>
          <Link href={WALLET_MOVEMENTS[kind].href}>Limpar</Link>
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
