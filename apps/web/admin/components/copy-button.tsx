'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/admin/components/ui/button';
import { cn } from '@/admin/lib/utils';

type CopyButtonProps = {
  /** Texto copiado. */
  value: string;
  /** O que é copiado, para o nome acessível ("Copiar TxID"). */
  label: string;
  className?: string;
};

const DONE_MS = 2000;

/** Botão pequeno que copia um valor (TxID, chave Pix) e confirma com o ícone e um aviso. */
export function CopyButton({ value, label, className }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), DONE_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success('Copiado para a área de transferência.');
    } catch {
      toast.error('Não foi possível copiar. Selecione e copie o texto.');
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={`Copiar ${label}`}
      title={`Copiar ${label}`}
      onClick={() => void copy()}
      className={cn('size-6 shrink-0 text-muted-foreground print:hidden', className)}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </Button>
  );
}
