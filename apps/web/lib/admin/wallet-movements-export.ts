import 'server-only';
import { adminApi } from './admin-api';
import { can, resolveAdminRequest } from './admin-context';
import type { ApiResult } from '../api-result';
import { formatDateTime } from '../datetime';
import { type WalletFilterLabels } from './wallet-movements-format';
import {
  type WalletMovementKind,
  type WalletMovementsQuery,
  parseWalletMovementsQuery,
} from './wallet-movements-query';

const PAGE_SIZE = 100;

type Session = { hostname: string; token: string };

/** Pedido de exportação conferido: operador com `users.read` no host do painel, e os filtros da URL. */
export type WalletExportRequest =
  | { ok: false; response: Response }
  | {
      ok: true;
      session: Session;
      tenantName: string;
      query: WalletMovementsQuery;
      /** "09/10/2026 14:30" */
      generatedAt: string;
    };

/**
 * Rotas não passam pelo layout do painel: o host e a sessão do operador são conferidos aqui (e a API confere de novo).
 */
export async function walletExportRequest(kind: WalletMovementKind, request: Request): Promise<WalletExportRequest> {
  const ctx = await resolveAdminRequest();
  if (!ctx.ok) return { ok: false, response: new Response(null, { status: 404 }) };
  if (!ctx.me || !ctx.token) return { ok: false, response: new Response(null, { status: 401 }) };
  if (!can(ctx.me.operator, 'users.read')) return { ok: false, response: new Response(null, { status: 403 }) };
  const now = new Date().toISOString();
  return {
    ok: true,
    session: { hostname: ctx.hostname, token: ctx.token },
    tenantName: ctx.me.tenant.name,
    query: parseWalletMovementsQuery(kind, Object.fromEntries(new URL(request.url).searchParams), now),
    generatedAt: formatDateTime(now),
  };
}

/** Falha da API vira a resposta da rota (sessão e permissão passam adiante; o resto, 502). */
export const apiFailure = (status: number) =>
  new Response(null, { status: status === 401 || status === 403 ? status : 502 });

/** Busca todas as páginas (de 100) até `maxRows`; a primeira página traz a contagem e os totais do filtro inteiro. */
export async function fetchAllPages<List extends { items: unknown[]; total: number }>(
  fetchPage: (page: number, pageSize: number) => Promise<ApiResult<List>>,
  maxRows: number,
): Promise<{ ok: true; first: List; items: List['items'] } | { ok: false; status: number }> {
  let first: List | null = null;
  const items: List['items'] = [];
  for (let page = 1; items.length < maxRows; page += 1) {
    const res = await fetchPage(page, PAGE_SIZE);
    if (!res.ok) return { ok: false, status: res.status };
    first ??= res.data;
    items.push(...res.data.items);
    if (res.data.items.length === 0 || page * PAGE_SIZE >= res.data.total) break;
  }
  return { ok: true, first: first!, items: items.slice(0, maxRows) };
}

/** Nomes do promotor e da unidade filtrados (sem eles, o PDF diz só "filtrado"). */
export async function walletFilterLabels(
  session: Session,
  query: Pick<WalletMovementsQuery, 'promoterId' | 'userId'>,
): Promise<WalletFilterLabels> {
  const [promoters, player] = await Promise.all([
    query.promoterId ? adminApi.listPromoterOptions(session) : null,
    query.userId ? adminApi.getUser(session, query.userId) : null,
  ]);
  const promoter = promoters?.ok ? promoters.data.find((p) => p.id === query.promoterId) : undefined;
  return {
    promoterLabel: promoter ? `${promoter.displayId} · ${promoter.name}` : null,
    playerLabel: player?.ok ? `${player.data.displayId} | ${player.data.name}` : null,
  };
}

/** Arquivo para baixar (CSV) ou abrir no navegador (PDF), sem cache. */
export function fileResponse(body: BodyInit, type: 'pdf' | 'csv', name: string): Response {
  return new Response(body, {
    headers: {
      'Content-Type': type === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8',
      'Content-Disposition': `${type === 'pdf' ? 'inline' : 'attachment'}; filename="${name}.${type}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
