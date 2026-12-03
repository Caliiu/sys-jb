// TypeScript, operator-mfa.ts, Node.js 20+: offline MFA enrollment using DATABASE_MIGRATOR_URL.
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { createPrismaClient } from '@sysjb/database';
import { encryptTotpSecret, matchingTotpStep, newTotpSecret, totpEnrollmentUri } from '../src/admin/operator-totp.js';

const rootEnv = new URL('../../../.env', import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
const { values } = parseArgs({ options: { email: { type: 'string' } }, strict: true });
const email = values.email?.trim().toLowerCase();
const connectionString = process.env.DATABASE_MIGRATOR_URL;
const authSecret = process.env.AUTH_SECRET;
if (!email || email.length > 254 || !connectionString || !authSecret || authSecret.length < 32) {
  console.error(
    'Uso: pnpm operator:mfa --email operador@banca.com (DATABASE_MIGRATOR_URL e AUTH_SECRET obrigatórias).',
  );
  process.exit(1);
}
if (!process.stdin.isTTY) {
  console.error('Execute em um terminal interativo para confirmar o código do autenticador.');
  process.exit(1);
}
const prisma = createPrismaClient({ connectionString, max: 1 });
try {
  const operator = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.login_email', ${email}, true)`;
    return tx.operator.findUnique({
      where: { email },
      select: { id: true, tenantId: true, active: true, tenant: { select: { active: true } } },
    });
  });
  if (!operator?.active || !operator.tenant.active) throw new Error('Operador ativo não encontrado.');
  const secret = newTotpSecret();
  console.log('Cadastre no autenticador; mantenha estes dados privados:');
  console.log(`Chave: ${secret}`);
  console.log(`URI: ${totpEnrollmentUri(secret, email)}`);
  console.log('A confirmação substitui o MFA anterior e encerra todas as sessões deste operador.');
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let otp: string;
  try {
    otp = (await terminal.question('Digite o código de 6 dígitos para confirmar: ')).trim();
  } finally {
    terminal.close();
  }
  const step = matchingTotpStep(secret, otp);
  if (step === null) throw new Error('Código inválido. Nenhuma alteração foi realizada.');
  const encrypted = encryptTotpSecret(secret, authSecret, operator.id);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.tenant_id', ${operator.tenantId}, true)`;
    await tx.operator.update({
      where: { id: operator.id },
      data: { mfaSecretCiphertext: encrypted, mfaEnrolledAt: new Date(), mfaLastStep: BigInt(step) },
    });
    await tx.operatorSession.updateMany({
      where: { operatorId: operator.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
  console.log('MFA confirmado. Aguarde o próximo código do autenticador para entrar no painel.');
} catch (error) {
  const message = error instanceof Error ? error.message : 'Falha ao configurar MFA.';
  console.error(message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
