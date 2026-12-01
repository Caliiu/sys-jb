'use client';

import type { AdminBranding, AdminCommissionSettings, HomeLayout } from '@sysjb/contracts';
import { useState } from 'react';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/admin/components/ui/tabs';
import { BrandingFormCard } from './components/branding-form';
import { type HomeLayoutColors, HomeLayoutFormCard } from './components/home-layout-form';
import { ReferralValues } from './components/referral-values';
import { PERSONALIZATION_TABS, type PersonalizationTab } from './tabs';

/** Dados de uma aba: o que a API devolveu, ou a mensagem de erro (null = aba não carregada, sem permissão). */
export type TabData<T> = { data: T } | { error: string } | null;

export type PersonalizationProps = {
  /** Abas que o perfil pode ver, na ordem da tela (nunca vazio: sem nenhuma, a página mostra o 403). */
  tabs: PersonalizationTab[];
  /** Aba aberta (da URL ou a primeira permitida). */
  active: PersonalizationTab;
  branding: TabData<AdminBranding>;
  homeLayout: TabData<HomeLayout>;
  commissions: TabData<AdminCommissionSettings>;
  /** `branding.manage`: altera Identidade visual e Cards do início. */
  canManageBranding: boolean;
  /** `commissions.manage`: altera Valores. */
  canManageCommissions: boolean;
  /** Cores da banca, para a pré-visualização dos cards do início. */
  colors: HomeLayoutColors;
};

function TabError({ title, data }: { title: string; data: TabData<unknown> }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{data && 'error' in data ? data.error : 'Sem dados.'}</AlertDescription>
    </Alert>
  );
}

/**
 * Configurações da Operação > Personalização: Identidade visual e Cards do início (`branding.*`) e Valores
 * (`commissions.*`). Cada aba tem link próprio (?aba=); trocar de aba só atualiza a URL, sem recarregar.
 */
export function Personalization({
  tabs,
  active: initialActive,
  branding,
  homeLayout,
  commissions,
  canManageBranding,
  canManageCommissions,
  colors,
}: PersonalizationProps) {
  const [active, setActive] = useState(initialActive);
  const visible = PERSONALIZATION_TABS.filter((tab) => tabs.includes(tab.id));

  const change = (value: string) => {
    const tab = visible.find((item) => item.id === value);
    if (!tab) return;
    setActive(tab.id);
    // Link da aba na barra de endereço, sem nova leitura do servidor (os dados das abas já vieram).
    window.history.replaceState(null, '', tab.href);
  };

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Personalização</h1>
        <p className="text-muted-foreground">
          Como o app do jogador aparece (identidade visual e cards do início) e o percentual do Indique e ganhe.
        </p>
      </div>

      <Tabs value={active} onValueChange={change} className="gap-4">
        <TabsList aria-label="Abas da personalização" className="w-full sm:w-fit">
          {visible.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {tabs.includes('identidade-visual') && (
          <TabsContent value="identidade-visual">
            {branding && 'data' in branding ? (
              <BrandingFormCard branding={branding.data} canManage={canManageBranding} />
            ) : (
              <TabError title="Não foi possível carregar a identidade visual" data={branding} />
            )}
          </TabsContent>
        )}
        {tabs.includes('cards-inicio') && (
          <TabsContent value="cards-inicio">
            {homeLayout && 'data' in homeLayout ? (
              <HomeLayoutFormCard layout={homeLayout.data} canManage={canManageBranding} colors={colors} />
            ) : (
              <TabError title="Não foi possível carregar os cards do início" data={homeLayout} />
            )}
          </TabsContent>
        )}
        {tabs.includes('valores') && (
          <TabsContent value="valores">
            {commissions && 'data' in commissions ? (
              <ReferralValues settings={commissions.data} canManage={canManageCommissions} />
            ) : (
              <TabError title="Não foi possível carregar os valores" data={commissions} />
            )}
          </TabsContent>
        )}
      </Tabs>
    </Main>
  );
}
