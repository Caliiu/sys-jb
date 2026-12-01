import { adminApi } from '@/lib/admin/admin-api';
import { buildTablePdf } from '@/lib/admin/table-pdf';
import {
  apiFailure,
  fetchAllPages,
  fileResponse,
  walletExportRequest,
  walletFilterLabels,
} from '@/lib/admin/wallet-movements-export';
import { depositsApiQuery } from '@/lib/admin/wallet-movements-query';
import { WALLET_PDF_MAX_ROWS, depositsPdfContent } from '@/lib/admin/wallet-movements-report';

/** PDF das Recargas com os filtros e a pesquisa da URL (todas as páginas, até WALLET_PDF_MAX_ROWS). */
export async function GET(request: Request) {
  const req = await walletExportRequest('deposits', request);
  if (!req.ok) return req.response;
  const { session, query } = req;
  const list = await fetchAllPages(
    (page, pageSize) => adminApi.listDeposits(session, { ...depositsApiQuery(query), page, pageSize }),
    WALLET_PDF_MAX_ROWS,
  );
  if (!list.ok) return apiFailure(list.status);
  const pdf = buildTablePdf(
    depositsPdfContent({
      tenantName: req.tenantName,
      query,
      labels: await walletFilterLabels(session, query),
      totals: list.first,
      items: list.items,
      generatedAt: req.generatedAt,
    }),
  );
  return fileResponse(pdf, 'pdf', `recargas-${query.from}-a-${query.to}`);
}
