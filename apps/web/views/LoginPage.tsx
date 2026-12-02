'use client';

import { type FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, User } from 'lucide-react';
import AuthLayout from '@/components/auth/AuthLayout';
import AuthInput from '@/components/auth/AuthInput';
import FormError from '@/components/auth/FormError';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/hooks/useAuth';
import { loginSchema } from '@/schemas/login.schema';
import { maskCpfInput } from '@/lib/masks';
import { askPushOnLogin } from '@/lib/push-client';
import { ApiError } from '@/services/http';

// Visual do LoginPage original, com login só por CPF ("CPF ou Telefone" -> "CPF").
// `pushPublicKey`: chave das notificações; com ela, o toque em "Entrar" no app instalado pede a permissão.
export default function LoginPage({ pushPublicKey = null }: { pushPublicKey?: string | null }) {
  const { login } = useAuth();
  const router = useRouter();
  const toast = useToast();

  const [cpf, setCpf] = useState('');
  const [senha, setSenha] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    setError(null);

    const parsed = loginSchema.safeParse({ cpf, password: senha });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }

    // Ainda dentro do toque (o iPhone só mostra a janela de permissão assim); o login não espera a resposta.
    askPushOnLogin(pushPublicKey);
    setIsSubmitting(true);
    try {
      await login(parsed.data);
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível entrar. Tente novamente.');
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <header className="mb-6">
        <h1 className="text-3xl font-bold leading-tight tracking-tight">Faça seu login</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Acesse sua conta e aproveite todos os nossos recursos.
        </p>
      </header>
      <form onSubmit={handleSubmit} noValidate>
        <div className="flex flex-col gap-3">
          <AuthInput
            type="text"
            inputMode="numeric"
            placeholder="CPF"
            autoComplete="username"
            value={cpf}
            onChange={(e) => setCpf(maskCpfInput(e.target.value))}
            icon={<User className="size-5" aria-hidden />}
          />
          <AuthInput
            type="password"
            placeholder="Senha"
            autoComplete="current-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            icon={<Lock className="w-4 h-4" aria-hidden />}
          />
        </div>

        <FormError message={error} />

        <div className="flex justify-end mt-2">
          <button
            type="button"
            onClick={() => toast.comingSoon('Recuperação de senha')}
            className="text-brand-primary text-[13px] font-semibold"
          >
            Esqueceu sua senha?
          </button>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-8 min-h-13 w-full rounded-2xl bg-brand-button py-3.5 text-[15px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-60"
        >
          {isSubmitting ? 'Entrando...' : 'Entrar'}
        </button>

        <div className="flex items-center gap-3 my-5" aria-hidden>
          <span className="flex-1 h-px bg-slate-200" />
          <span className="text-slate-600 text-[12px] font-medium">ou</span>
          <span className="flex-1 h-px bg-slate-200" />
        </div>

        <Link
          href="/cadastro"
          className="flex min-h-13 w-full items-center justify-center rounded-2xl bg-slate-200/70 py-3.5 text-[15px] font-bold text-brand-primary transition-transform active:scale-[0.98]"
        >
          Cadastre-se
        </Link>
      </form>
    </AuthLayout>
  );
}
