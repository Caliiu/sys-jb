/**
 * Linha que só aparece na impressão: os filtros da tela (que somem ao imprimir, junto com o menu) e quando foi
 * gerado, para o papel dizer o que mostra.
 */
export function PrintHeader({ parts }: { parts: ReadonlyArray<string | null | false> }) {
  return (
    <p data-print-header className="hidden text-sm print:block">
      {parts.filter(Boolean).join(' · ')}
    </p>
  );
}
