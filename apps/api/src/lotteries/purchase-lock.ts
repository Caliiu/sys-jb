import type { TenantTx } from '../database/database.service.js';

/** Uma chave identifica a compra inteira, inclusive quando duas rotas disputam a mesma tentativa. */
export async function lockPurchase(tx: TenantTx, tenantId: string, userId: string, key: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(7204, hashtext(${`${tenantId}:${userId}:${key.toLowerCase()}`}))::text`;
}
