'use client';

import { type FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { User, Phone, FileText, Calendar, Eye, EyeOff, ArrowLeft, Lock } from 'lucide-react';
import AuthLayout from '@/components/auth/AuthLayout';
import AuthInput from '@/components/auth/AuthInput';
import FormError from '@/components/auth/FormError';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/hooks/useAuth';
import { registerSchema } from '@/schemas/register.schema';
import { birthDateBrToIso, maskBirthDateInput, maskCpfInput, maskPhoneInput } from '@/lib/masks';
import { ApiError } from '@/services/http';

export default function RegisterPage({ inviteCode }: { inviteCode?: string }) {
  const { register } = useAuth();
  const router = useRouter();
  const toast = useToast();

  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [cpf, setCpf] = useState('');
  const [nascimento, setNascimento] = useState('');
  const [senha, setSenha] = useState('');
  const [showSenha, setShowSenha] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    setError(null);

    const parsed = registerSchema.safeParse({
      name: nome,
      cpf,
      phone: telefone,
      birthDate: birthDateBrToIso(nascimento),
      password: senha,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Verifique os dados informados.');
      return;
    }

    setIsSubmitting(true);
    try {
      await register({ ...parsed.data, inviteCode });
      toast.show('Cadastro concluído. Entre com seu CPF e senha.');
      router.replace('/login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível concluir o cadastro.');
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout banner={
      <header>
        <Link href="/login" className="mb-4 inline-flex size-10 items-center justify-center rounded-full bg-white/10" aria-label="Voltar">
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="text-3xl font-bold leading-tight tracking-tight">Cadastre-se</h1>
        <p className="mt-2 text-sm text-white/90">Preencha seus dados de cadastro</p>
      </header>
    }>
      <form onSubmit={handleSubmit} noValidate>
        <div className="flex flex-col gap-3">
          <AuthInput
            type="text"
            placeholder="Nome completo"
            autoComplete="name"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            icon={<User className="w-4 h-4" aria-hidden />}
          />
          <AuthInput
            type="tel"
            placeholder="Telefone"
            autoComplete="tel-national"
            value={telefone}
            onChange={(e) => setTelefone(maskPhoneInput(e.target.value))}
            icon={<Phone className="w-4 h-4" aria-hidden />}
          />
          <AuthInput
            type="text"
            inputMode="numeric"
            placeholder="CPF"
            autoComplete="off"
            value={cpf}
            onChange={(e) => setCpf(maskCpfInput(e.target.value))}
            icon={<FileText className="w-4 h-4" aria-hidden />}
          />
          <AuthInput
            type="text"
            inputMode="numeric"
            placeholder="Data de nascimento (DD/MM/AAAA)"
            autoComplete="bday"
            value={nascimento}
            onChange={(e) => setNascimento(maskBirthDateInput(e.target.value))}
            icon={<Calendar className="w-4 h-4" aria-hidden />}
          />
          <AuthInput
            type={showSenha ? 'text' : 'password'}
            placeholder="Senha"
            autoComplete="new-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            icon={<Lock className="size-4" aria-hidden />}
            trailing={
              <button
                type="button"
                onClick={() => setShowSenha((v) => !v)}
                className="grid size-9 place-items-center rounded-lg"
                aria-label={showSenha ? 'Ocultar senha' : 'Mostrar senha'}
                aria-pressed={showSenha}
              >
                {showSenha ? <EyeOff className="w-4 h-4" aria-hidden /> : <Eye className="w-4 h-4" aria-hidden />}
              </button>
            }
          />
        </div>

        <FormError message={error} className="mt-4" />

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-8 min-h-13 w-full rounded-2xl bg-brand-button py-3.5 text-[15px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-60"
        >
          {isSubmitting ? 'Enviando...' : 'Avançar'}
        </button>

      </form>
    </AuthLayout>
  );
}
