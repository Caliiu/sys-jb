import { adminApi } from '@/lib/admin/admin-api';
import { apiFailure, fetchAllPages, fileResponse, walletExportRequest } from '@/lib/admin/wallet-movements-export';
import { withdrawalsApiQuery } from '@/lib/admin/wallet-movements-query';
import { WALLET_CSV_MAX_ROWS, withdrawalsCsv } from '@/lib/admin/wallet-movements-report';

/** CSV das Saques com os filtros e a pesquisa da URL (todas as páginas, até WALLET_CSV_MAX_ROWS). */
export async function GET(request: Request) {
  const req = await walletExportRequest('withdrawals', request);
  if (!req.ok) return req.response;
  const { session, query } = req;
  const list = await fetchAllPages(
    (page, pageSize) => adminApi.listWithdrawals(session, { ...withdrawalsApiQuery(query), page, pageSize }),
    WALLET_CSV_MAX_ROWS,
  );
  if (!list.ok) return apiFailure(list.status);
  return fileResponse(withdrawalsCsv(list.items), 'csv', `saques-${query.from}-a-${query.to}`);
}
