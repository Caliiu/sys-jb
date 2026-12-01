import type { AdminMovementReport, AdminMovementRow } from '@sysjb/contracts';
import { adminApi } from '@/lib/admin/admin-api';
import { can, resolveAdminRequest } from '@/lib/admin/admin-context';
import { parseMovementQuery } from '@/lib/admin/movement-query';
import { MOVEMENT_PDF_MAX_ROWS, movementPdfContent } from '@/lib/admin/movement-report-pdf';
import { buildTablePdf } from '@/lib/admin/table-pdf';
import { formatDateTime } from '@/lib/datetime';

const PAGE_SIZE = 100;

/**
 * PDF do Movimento Geral com os filtros da URL (todas as páginas, até MOVEMENT_PDF_MAX_ROWS). Rotas não passam pelo
 * layout do painel: o host e a sessão do operador são conferidos aqui (e a API confere de novo).
 */
export async function GET(request: Request) {
  const ctx = await resolveAdminRequest();
  if (!ctx.ok) return new Response(null, { status: 404 });
  if (!ctx.me || !ctx.token) return new Response(null, { status: 401 });
  if (!can(ctx.me.operator, 'operation.read')) return new Response(null, { status: 403 });

  const now = new Date().toISOString();
  const query = parseMovementQuery(Object.fromEntries(new URL(request.url).searchParams), now);
  const session = { hostname: ctx.hostname, token: ctx.token };

  let report: AdminMovementReport | null = null;
  const items: AdminMovementRow[] = [];
  for (let page = 1; items.length < MOVEMENT_PDF_MAX_ROWS; page += 1) {
    const res = await adminApi.movementReport(session, { ...query, page, pageSize: PAGE_SIZE });
    if (!res.ok) return new Response(null, { status: res.status === 401 || res.status === 403 ? res.status : 502 });
    report ??= res.data;
    items.push(...res.data.items);
    if (page >= res.data.totalPages) break;
  }

  const pdf = buildTablePdf(
    movementPdfContent({
      tenantName: ctx.me.tenant.name,
      query,
      report: report!,
      items: items.slice(0, MOVEMENT_PDF_MAX_ROWS),
      generatedAt: formatDateTime(now),
    }),
  );
  return new Response(pdf, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="movimento-geral-${query.from}-a-${query.to}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
