import { adminApi } from '@/lib/admin/admin-api';
import { buildTablePdf } from '@/lib/admin/table-pdf';
import {
  apiFailure,
  fetchAllPages,
  fileResponse,
  walletExportRequest,
  walletFilterLabels,
} from '@/lib/admin/wallet-movements-export';
import { withdrawalsApiQuery } from '@/lib/admin/wallet-movements-query';
import { WALLET_PDF_MAX_ROWS, withdrawalsPdfContent } from '@/lib/admin/wallet-movements-report';

/** PDF das Saques com os filtros e a pesquisa da URL (todas as páginas, até WALLET_PDF_MAX_ROWS). */
export async function GET(request: Request) {
  const req = await walletExportRequest('withdrawals', request);
  if (!req.ok) return req.response;
  const { session, query } = req;
  const list = await fetchAllPages(
    (page, pageSize) => adminApi.listWithdrawals(session, { ...withdrawalsApiQuery(query), page, pageSize }),
    WALLET_PDF_MAX_ROWS,
  );
  if (!list.ok) return apiFailure(list.status);
  const pdf = buildTablePdf(
    withdrawalsPdfContent({
      tenantName: req.tenantName,
      query,
      labels: await walletFilterLabels(session, query),
      totals: list.first,
      items: list.items,
      generatedAt: req.generatedAt,
    }),
  );
  return fileResponse(pdf, 'pdf', `saques-${query.from}-a-${query.to}`);
}
