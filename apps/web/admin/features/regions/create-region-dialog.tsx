'use client';

import { ADMIN_REGION_MAX_LENGTH } from '@sysjb/contracts';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Button } from '@/admin/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/admin/components/ui/dialog';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import { createRegionAction } from '@/app/admin/actions';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';

export function CreateRegionDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  function changeOpen(next: boolean) {
    if (saving) return;
    setOpen(next);
    setName('');
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await createRegionAction(name);
      if (result.ok) {
        setOpen(false);
        router.refresh();
      } else if (result.code === 'SESSION_INVALID') {
        router.replace(ADMIN_ROUTES.login);
      } else {
        setError(result.message);
      }
    } catch {
      setError('Não foi possível criar a região. Tente novamente.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button><Plus aria-hidden /> Criar região</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Criar região</DialogTitle>
          <DialogDescription>Cadastre um nome para usar nos filtros da banca.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-2">
            <Label htmlFor="region-name">Nome da região</Label>
            <Input
              id="region-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError('');
              }}
              maxLength={ADMIN_REGION_MAX_LENGTH}
              disabled={saving}
              aria-invalid={!!error}
            />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving || !name.trim()}>{saving ? 'Salvando…' : 'Salvar região'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
