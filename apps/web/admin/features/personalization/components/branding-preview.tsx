import { Menu } from 'lucide-react';
import { brandStyle } from '@/lib/brand-style';
import { tenantInitial } from '@/lib/favicon';

type BrandingPreviewProps = {
  name: string;
  primaryColor: string;
  secondaryColor: string;
  buttonColor?: string | null;
  inviteBarText: string;
  inviteBarEnabled: boolean;
  /** Logo escolhida (blob:), a salva ou a padrão; null = só a inicial do nome. */
  logoUrl: string | null;
};

function Logo({ url, name, size }: { url: string | null; name: string; size: number }) {
  if (url) {
    // Arquivo local (blob:) ou a logo salva: <img> simples, com dimensões fixas.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" width={size} height={size} className="shrink-0 object-contain" />;
  }
  return (
    <span
      style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}
      className="inline-flex shrink-0 items-center justify-center rounded-md bg-white font-display text-brand-primary"
    >
      {tenantInitial(name || '?')}
    </span>
  );
}

/**
 * Como o jogador vê a banca com a identidade do formulário: aba do navegador, tela de login e o topo do início.
 * Simula a tela do app, por isso usa as cores da banca, e não as do painel. Só ilustração: nada aqui é clicável.
 */
export function BrandingPreview({
  name,
  primaryColor,
  secondaryColor,
  buttonColor,
  inviteBarText,
  inviteBarEnabled,
  logoUrl,
}: BrandingPreviewProps) {
  const displayName = name.trim() || 'Nome da banca';
  return (
    <figure data-testid="branding-preview" style={brandStyle({ primaryColor, secondaryColor, buttonColor })} className="w-full">
      <div aria-hidden className="flex flex-col items-center gap-3">
        {/* Aba do navegador */}
        <div className="flex w-full max-w-[316px] items-center gap-2 rounded-t-lg border border-b-0 bg-muted/40 px-3 py-2">
          <Logo url={logoUrl} name={displayName} size={16} />
          <span className="truncate text-xs">{displayName}</span>
        </div>

        <div className="flex flex-wrap justify-center gap-4">
          {/* Login */}
          <div className="flex aspect-[9/19] w-[150px] flex-col items-center justify-center gap-3 overflow-hidden rounded-[24px] border-[5px] border-foreground bg-brand-primary px-3 font-body shadow-md">
            {logoUrl ? (
              <Logo url={logoUrl} name={displayName} size={56} />
            ) : (
              <span className="text-center font-display text-[13px] leading-tight text-white">{displayName}</span>
            )}
            <div className="h-6 w-full rounded bg-white/90" />
            <div className="h-6 w-full rounded bg-white/90" />
            <div className="h-6 w-full rounded bg-brand-button" />
          </div>

          {/* Topo do início */}
          <div className="flex aspect-[9/19] w-[150px] flex-col overflow-hidden rounded-[24px] border-[5px] border-foreground bg-[#EDEDED] font-body shadow-md">
            {inviteBarEnabled && (
              <div className="flex min-h-5 items-center justify-center gap-1.5 bg-brand-orange px-1.5 py-1">
                <span className="text-center text-[7px] leading-tight font-semibold text-white">{inviteBarText}</span>
                <span className="shrink-0 rounded-sm bg-white px-1.5 text-[6.5px] font-bold text-brand-primary">
                  Indicar
                </span>
              </div>
            )}
            <div className="flex items-center gap-1.5 bg-brand-primary px-2 py-2">
              <Logo url={logoUrl} name={displayName} size={18} />
              <span className="flex-1 truncate text-[7.5px] font-semibold text-white">Olá, Jogador</span>
              <Menu className="size-3 text-white" />
            </div>
            <div className="space-y-1 bg-white p-2">
              <div className="h-1.5 w-8 rounded bg-gray-200" />
              <div className="h-2.5 w-16 rounded bg-gray-300" />
              <div className="mt-2 rounded border border-brand-primary px-1.5 py-1 text-[6.5px] font-semibold text-brand-primary">
                Ganhe convidando seus amigos
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-2">
              <div className="h-12 rounded bg-brand-primary" />
              <div className="h-12 rounded bg-brand-primary" />
              <div className="h-8 rounded bg-brand-primary" />
              <div className="h-8 rounded bg-brand-primary" />
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-2 text-center text-xs text-muted-foreground">
        Pré-visualização: aba do navegador, login e início.
      </figcaption>
    </figure>
  );
}
