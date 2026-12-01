import { BravoLogo } from '@/admin/assets/bravo-logo';
import { AuthLayout } from '../auth-layout';
import { UserAuthForm } from './components/user-auth-form';

export function SignIn() {
  return (
    <AuthLayout>
      <div className="w-full max-w-[30rem] rounded-2xl border bg-card p-6 text-card-foreground shadow-xl shadow-slate-900/5 sm:p-10">
        <div className="flex flex-col items-center text-center">
          <BravoLogo className="h-16 w-auto text-[#0b1730] sm:h-20 dark:text-foreground" />
          <h1 className="mt-6 text-2xl font-bold tracking-tight sm:text-3xl">Bem-vindo de volta</h1>
          <p className="mt-1 text-muted-foreground">Acesse sua conta para continuar.</p>
        </div>

        <UserAuthForm className="mt-8" />

        <div className="mt-8 flex items-center gap-3">
          <span className="h-px flex-1 bg-border" />
          <span className="text-sm font-medium text-foreground/80">Ainda não tem acesso?</span>
          <span className="h-px flex-1 bg-border" />
        </div>
        <p className="mt-1 text-center text-sm text-muted-foreground">Solicite ao gerente da sua banca.</p>
      </div>
    </AuthLayout>
  );
}
