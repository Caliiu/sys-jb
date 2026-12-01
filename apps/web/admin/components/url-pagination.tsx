'use client';

import { ChevronLeftIcon, ChevronRightIcon, DoubleArrowLeftIcon, DoubleArrowRightIcon } from '@radix-ui/react-icons';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode } from 'react';
import { Button } from '@/admin/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import { cn, getPageNumbers } from '@/admin/lib/utils';
import { PAGE_SIZES } from '@/lib/admin/page-size';

type UrlPaginationProps = {
  page: number;
  totalPages: number;
  pageSize: number;
  /** Endereço de uma página (e do tamanho dela) com os filtros atuais. */
  hrefFor: (page: number, pageSize?: number) => string;
  /** Opções de tamanho da página (padrão: as do painel, 10/25/50/100). */
  sizes?: readonly number[];
  /** Texto ao lado do seletor de tamanho (e o nome acessível dele). */
  sizeLabel?: string;
  /** Esconde o seletor de tamanho (quando a tela já o mostra em outro lugar, ex.: na barra acima da tabela). */
  hideSizes?: boolean;
  /** Texto à esquerda no lugar do seletor de tamanho (ex.: "Mostrando 1 até 10 de 42 registros"). */
  summary?: ReactNode;
};

/** "Mostrando 11 até 20 de 42 registros" ("Nenhum registro" quando não há). */
export function showingText(page: number, pageSize: number, total: number): string {
  if (total === 0) return 'Nenhum registro';
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return `Mostrando ${first} até ${last} de ${total} ${total === 1 ? 'registro' : 'registros'}`;
}

/** Botão de página: link quando dá para ir, botão desabilitado quando não. */
function PageButton({
  href,
  label,
  className,
  current,
  children,
}: {
  href: string | null;
  label: string;
  className?: string;
  current?: boolean;
  children: ReactNode;
}) {
  if (!href) {
    return (
      <Button variant="outline" className={className} aria-label={label} disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button variant={current ? 'default' : 'outline'} className={className} asChild>
      <Link href={href} aria-label={label} aria-current={current ? 'page' : undefined}>
        {children}
      </Link>
    </Button>
  );
}

/** Seletor "Resultados por página" (volta à primeira página ao trocar, por quem o usa). */
export function PageSizeSelect({
  pageSize,
  sizes: sizeOptions = PAGE_SIZES,
  label = 'Resultados por página',
  onChange,
  className,
}: {
  pageSize: number;
  sizes?: readonly number[];
  label?: string;
  onChange: (size: number) => void;
  className?: string;
}) {
  // Tamanho da URL fora das opções (ex.: 10 numa lista que oferece 25/50/100): continua escolhível.
  const sizes = sizeOptions.includes(pageSize) ? [...sizeOptions] : [pageSize, ...sizeOptions];
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Select value={String(pageSize)} onValueChange={(value) => onChange(Number(value))}>
        <SelectTrigger className="h-8 w-17.5" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent side="top">
          {sizes.map((size) => (
            <SelectItem key={size} value={String(size)}>
              {size}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="hidden text-sm font-medium sm:block">{label}</p>
    </div>
  );
}

/** Paginação do template, mas pela URL (a lista vem paginada do servidor). */
export function UrlPagination({
  page,
  totalPages: rawTotal,
  pageSize,
  hrefFor,
  sizes: sizeOptions = PAGE_SIZES,
  sizeLabel = 'Resultados por página',
  hideSizes = false,
  summary,
}: UrlPaginationProps) {
  const router = useRouter();
  const totalPages = Math.max(1, rawTotal);
  const hasPrevious = page > 1;
  const hasNext = page < totalPages;

  return (
    <nav
      aria-label="Paginação"
      className={cn(
        'flex items-center justify-between overflow-clip px-2 print:hidden',
        '@max-2xl/content:flex-col-reverse @max-2xl/content:gap-4',
      )}
      style={{ overflowClipMargin: 1 }}
    >
      <div className="flex w-full items-center justify-between">
        <div className="flex w-25 items-center justify-center text-sm font-medium @2xl/content:hidden">
          Página {page} de {totalPages}
        </div>
        {summary}
        {!hideSizes && (
          <PageSizeSelect
            pageSize={pageSize}
            sizes={sizeOptions}
            label={sizeLabel}
            onChange={(size) => router.push(hrefFor(1, size))}
            className="@max-2xl/content:flex-row-reverse"
          />
        )}
      </div>

      <div className="flex items-center sm:space-x-6 lg:space-x-8">
        <div className="flex w-25 items-center justify-center text-sm font-medium @max-3xl/content:hidden">
          Página {page} de {totalPages}
        </div>
        <div className="flex items-center space-x-2">
          <PageButton
            href={hasPrevious ? hrefFor(1) : null}
            label="Primeira página"
            className="size-8 p-0 @max-md/content:hidden"
          >
            <DoubleArrowLeftIcon className="h-4 w-4" />
          </PageButton>
          <PageButton href={hasPrevious ? hrefFor(page - 1) : null} label="Página anterior" className="size-8 p-0">
            <ChevronLeftIcon className="h-4 w-4" />
          </PageButton>
          {getPageNumbers(page, totalPages).map((pageNumber, index) =>
            pageNumber === '...' ? (
              <span key={`dots-${index}`} className="px-1 text-sm text-muted-foreground">
                ...
              </span>
            ) : (
              <PageButton
                key={pageNumber}
                href={hrefFor(pageNumber as number)}
                label={`Ir para a página ${pageNumber}`}
                current={pageNumber === page}
                className="h-8 min-w-8 px-2"
              >
                {pageNumber}
              </PageButton>
            ),
          )}
          <PageButton href={hasNext ? hrefFor(page + 1) : null} label="Próxima página" className="size-8 p-0">
            <ChevronRightIcon className="h-4 w-4" />
          </PageButton>
          <PageButton
            href={hasNext ? hrefFor(totalPages) : null}
            label="Última página"
            className="size-8 p-0 @max-md/content:hidden"
          >
            <DoubleArrowRightIcon className="h-4 w-4" />
          </PageButton>
        </div>
      </div>
    </nav>
  );
}
