'use client';

import type { AdminPaymentSettings, WithdrawalSettings } from '@sysjb/contracts';
import { Info } from 'lucide-react';
import { useState } from 'react';
import { Main } from '@/admin/components/layout/main';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { GatewayCard } from './components/gateway-card';
import { WithdrawalSettingsCard } from './components/withdrawal-settings-card';

type PaymentGatewaysProps = {
  settings: AdminPaymentSettings;
  /** Limites de saque da banca; null = não foi possível ler (mostra `withdrawalsError`). */
  withdrawals: WithdrawalSettings | null;
  withdrawalsError?: string | null;
  /** `payments.manage` (Gerente): grava, testa e ativa. Sem ela, só consulta. */
  canManage: boolean;
};

/**
 * Configurações da Operação > Gateway de Pagamento: os gateways disponíveis (um ativo por vez; sem nenhum, a recarga
 * Pix fica indisponível) e os limites de saque da banca, com a taxa que o gateway cobra da banca.
 */
export function PaymentGateways({ settings: initial, withdrawals, withdrawalsError, canManage }: PaymentGatewaysProps) {
  const [settings, setSettings] = useState(initial);
  const active = settings.gateways.find((gateway) => gateway.active);

  return (
    <Main className="flex flex-1 flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Gateway de Pagamento</h1>
        <p className="text-muted-foreground">
          Onde as recargas Pix são geradas e os saques são pagos, e os limites de saque da banca.
        </p>
      </div>

      {!settings.available && (
        <Alert variant="destructive">
          <AlertTitle>Pagamentos desligados neste servidor</AlertTitle>
          <AlertDescription>
            Falta a chave PAYMENTS_SECRET_KEY da API: não é possível gravar credenciais nem gerar Pix. Fale com o
            suporte técnico.
          </AlertDescription>
        </Alert>
      )}

      {!canManage && (
        <p className="text-sm text-muted-foreground">
          Somente consulta: só o Gerente altera o gateway e os limites de saque.
        </p>
      )}

      <section aria-labelledby="payments-gateway-title" className="flex flex-col gap-4">
        <div>
          <h2 id="payments-gateway-title" className="text-lg font-semibold">
            Gateway
          </h2>
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {active
              ? 'As recargas Pix e os saques usam o gateway ativo. As credenciais ficam cifradas e não são exibidas de novo depois de salvas.'
              : 'Nenhum gateway ativo: a recarga Pix e os saques estão indisponíveis para os jogadores.'}
          </p>
        </div>
        {settings.gateways.map((gateway) => (
          <GatewayCard
            key={gateway.gateway}
            gateway={gateway}
            anotherActive={!!active && active.gateway !== gateway.gateway}
            canManage={canManage}
            available={settings.available}
            onSettings={setSettings}
          />
        ))}
      </section>

      <section aria-labelledby="payments-withdrawals-title" className="flex flex-col gap-4">
        <div>
          <h2 id="payments-withdrawals-title" className="text-lg font-semibold">
            Saques
          </h2>
          <p className="text-sm text-muted-foreground">
            Limites dos saques dos jogadores e a taxa que o gateway cobra da banca por saque.
          </p>
        </div>
        {withdrawals ? (
          <WithdrawalSettingsCard settings={withdrawals} canManage={canManage} />
        ) : (
          <Alert variant="destructive">
            <AlertTitle>Não foi possível carregar os limites de saque</AlertTitle>
            <AlertDescription>{withdrawalsError ?? 'Tente novamente em instantes.'}</AlertDescription>
          </Alert>
        )}
      </section>
    </Main>
  );
}
