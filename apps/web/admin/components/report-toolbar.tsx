'use client';

import { FileDown, FileSpreadsheet, Printer } from 'lucide-react';
import { type FormEvent, type ReactNode, useId } from 'react';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';

type ReportToolbarProps = {
  /**
   * Texto da pesquisa. Sem `onSearchSubmit`, filtra só as linhas da página aberta (a lista vem paginada do servidor);
   * com ele, Enter pesquisa no servidor (todas as páginas). Sem `onSearchChange`, a barra fica só com os botões (a
   * tela já pesquisa nos filtros).
   */
  search?: string;
  onSearchChange?: (value: string) => void;
  /** Pesquisa no servidor: chamado com o texto ao apertar Enter. */
  onSearchSubmit?: (value: string) => void;
  placeholder?: string;
  /** Link do PDF com os filtros atuais (todas as páginas). */
  pdfHref: string;
  /** Link do CSV com os filtros atuais (todas as páginas); sem ele, o botão não aparece. */
  csvHref?: string;
  /** Algo a mais abaixo da pesquisa (ex.: atalho para buscar fora da página). */
  children?: ReactNode;
  /** Algo antes da pesquisa, na mesma linha (ex.: resultados por página). */
  start?: ReactNode;
  /** Linhas que batem com a pesquisa e linhas da página: com pesquisa, avisa que a contagem é só desta página. */
  counts?: { shown: number; onPage: number };
};

/** "1 de 2 desta página (filtro da pesquisa)" */
export const searchCountText = (shown: number, onPage: number) =>
  `${shown} de ${onPage} desta página (filtro da pesquisa)`;

/** Barra das listas em relatório: pesquisa (na página ou no servidor), Imprimir (sem o menu e os filtros), PDF e CSV. */
export function ReportToolbar({
  search = '',
  onSearchChange,
  onSearchSubmit,
  placeholder,
  pdfHref,
  csvHref,
  children,
  start,
  counts,
}: ReportToolbarProps) {
  const hintId = useId();
  const server = onSearchSubmit !== undefined;
  const hasSearch = onSearchChange !== undefined;
  const input = (
    <Input
      type="search"
      aria-label={server ? 'Pesquisar' : 'Pesquisar nesta página'}
      aria-describedby={hintId}
      placeholder={placeholder}
      value={search}
      onChange={(event) => onSearchChange?.(event.target.value)}
      className="h-8 w-full sm:w-80"
    />
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearchSubmit?.(search.trim());
  };
  return (
    <div className="flex flex-col gap-2 print:hidden">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          {start}
          {hasSearch &&
            (server ? (
              <form role="search" aria-label="Pesquisa" onSubmit={submit}>
                {input}
              </form>
            ) : (
              input
            ))}
        </div>
        {hasSearch && (
          <p id={hintId} className="sr-only">
            {server ? 'Aperte Enter para pesquisar em todas as páginas.' : 'Filtra só as linhas desta página.'}
          </p>
        )}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" type="button" onClick={() => window.print()}>
            <Printer /> Imprimir
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={pdfHref} target="_blank" rel="noopener">
              <FileDown /> PDF
            </a>
          </Button>
          {csvHref && (
            <Button variant="outline" size="sm" asChild>
              <a href={csvHref} download>
                <FileSpreadsheet /> CSV
              </a>
            </Button>
          )}
        </div>
      </div>
      {hasSearch && !server && counts && search.trim() !== '' && (
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {searchCountText(counts.shown, counts.onPage)}
        </p>
      )}
      {children}
    </div>
  );
}
