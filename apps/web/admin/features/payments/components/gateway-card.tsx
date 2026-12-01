'use client';

import {
  type AdminPaymentGateway,
  type AdminPaymentSettings,
  PAYMENT_CREDENTIAL_PATTERN,
  PAYMENT_GATEWAY_INFO,
} from '@sysjb/contracts';
import { CircleCheck, CircleX, ExternalLink } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { savePaymentGatewayAction, setPaymentGatewayActiveAction, testPaymentGatewayAction } from '@/app/admin/actions';
import { ConfirmDialog } from '@/admin/components/confirm-dialog';
import { FieldError } from '@/admin/components/field-error';
import { PasswordInput } from '@/admin/components/password-input';
import { Alert, AlertDescription, AlertTitle } from '@/admin/components/ui/alert';
import { Badge } from '@/admin/components/ui/badge';
import { Button } from '@/admin/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { Checkbox } from '@/admin/components/ui/checkbox';
import { Input } from '@/admin/components/ui/input';
import { Label } from '@/admin/components/ui/label';
import type { AdminActionResult } from '@/lib/admin/admin-result';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { formatBrl } from '@/lib/currency';
import { formatDateTime } from '@/lib/datetime';

type GatewayCardProps = {
  gateway: AdminPaymentGateway;
  /** Outro gateway já é o ativo da banca (ativar este o substitui). */
  anotherActive: boolean;
  /** `payments.manage`: grava credenciais, testa e ativa. Sem ela, só consulta. */
  canManage: boolean;
  /** false: o servidor está sem PAYMENTS_SECRET_KEY (não dá para gravar nem testar). */
  available: boolean;
  onSettings: (settings: AdminPaymentSettings) => void;
};

type TestOutcome = { ok: boolean; message: string };

/**
 * Problemas das credenciais digitadas (chaves da API: clientId, clientSecret); vazio = válido. A API grava as duas
 * juntas (substituem as salvas), então trocar exige as duas; deixar as duas em branco mantém as salvas.
 */
export function validateCredentials(
  input: { clientId: string; clientSecret: string },
  labels: { clientId: string; clientSecret: string },
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const key of ['clientId', 'clientSecret'] as const) {
    const value = input[key].trim();
    if (!value) errors[key] = `Informe o ${labels[key]}.`;
    else if (!PAYMENT_CREDENTIAL_PATTERN.test(value)) errors[key] = '8 a 256 caracteres, sem espaços.';
  }
  return errors;
}

/**
 * Um gateway: situação (ativo, configurado), credenciais (só gravar: o segredo nunca volta do servidor nem é
 * preenchido na tela), "Testar conexão" e tornar ativo/desativar, com confirmação.
 */
export function GatewayCard({ gateway, anotherActive, canManage, available, onSettings }: GatewayCardProps) {
  const router = useRouter();
  const info = PAYMENT_GATEWAY_INFO[gateway.gateway];
  const id = `gateway-${gateway.gateway.toLowerCase()}`;
  const labels = { clientId: info.clientIdLabel, clientSecret: info.clientSecretLabel };
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [activate, setActivate] = useState(gateway.active || !anotherActive);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [testOutcome, setTestOutcome] = useState<TestOutcome | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState<'save' | 'test' | 'active' | null>(null);
  const [pending, startTransition] = useTransition();

  const editable = canManage && available;
  const blank = !clientId.trim() && !clientSecret.trim();

  /** Roda uma ação do painel com o mesmo tratamento de sessão e erro; devolve os dados ou null. */
  const run = <T,>(
    kind: 'save' | 'test' | 'active',
    action: () => Promise<AdminActionResult<T>>,
    onOk: (data: T) => void,
  ) => {
    setBusy(kind);
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          onOk(result.data);
          return;
        }
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setErrors(result.fieldErrors ?? {});
        setMessage(result.message);
      } finally {
        setBusy(null);
      }
    });
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    const invalid = validateCredentials({ clientId, clientSecret }, labels);
    setErrors(invalid);
    setMessage(null);
    if (Object.keys(invalid).length > 0) return;
    run(
      'save',
      () =>
        savePaymentGatewayAction(gateway.gateway, {
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
          activate,
        }),
      (settings) => {
        // O segredo sai da tela assim que foi gravado.
        setClientId('');
        setClientSecret('');
        setTestOutcome(null);
        onSettings(settings);
        toast.success('Credenciais salvas. Use "Testar conexão" para conferir.');
        router.refresh();
      },
    );
  };

  const test = () => {
    setTestOutcome(null);
    run(
      'test',
      () => testPaymentGatewayAction(gateway.gateway),
      (result) =>
        setTestOutcome({
          ok: result.ok,
          message:
            result.ok && result.balanceCents !== null
              ? `${result.message} Saldo na conta: ${formatBrl(result.balanceCents)}.`
              : result.message,
        }),
    );
  };

  const toggleActive = () =>
    run(
      'active',
      () => setPaymentGatewayActiveAction(gateway.gateway, !gateway.active),
      (settings) => {
        setConfirmOpen(false);
        onSettings(settings);
        toast.success(
          gateway.active
            ? `${info.label} desativado: a recarga Pix fica indisponível.`
            : `${info.label} agora é o gateway ativo.`,
        );
        router.refresh();
      },
    );

  const clearError = (key: string) => {
    setErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  return (
    <Card role="group" aria-label={info.label}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {info.label}
          {gateway.active && <Badge>Ativo</Badge>}
          {gateway.configured ? (
            <Badge variant="secondary">Configurado</Badge>
          ) : (
            <Badge variant="outline">Sem credenciais</Badge>
          )}
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Credencial gravada:{' '}
            <span className="font-medium text-foreground tabular-nums">{gateway.credentialsHint ?? '—'}</span>
          </span>
          {gateway.updatedAt && (
            <span>
              Última alteração: {formatDateTime(gateway.updatedAt)}
              {gateway.updatedBy ? ` · ${gateway.updatedBy.name}` : ''}
            </span>
          )}
          <a
            href={info.docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
          >
            Documentação
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {editable && (
          <form onSubmit={save} noValidate aria-label={`Credenciais ${info.label}`} className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">{info.requirements}</p>
            {gateway.configured && (
              <p className="text-sm text-muted-foreground">
                Deixe os campos em branco para manter as credenciais salvas. Para trocar, informe as duas.
              </p>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-client-id`}>{info.clientIdLabel}</Label>
                <Input
                  id={`${id}-client-id`}
                  value={clientId}
                  placeholder={gateway.configured ? '•••• salvo' : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={pending}
                  aria-invalid={!!errors.clientId}
                  aria-describedby={errors.clientId ? `${id}-client-id-error` : undefined}
                  onChange={(event) => {
                    setClientId(event.target.value);
                    clearError('clientId');
                  }}
                />
                <FieldError id={`${id}-client-id-error`} message={errors.clientId} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-client-secret`}>{info.clientSecretLabel}</Label>
                <PasswordInput
                  id={`${id}-client-secret`}
                  value={clientSecret}
                  placeholder={gateway.configured ? '•••• salvo' : undefined}
                  autoComplete="new-password"
                  spellCheck={false}
                  disabled={pending}
                  aria-invalid={!!errors.clientSecret}
                  aria-describedby={errors.clientSecret ? `${id}-client-secret-error` : undefined}
                  onChange={(event) => {
                    setClientSecret(event.target.value);
                    clearError('clientSecret');
                  }}
                />
                <FieldError id={`${id}-client-secret-error`} message={errors.clientSecret} />
              </div>
            </div>
            {!gateway.active && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-activate`}
                  checked={activate}
                  disabled={pending}
                  onCheckedChange={(checked) => setActivate(checked === true)}
                />
                <Label htmlFor={`${id}-activate`} className="font-normal">
                  Tornar ativo ao salvar{anotherActive ? ' (substitui o gateway ativo)' : ''}
                </Label>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || blank}>
                {busy === 'save' ? 'Salvando…' : 'Salvar credenciais'}
              </Button>
              {gateway.configured && (
                <>
                  <Button type="button" variant="outline" onClick={test} disabled={pending}>
                    {busy === 'test' ? 'Testando…' : 'Testar conexão'}
                  </Button>
                  <Button
                    type="button"
                    variant={gateway.active ? 'destructive' : 'outline'}
                    onClick={() => setConfirmOpen(true)}
                    disabled={pending}
                  >
                    {gateway.active ? 'Desativar' : 'Tornar ativo'}
                  </Button>
                </>
              )}
            </div>
          </form>
        )}

        {testOutcome && (
          <Alert variant={testOutcome.ok ? 'default' : 'destructive'}>
            {testOutcome.ok ? <CircleCheck /> : <CircleX />}
            <AlertTitle>{testOutcome.ok ? 'Conexão ok' : 'Erro na conexão'}</AlertTitle>
            <AlertDescription>{testOutcome.message}</AlertDescription>
          </Alert>
        )}

        {message && (
          <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}

        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={(open) => !pending && setConfirmOpen(open)}
          title={gateway.active ? `Desativar ${info.label}?` : `Tornar ${info.label} o gateway ativo?`}
          desc={
            gateway.active
              ? 'Sem gateway ativo, a recarga Pix e os saques ficam indisponíveis para os jogadores.'
              : anotherActive
                ? 'As novas recargas Pix e os saques passam a usar este gateway, no lugar do ativo hoje.'
                : 'As novas recargas Pix e os saques passam a usar este gateway.'
          }
          cancelBtnText="Cancelar"
          confirmText={busy === 'active' ? 'Aguarde…' : gateway.active ? 'Desativar' : 'Tornar ativo'}
          destructive={gateway.active}
          isLoading={pending}
          handleConfirm={toggleActive}
        />
      </CardContent>
    </Card>
  );
}
