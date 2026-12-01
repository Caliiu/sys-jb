'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { AdminActionResult } from '@/lib/admin/admin-result';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';

/**
 * Ação do Gerente numa linha (liberar, recusar, concluir): roda a server action, avisa e recarrega a lista. Sessão
 * encerrada leva ao login; outra falha fica no diálogo (`error`).
 */
export function useWalletAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function run(action: () => Promise<AdminActionResult<unknown>>, success: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        toast.success(success);
        startTransition(() => router.refresh());
        return true;
      }
      if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
      else setError(result.message);
    } catch {
      setError('Não foi possível concluir. Tente novamente.');
    } finally {
      setBusy(false);
    }
    return false;
  }

  return { busy, error, setError, run };
}
