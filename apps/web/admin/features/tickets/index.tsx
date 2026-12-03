'use client';

import type {
  AdminPromoterOption,
  AdminTicketDrawOption,
  AdminTicketList,
  AdminTicketListItem,
} from '@sysjb/contracts';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { loadTicketDetailAction, type PlayerOption } from '@/app/admin/actions';
import { Main } from '@/admin/components/layout/main';
import { PrintHeader } from '@/admin/components/print-header';
import { UrlPagination } from '@/admin/components/url-pagination';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { soldCents, ticketsBaseHref, withPule } from '@/lib/admin/tickets-format';
import { type TicketsQuery, ticketsHref } from '@/lib/admin/tickets-query';
import { formatCalendarDate, formatDateTime } from '@/lib/datetime';
import { type TicketDetailState, TicketDetailSheet } from './components/ticket-detail-sheet';
import { TicketsFilters, drawOptionLabel } from './components/tickets-filters';
import { TicketsSummary } from './components/tickets-summary';
import { TicketsTable } from './components/tickets-table';

/** O que a tela mostra: a lista do dia (paginada) ou os pules de um número (um por jogo, sem paginação). */
export type TicketsResult = { kind: 'list'; page: AdminTicketList } | { kind: 'ticket'; items: AdminTicketListItem[] };

export type TicketsProps = {
  query: TicketsQuery;
  /** Hoje (YYYY-MM-DD, Brasília), do servidor. */
  today: string;
  /** Agora (ISO), do servidor: "Gerado em" na impressão. */
  nowIso?: string;
  promoters: AdminPromoterOption[] | null;
  regions?: string[];
  draws: AdminTicketDrawOption[] | null;
  player: PlayerOption | null;
  result: TicketsResult;
  /** Pule aberto pela URL (?pule=...); null = nenhum. */
  detail: TicketDetailState | null;
};

/** Link do PDF: os mesmos filtros da lista (ou o número pesquisado), sem a paginação. */
export function ticketsPdfHref(query: TicketsQuery): string {
  const params = new URL(ticketsBaseHref({ ...query, page: 1 }), 'http://x').searchParams;
  params.delete('pageSize');
  return `${ADMIN_ROUTES.ticketsPdf}?${params}`;
}

/**
 * Detalhe aberto: o da URL, ou o que o operador acabou de abrir/fechar enquanto a navegação não termina (a gaveta
 * responde na hora; voltar no navegador fecha porque a URL muda).
 */
function useOpenTicket(urlKey: string | null) {
  const [override, setOverride] = useState<{ key: string | null } | null>(null);
  const [seenKey, setSeenKey] = useState(urlKey);
  if (seenKey !== urlKey) {
    setSeenKey(urlKey);
    setOverride(null);
  }
  return [override ? override.key : urlKey, (key: string | null) => setOverride({ key })] as const;
}

/** Filtros na impressão (o cartão de filtros não sai no papel). */
export function ticketsPrintParts(
  query: TicketsQuery,
  options: Pick<TicketsProps, 'promoters' | 'draws' | 'player' | 'nowIso'>,
): Array<string | null> {
  const generated = options.nowIso ? `Gerado em ${formatDateTime(options.nowIso)}` : null;
  if (query.ticket !== null) return [`Pule Nº ${query.ticket} (todas as datas)`, generated];
  const draw = options.draws?.find((d) => d.id === query.drawId);
  const promoter = options.promoters?.find((p) => p.id === query.promoterId);
  const player = options.player && options.player.id === query.userId ? options.player : null;
  return [
    `Data da venda: ${formatCalendarDate(query.date)}`,
    `Loteria: ${query.drawId ? (draw ? drawOptionLabel(draw) : 'Loteria filtrada') : 'Todas as loterias'}`,
    `Promotor: ${
      query.promoterId
        ? promoter
          ? `${promoter.displayId} · ${promoter.name}`
          : 'Promotor filtrado'
        : 'Todos os promotores'
    }`,
    `Apostador: ${query.userId ? (player ? `${player.displayId} | ${player.name}` : 'Apostador filtrado') : 'Todos'}`,
    generated,
  ];
}

/** Pules > Pules Registradas: pules vendidos no dia (data da venda), com o detalhe de cada um. */
export function Tickets({ query, today, nowIso, promoters, regions, draws, player, result, detail }: TicketsProps) {
  const router = useRouter();
  const baseHref = ticketsBaseHref(query);
  const [openKey, setOpenKey] = useOpenTicket(detail?.key ?? null);
  const [loaded, setLoaded] = useState<TicketDetailState | null>(null);
  const serverDetail = detail?.key === openKey ? detail : null;
  useEffect(() => {
    if (!openKey || serverDetail) return;
    let active = true;
    const fail = () => {
      if (active) setLoaded({ key: openKey, status: 'error', message: 'Não foi possível carregar. Feche e abra a pule novamente.' });
    };
    const timer = setTimeout(fail, 15000);
    void loadTicketDetailAction(openKey).then((result) => {
      if (!active) return;
      if (result.ok) setLoaded({ key: openKey, status: 'ok', ticket: result.data });
      else if (result.code === 'NOT_FOUND') setLoaded({ key: openKey, status: 'not-found' });
      else setLoaded({ key: openKey, status: 'error', message: result.message });
    }).catch(fail).finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [openKey, serverDetail]);
  const detailHref = useCallback((key: string) => withPule(baseHref, key), [baseHref]);
  const onOpen = useCallback((key: string) => {
    setLoaded(null);
    setOpenKey(key);
  }, [setOpenKey]);
  const items = result.kind === 'list' ? result.page.items : result.items;

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pules Registradas</h1>
        <p className="text-muted-foreground">
          Pules vendidas no dia, das mais recentes para as mais antigas. Clique no número para ver as apostas.
        </p>
      </div>
      <PrintHeader parts={ticketsPrintParts(query, { promoters, draws, player, nowIso })} />
      {/* key: Limpar e voltar/avançar trocam a URL; os campos acompanham. */}
      <TicketsFilters
        key={ticketsHref(query)}
        query={query}
        today={today}
        promoters={promoters}
        regions={regions}
        draws={draws}
        player={player}
      />
      {result.kind === 'ticket' && (
        <div
          role="note"
          aria-label="Pesquisa por número"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/50 px-4 py-2 text-sm"
        >
          <span>
            Busca pela pule <strong className="tabular-nums">Nº {query.ticket}</strong> — todas as datas
          </span>
          <Link
            href={ADMIN_ROUTES.tickets}
            className="inline-flex items-center gap-1.5 text-primary hover:underline print:hidden"
          >
            <ArrowLeft className="size-4" /> Voltar à lista do dia
          </Link>
        </div>
      )}
      {result.kind === 'list' ? (
        <TicketsSummary kind="list" date={query.date} total={result.page.total} totalCents={result.page.totalCents} />
      ) : (
        <TicketsSummary kind="ticket" ticket={query.ticket!} total={items.length} totalCents={soldCents(items)} />
      )}
      <TicketsTable
        key={result.kind === 'list' ? `${result.page.page}:${baseHref}` : baseHref}
        items={items}
        pdfHref={ticketsPdfHref(query)}
        ticket={query.ticket}
        detailHref={detailHref}
        onOpen={onOpen}
      />
      {result.kind === 'list' && (
        <UrlPagination
          page={result.page.page}
          totalPages={result.page.totalPages}
          pageSize={query.pageSize}
          hrefFor={(page, pageSize = query.pageSize) => ticketsHref({ ...query, page, pageSize })}
        />
      )}
      <TicketDetailSheet
        openKey={openKey}
        detail={serverDetail ?? (loaded?.key === openKey ? loaded : null)}
        onClose={() => {
          setOpenKey(null);
          router.push(baseHref, { scroll: false });
        }}
      />
    </Main>
  );
}
