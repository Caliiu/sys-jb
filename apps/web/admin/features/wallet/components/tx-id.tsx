import { CopyButton } from '@/admin/components/copy-button';

/** Id da transação no gateway: cortado na tabela (inteiro no title), com o botão de copiar. */
export function TxId({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex max-w-44 items-center gap-1">
      <span className="truncate font-mono text-xs" title={value}>
        {value}
      </span>
      <CopyButton value={value} label="TxID" />
    </div>
  );
}
