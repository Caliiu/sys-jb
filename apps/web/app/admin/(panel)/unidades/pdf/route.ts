import type { AdminUserListItem } from '@sysjb/contracts';
import { adminApi } from '@/lib/admin/admin-api';
import { can, resolveAdminRequest } from '@/lib/admin/admin-context';
import { buildTablePdf } from '@/lib/admin/table-pdf';
import { parseUnitsQuery, unitsApiQuery, unitsPromoterLabel } from '@/lib/admin/units';
import { UNITS_PDF_MAX_ROWS, unitsPdfContent } from '@/lib/admin/units-report-pdf';
import { formatDateTime } from '@/lib/datetime';

const PAGE_SIZE = 100;

/**
 * PDF da lista de Unidades com os filtros da URL (busca, situação e promotor; todas as páginas, até
 * UNITS_PDF_MAX_ROWS). Rotas não passam pelo layout do painel: o host e a sessão do operador são conferidos aqui (e a
 * API confere de novo).
 */
export async function GET(request: Request) {
  const ctx = await resolveAdminRequest();
  if (!ctx.ok) return new Response(null, { status: 404 });
  if (!ctx.me || !ctx.token) return new Response(null, { status: 401 });
  if (!can(ctx.me.operator, 'users.read')) return new Response(null, { status: 403 });

  const now = new Date().toISOString();
  const query = parseUnitsQuery(Object.fromEntries(new URL(request.url).searchParams));
  const session = { hostname: ctx.hostname, token: ctx.token };

  const promoters = query.promoterId ? await adminApi.listPromoterOptions(session) : null;
  let total = 0;
  const items: AdminUserListItem[] = [];
  for (let page = 1; items.length < UNITS_PDF_MAX_ROWS; page += 1) {
    const res = await adminApi.listUsers(session, { ...unitsApiQuery(query), page, pageSize: PAGE_SIZE });
    if (!res.ok) return new Response(null, { status: res.status === 401 || res.status === 403 ? res.status : 502 });
    total = res.data.total;
    items.push(...res.data.items);
    if (page >= res.data.totalPages) break;
  }

  const pdf = buildTablePdf(
    unitsPdfContent({
      tenantName: ctx.me.tenant.name,
      query,
      promoterLabel: unitsPromoterLabel(query.promoterId, promoters?.ok ? promoters.data : null),
      total,
      items: items.slice(0, UNITS_PDF_MAX_ROWS),
      generatedAt: formatDateTime(now),
    }),
  );
  return new Response(pdf, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="unidades-${query.situation}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
