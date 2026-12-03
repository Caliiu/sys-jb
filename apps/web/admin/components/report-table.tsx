import { type ReactNode } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/admin/components/ui/table';

/** Coluna da tabela: título e conteúdo da célula de uma linha. */
export interface ReportColumn<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
}

type ReportTableProps<T> = {
  /** Nome acessível da tabela. */
  label: string;
  columns: ReadonlyArray<ReportColumn<T>>;
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** Texto quando não há linhas. */
  emptyText: ReactNode;
  /** Linha(s) de rodapé (ex.: totais do filtro inteiro), já com as células (`<TableRow>`). */
  footer?: ReactNode;
  compact?: boolean;
};

/**
 * Tabela no estilo do template, sem ordenar pelo cabeçalho: as listas vêm paginadas do servidor e ordenar só a página
 * aberta enganaria.
 */
export function ReportTable<T>({ label, columns, rows, rowKey, emptyText, footer, compact }: ReportTableProps<T>) {
  return (
    // @container (inline-size): a largura da tabela não empurra a página; ela rola dentro deste quadro e o texto de
    // "vazio" (fora da área que rola) fica centralizado na largura visível, também no celular.
    <div className="@container w-full min-w-0 overflow-hidden rounded-md border">
      <Table
        aria-label={label}
        className={compact ? 'text-xs [&_th]:h-8 [&_th]:px-1 [&_td]:px-1 [&_td]:py-1.5 [&_th_svg]:size-3' : undefined}
      >
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.id}>{column.header}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {rows.length > 0 && (
          <TableBody>
            {rows.map((row) => (
              <TableRow key={rowKey(row)}>
                {columns.map((column) => (
                  <TableCell key={column.id}>{column.cell(row)}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        )}
        {footer && <TableFooter>{footer}</TableFooter>}
      </Table>
      {/* Fora da área que rola de lado: no celular o texto fica inteiro na largura da tela. */}
      {rows.length === 0 && (
        <p role="status" className="border-t px-4 py-8 text-center text-sm text-muted-foreground">
          {emptyText}
        </p>
      )}
    </div>
  );
}
