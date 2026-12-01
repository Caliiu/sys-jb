import { BravoClover } from '@/admin/assets/bravo-logo';

type AuthLayoutProps = {
  children: React.ReactNode;
};

/** Forma de seta do painel da esquerda: reto em cima e embaixo, ponta no meio da altura. */
const ARROW = 'polygon(0 0, 57% 0, 100% 50%, 57% 100%, 0 100%)';

/**
 * Tela de entrada do painel (marca Bravo Loterias): painel azul-marinho em seta à esquerda com o trevo e o slogan
 * (só em telas largas) e o cartão de login à direita.
 */
export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="flex min-h-svh bg-[#f5f8fc] dark:bg-background">
      <div className="relative hidden w-[47%] shrink-0 lg:block" aria-hidden>
        {/* Borda clara da seta: a mesma forma, atrás, um pouco mais larga. */}
        <div className="absolute inset-y-0 left-0 w-[calc(100%+6px)] bg-[#1d2a3f]" style={{ clipPath: ARROW }} />
        <div className="absolute inset-0 bg-[#00112b]" style={{ clipPath: ARROW }} />
        {/* O texto avança um pouco sobre a ponta da seta, como na referência; nunca quebra linha. */}
        <div className="relative flex h-full w-[80%] flex-col items-center justify-center px-10">
          <BravoClover className="size-40 text-white xl:size-48" />
          <div className="mt-2 text-4xl leading-tight font-bold tracking-tight whitespace-nowrap xl:text-6xl">
            <p className="text-white">Sua operação.</p>
            <p className="ps-[0.2em] text-[#1d2a3f]">Sob controle.</p>
          </div>
        </div>
      </div>

      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">{children}</main>
    </div>
  );
}
