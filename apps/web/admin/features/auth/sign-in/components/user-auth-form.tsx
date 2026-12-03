'use client';

import { useState } from 'react';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { Loader2, LockKeyhole, LogIn, Mail, ShieldCheck } from 'lucide-react';
import { adminLoginAction } from '@/app/admin/actions';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { cn } from '@/admin/lib/utils';
import { Button } from '@/admin/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/admin/components/ui/form';
import { Input } from '@/admin/components/ui/input';
import { PasswordInput } from '@/admin/components/password-input';

const formSchema = z.object({
  email: z.email({
    error: (iss) => (iss.input === '' ? 'Informe o e-mail.' : 'E-mail inválido.'),
  }),
  password: z.string().min(1, 'Informe a senha.'),
  otp: z.string().regex(/^\d{6}$/, 'Informe os 6 dígitos do autenticador.'),
});

/** Campos altos com ícone à esquerda (como na referência do login). */
const FIELD = 'h-12 ps-11 text-base md:text-base';
const ICON = 'pointer-events-none absolute start-4 top-1/2 z-10 size-5 -translate-y-1/2 text-muted-foreground';

export function UserAuthForm({ className, ...props }: React.HTMLAttributes<HTMLFormElement>) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: '',
      password: '',
      otp: '',
    },
  });

  async function onSubmit(data: z.infer<typeof formSchema>) {
    setIsLoading(true);
    setError(null);
    try {
      // O token vai só para o cookie HttpOnly (server action); o navegador não o recebe.
      const result = await adminLoginAction(data);
      if (result.ok) {
        router.replace(ADMIN_ROUTES.home);
        router.refresh();
        return;
      }
      setError(result.message);
    } catch {
      setError('Não foi possível entrar. Tente novamente.');
    }
    setIsLoading(false);
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className={cn('grid gap-4', className)} {...props}>
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>E-mail</FormLabel>
              <div className="relative">
                <Mail className={ICON} aria-hidden />
                <FormControl>
                  <Input
                    type="email"
                    autoComplete="username"
                    placeholder="nome@exemplo.com"
                    className={FIELD}
                    {...field}
                  />
                </FormControl>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Senha</FormLabel>
              <div className="relative">
                <LockKeyhole className={ICON} aria-hidden />
                <FormControl>
                  <PasswordInput
                    autoComplete="current-password"
                    placeholder="••••••••"
                    inputClassName={`${FIELD} pe-11`}
                    {...field}
                  />
                </FormControl>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="otp"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Código do autenticador</FormLabel>
              <div className="relative">
                <ShieldCheck className={ICON} aria-hidden />
                <FormControl>
                  <Input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="000000"
                    className={FIELD}
                    {...field}
                  />
                </FormControl>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <Button className="mt-2 h-12 text-base shadow-lg shadow-primary/15" disabled={isLoading}>
          {isLoading ? <Loader2 className="animate-spin" /> : <LogIn />}
          Entrar
        </Button>
      </form>
    </Form>
  );
}
