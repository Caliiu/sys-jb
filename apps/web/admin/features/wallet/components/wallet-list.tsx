'use client';

import { X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { type ReportColumn, ReportTable } from '@/admin/components/report-table';
import { ReportToolbar } from '@/admin/components/report-toolbar';
import { PageSizeSelect, UrlPagination, showingText } from '@/admin/components/url-pagination';
import { walletExportHref, walletTotalPages } from '@/lib/admin/wallet-movements-format';
import {
  type WalletMovementKind,
  type WalletMovementsQuery,
  walletMovementsHref,
} from '@/lib/admin/wallet-movements-query';

type WalletListProps<T> = {
  kind: WalletMovementKind;
  query: WalletMovementsQuery;
  /** Nome acessível da tabela. */
  label: string;
  columns: ReadonlyArray<ReportColumn<T>>;
  items: readonly T[];
  rowKey: (row: T) => string;
  /** Linhas do filtro inteiro e a página aberta (da API). */
  total: number;
  page: number;
  emptyText: string;
  /** Linha de totais do período (`<TableRow>`). */
  footer?: ReactNode;
};

/**
 * Barra (resultados por página, pesquisa no servidor, Imprimir, PDF, CSV), a tabela com a linha de totais e a
 * paginação. A pesquisa (TxID, nome ou ID) vai na URL e vale para todas as páginas.
 */
export function WalletList<T>({
  kind,
  query,
  label,
  columns,
  items,
  rowKey,
  total,
  page,
  emptyText,
  footer,
}: WalletListProps<T>) {
  const router = useRouter();
  const [search, setSearch] = useState(query.search);
  const hrefFor = (next: Partial<WalletMovementsQuery>) => walletMovementsHref(kind, { ...query, page: 1, ...next });

  return (
    <div className="flex flex-col gap-4">
      <ReportToolbar
        search={search}
        onSearchChange={setSearch}
        onSearchSubmit={(value) => router.push(hrefFor({ search: value }))}
        placeholder="Pesquisar TxID, nome ou ID..."
        pdfHref={walletExportHref(kind, query, 'pdf')}
        csvHref={walletExportHref(kind, query, 'csv')}
        start={<PageSizeSelect pageSize={query.pageSize} onChange={(pageSize) => router.push(hrefFor({ pageSize }))} />}
      >
        {query.search && (
          <p aria-live="polite" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>
              {total === 1 ? '1 resultado' : `${total} resultados`} para <strong>“{query.search}”</strong>
            </span>
            <Link
              href={hrefFor({ search: '' })}
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              <X className="size-3.5" /> Limpar pesquisa
            </Link>
          </p>
        )}
      </ReportToolbar>
      <ReportTable
        label={label}
        columns={columns}
        rows={items}
        rowKey={rowKey}
        emptyText={query.search ? 'Nada encontrado para essa pesquisa.' : emptyText}
        footer={items.length > 0 ? footer : undefined}
      />
      <UrlPagination
        page={page}
        totalPages={walletTotalPages(total, query.pageSize)}
        pageSize={query.pageSize}
        hideSizes
        summary={<p className="text-sm text-muted-foreground">{showingText(page, query.pageSize, total)}</p>}
        hrefFor={(next, pageSize = query.pageSize) => walletMovementsHref(kind, { ...query, page: next, pageSize })}
      />
    </div>
  );
}
