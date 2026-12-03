import { Inject, Injectable } from '@nestjs/common';
import {
  type AdminUserDetail,
  type AdminUserListItem,
  type AuditChange,
  hasPermission,
  type Page,
  passwordProblem,
  type UserStatus,
} from '@sysjb/contracts';
import { Prisma } from '@sysjb/database';
import { PasswordService } from '../auth/password.service.js';
import { AppError, Errors } from '../common/app-error.js';
import { DatabaseService, type TenantTx } from '../database/database.service.js';
import { quoteTableRefs } from '../quotes/quotes.service.js';
import { todaySpentCents } from '../units/unit-limits.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import { mapUniqueViolation } from '../users/user-conflicts.js';
import type { AdminUpdateUserInput } from '../users/user.schemas.js';
import { UsersRepository } from '../users/users.repository.js';
import { AdminUsersRepository } from './admin-users.repository.js';
import { toAdminDetail, toAdminListItem, UNIT_SELECT } from './admin-user.mapper.js';
import type { ListUsersQuery, UpdateUnitSettingsInput, WalletCreditInput, WalletDebitInput } from './admin.schemas.js';
import { recordAudit } from './audit.js';
import type { AuthenticatedOperator } from './operator.types.js';

/** Nome do campo da carteira creditado, para a auditoria. */
const CREDIT_FIELD: Record<WalletCreditInput['bucket'], string> = {
  balance: 'balanceJb',
  bonus: 'bonusJb',
  games: 'balanceGames',
};

/** Nome do campo da carteira debitado, para a auditoria. */
const DEBIT_FIELD: Record<WalletDebitInput['bucket'], string> = {
  balance: 'balanceJb',
  prizes: 'prizesJb',
  games: 'balanceGames',
  games_prizes: 'prizesGames',
};

/** O SQLSTATE vem nos metadados do erro do driver; a mensagem do banco não é usada. */
const hasSqlState = (error: unknown, sqlState: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError && JSON.stringify(error.meta ?? {}).includes(sqlState);

@Injectable()
export class AdminUsersService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AdminUsersRepository) private readonly repo: AdminUsersRepository,
    @Inject(UsersRepository) private readonly users: UsersRepository,
    @Inject(PasswordService) private readonly passwords: PasswordService,
  ) {}

  async list(tenant: ResolvedTenant, query: ListUsersQuery): Promise<Page<AdminUserListItem>> {
    const { rows, total, tables } = await this.db.withTenant(tenant.id, async (tx) => ({
      ...(await this.repo.list(tx, tenant.id, query)),
      tables: await quoteTableRefs(tx, tenant.id),
    }));
    return {
      items: rows.map((row) => toAdminListItem(row, tables)),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  regionOptions(tenant: ResolvedTenant): Promise<string[]> {
    return this.db.withTenant(tenant.id, async (tx) => {
      const rows = await tx.$queryRaw<{ region: string }[]>`
        SELECT "region" FROM "users"
        WHERE "tenant_id" = ${tenant.id}::uuid AND "region" IS NOT NULL
        UNION
        SELECT "name" AS "region" FROM "unit_regions"
        WHERE "tenant_id" = ${tenant.id}::uuid
        ORDER BY "region"
      `;
      return rows.map(({ region }) => region);
    });
  }

  createRegion(tenant: ResolvedTenant, name: string): Promise<{ name: string }> {
    return this.db.withTenant(tenant.id, async (tx) => {
      const [region] = await tx.$queryRaw<{ name: string }[]>`
        INSERT INTO "unit_regions" ("tenant_id", "name")
        SELECT ${tenant.id}::uuid, ${name}
        WHERE NOT EXISTS (
          SELECT 1 FROM "users"
          WHERE "tenant_id" = ${tenant.id}::uuid AND lower("region") = lower(${name})
        )
        ON CONFLICT DO NOTHING
        RETURNING "name"
      `;
      if (!region) throw new AppError(409, 'CONFLICT', 'Já existe uma região com esse nome.');
      return region;
    });
  }

  get(tenant: ResolvedTenant, id: string): Promise<AdminUserDetail> {
    return this.db.withTenant(tenant.id, async (tx) => ({
      ...(await this.detail(tx, tenant.id, id)),
      webAccessDomain: tenant.domain,
    }));
  }

  /** Corrige dados de cadastro. A alteração e o registro de auditoria acontecem na mesma transação. */
  async update(
    tenant: ResolvedTenant,
    operator: AuthenticatedOperator,
    id: string,
    patch: AdminUpdateUserInput,
  ): Promise<AdminUserDetail> {
    const { password, ...profile } = patch;
    if (
      (password !== undefined || profile.webAccessEnabled !== undefined) &&
      !hasPermission(operator.role, 'users.status')
    ) {
      throw Errors.permissionDenied();
    }
    const passwordHash = password === undefined ? undefined : await this.passwords.hash(password);
    try {
      return await this.db.withTenant(tenant.id, async (tx) => {
        const [current] = await tx.$queryRaw<Array<{ document: string; phone: string; birthDate: string }>>`
          SELECT "document", "phone", "birth_date"::text AS "birthDate"
          FROM "users" WHERE "tenant_id" = ${tenant.id}::uuid AND "id" = ${id}::uuid FOR UPDATE`;
        if (!current) throw Errors.userNotFound();
        if (password !== undefined) {
          const problem = passwordProblem(password, {
            document: profile.document ?? current.document,
            phone: profile.phone ?? current.phone,
            birthDate: current.birthDate,
          });
          if (problem) {
            throw new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [{ field: 'password', message: problem }]);
          }
        }
        if (!(await this.users.update(tx, tenant.id, id, { ...profile, passwordHash }))) throw Errors.userNotFound();
        if (passwordHash !== undefined || profile.webAccessEnabled === false) {
          await this.repo.revokeSessions(tx, tenant.id, id);
        }
        await recordAudit(tx, {
          tenantId: tenant.id,
          operatorId: operator.id,
          action: 'user.update',
          targetType: 'user',
          targetId: id,
          // Só os nomes dos campos: valores pessoais não vão para a trilha.
          details: { fields: Object.keys(patch).filter((key) => patch[key as keyof typeof patch] !== undefined) },
        });
        return this.detail(tx, tenant.id, id);
      });
    } catch (error) {
      mapUniqueViolation(error);
    }
  }

  /**
   * Credita a carteira (saldo, bônus ou disponível em games) pela função do banco, que confere perfil,
   * limite e a chave anti-repetição, e grava a movimentação com o operador e o motivo. A auditoria vai na
   * mesma transação e só quando o crédito aconteceu agora (repetição da mesma chave não duplica nada).
   */
  async creditWallet(
    tenant: ResolvedTenant,
    operator: AuthenticatedOperator,
    id: string,
    input: WalletCreditInput,
  ): Promise<AdminUserDetail> {
    try {
      return await this.db.withTenant(tenant.id, async (tx) => {
        const user = await tx.user.findFirst({ where: { id, tenantId: tenant.id }, select: { id: true } });
        if (!user) throw Errors.userNotFound();
        const [result] = await tx.$queryRaw<Array<{ created: boolean }>>`
          SELECT wallet_operator_credit(${id}::uuid, ${operator.id}::uuid, ${input.bucket}, ${input.amountCents}::bigint,
                                        ${input.note}, ${input.idempotencyKey}::uuid) AS created`;
        if (result?.created) {
          await recordAudit(tx, {
            tenantId: tenant.id,
            operatorId: operator.id,
            action: 'wallet.credit',
            targetType: 'user',
            targetId: id,
            details: { fields: [CREDIT_FIELD[input.bucket]], amount: input.amountCents },
          });
        }
        return this.detail(tx, tenant.id, id);
      });
    } catch (error) {
      // Mesma chave em cliques simultâneos: o outro já creditou; devolve o estado atual.
      if (hasSqlState(error, '23505')) return this.get(tenant, id);
      if (hasSqlState(error, 'SJ003')) {
        throw new AppError(409, 'CONFLICT', 'Chave de crédito já usada em outro lançamento.');
      }
      if (hasSqlState(error, '42501')) throw Errors.permissionDenied();
      throw error;
    }
  }

  /**
   * Debita a carteira (saldo, prêmios ou disponível em games) pela função do banco, que trava a carteira, confere perfil,
   * limite, a chave anti-repetição e o saldo da bolsa (nunca fica negativa), e grava a movimentação com o operador e o
   * motivo. A auditoria vai na mesma transação e só quando o débito aconteceu agora.
   */
  async debitWallet(
    tenant: ResolvedTenant,
    operator: AuthenticatedOperator,
    id: string,
    input: WalletDebitInput,
  ): Promise<AdminUserDetail> {
    try {
      return await this.db.withTenant(tenant.id, async (tx) => {
        const user = await tx.user.findFirst({ where: { id, tenantId: tenant.id }, select: { id: true } });
        if (!user) throw Errors.userNotFound();
        const [result] = await tx.$queryRaw<Array<{ created: boolean }>>`
          SELECT wallet_operator_debit(${id}::uuid, ${operator.id}::uuid, ${input.bucket}, ${input.amountCents}::bigint,
                                       ${input.note}, ${input.idempotencyKey}::uuid) AS created`;
        if (result?.created) {
          await recordAudit(tx, {
            tenantId: tenant.id,
            operatorId: operator.id,
            action: 'wallet.debit',
            targetType: 'user',
            targetId: id,
            details: { fields: [DEBIT_FIELD[input.bucket]], amount: input.amountCents },
          });
        }
        return this.detail(tx, tenant.id, id);
      });
    } catch (error) {
      // Mesma chave em cliques simultâneos: o outro já debitou; devolve o estado atual.
      if (hasSqlState(error, '23505')) return this.get(tenant, id);
      if (hasSqlState(error, 'SJ001')) {
        throw new AppError(409, 'INSUFFICIENT_FUNDS', 'Saldo insuficiente na bolsa escolhida.');
      }
      if (hasSqlState(error, 'SJ003')) {
        throw new AppError(409, 'CONFLICT', 'Chave de débito já usada em outro lançamento.');
      }
      if (hasSqlState(error, '42501')) throw Errors.permissionDenied();
      throw error;
    }
  }

  /**
   * Bloqueia ou reativa. Bloquear encerra as sessões abertas do usuário. Repetir o mesmo status
   * é aceito sem efeito (e sem novo registro de auditoria).
   */
  setStatus(
    tenant: ResolvedTenant,
    operator: AuthenticatedOperator,
    id: string,
    status: UserStatus,
  ): Promise<AdminUserDetail> {
    return this.db.withTenant(tenant.id, async (tx) => {
      const previous = await this.repo.setStatus(tx, tenant.id, id, status);
      if (previous === null) throw Errors.userNotFound();
      if (previous !== status) {
        if (status === 'BLOCKED') await this.repo.revokeSessions(tx, tenant.id, id);
        await recordAudit(tx, {
          tenantId: tenant.id,
          operatorId: operator.id,
          action: status === 'BLOCKED' ? 'user.block' : 'user.unblock',
          targetType: 'user',
          targetId: id,
        });
      }
      return this.detail(tx, tenant.id, id);
    });
  }

  /**
   * Configurações da unidade (região, comissão, tabela de cotação, milhar brinde, reter prêmios e limite diário). Só os
   * campos enviados; a linha do usuário fica travada até o fim (duas alterações simultâneas não se perdem e a auditoria
   * registra o antes/depois de cada campo que mudou de fato). Nada mudou: sem gravação e sem auditoria.
   */
  updateSettings(
    tenant: ResolvedTenant,
    operator: AuthenticatedOperator,
    id: string,
    input: UpdateUnitSettingsInput,
  ): Promise<AdminUserDetail> {
    return this.db.withTenant(tenant.id, async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "users" WHERE "tenant_id" = ${tenant.id}::uuid AND "id" = ${id}::uuid FOR UPDATE`;
      if (!locked) throw Errors.userNotFound();
      const current = await tx.user.findFirst({
        where: { tenantId: tenant.id, id },
        select: {
          ...UNIT_SELECT,
          disabledDrawIds: true,
          fazendinhaEnabled: true,
          casinoEnabled: true,
          collectorId: true,
          collectorCommissionBps: true,
          collectorCommissionBase: true,
          fazendinhaCollectorCommissionBps: true,
          unitModalityCommissionBps: true,
        },
      });
      if (!current) throw Errors.userNotFound();

      if (
        input.collectorId &&
        input.collectorId !== current.collectorId &&
        !(await tx.user.count({
          where: {
            tenantId: tenant.id,
            id: { equals: input.collectorId, not: id },
            status: 'ACTIVE',
            promoterCommissionBps: { not: null },
          },
        }))
      ) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [
          { field: 'collectorId', message: 'Selecione um cobrador ativo desta banca, diferente da própria unidade.' },
        ]);
      }

      const tables = await quoteTableRefs(tx, tenant.id);
      if (input.quoteTableId && !tables.has(input.quoteTableId)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [
          { field: 'quoteTableId', message: 'Tabela de cotação não encontrada.' },
        ]);
      }
      const disabledDrawIds = input.disabledDrawIds
        ? [...new Set(input.disabledDrawIds.map((drawId) => drawId.toLowerCase()))].sort()
        : current.disabledDrawIds;
      const newlyDisabled = disabledDrawIds.filter((drawId) => !current.disabledDrawIds.includes(drawId));
      if (
        newlyDisabled.length > 0 &&
        (await tx.draw.count({ where: { tenantId: tenant.id, id: { in: newlyDisabled } } })) !== newlyDisabled.length
      ) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [
          { field: 'disabledDrawIds', message: 'Uma ou mais extrações não existem nesta banca.' },
        ]);
      }
      const next = {
        region: input.region === undefined ? current.region : input.region,
        unitCommissionBps: input.unitCommissionBps ?? current.unitCommissionBps,
        fazendinhaEnabled: input.fazendinhaEnabled ?? current.fazendinhaEnabled,
        casinoEnabled: input.casinoEnabled ?? current.casinoEnabled,
        quoteTableId: input.quoteTableId === undefined ? current.quoteTableId : input.quoteTableId,
        giftMilharEnabled: input.giftMilharEnabled ?? current.giftMilharEnabled,
        retainPrizes: input.retainPrizes ?? current.retainPrizes,
        dailyLimitEnabled: input.dailyLimitEnabled ?? current.dailyLimitEnabled,
        dailyLimitCents: input.dailyLimitCents === undefined ? current.dailyLimitCents : input.dailyLimitCents,
        collectorId: input.collectorId === undefined ? current.collectorId : input.collectorId,
        collectorCommissionBps:
          input.collectorCommissionBps === undefined ? current.collectorCommissionBps : input.collectorCommissionBps,
        collectorCommissionBase: input.collectorCommissionBase ?? current.collectorCommissionBase,
        fazendinhaCollectorCommissionBps:
          input.fazendinhaCollectorCommissionBps === undefined
            ? current.fazendinhaCollectorCommissionBps
            : input.fazendinhaCollectorCommissionBps,
      };
      if (next.dailyLimitEnabled && next.dailyLimitCents === null) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [
          { field: 'dailyLimitCents', message: 'Informe o limite diário para ligá-lo.' },
        ]);
      }
      if (
        next.collectorId === null &&
        ((next.collectorCommissionBps ?? 0) > 0 ||
          next.fazendinhaCollectorCommissionBps !== null ||
          next.collectorCommissionBase !== 'gross')
      ) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [
          { field: 'collectorId', message: 'Selecione um cobrador para configurar a sua comissão.' },
        ]);
      }

      // Tabela na auditoria pelo nome (null = padrão da banca).
      const tableName = (tableId: string | null) => (tableId ? (tables.get(tableId)?.name ?? null) : null);
      const collectors =
        current.collectorId !== next.collectorId
          ? await tx.user.findMany({
              where: {
                tenantId: tenant.id,
                id: { in: [current.collectorId, next.collectorId].filter((value): value is string => value !== null) },
              },
              select: { id: true, displayId: true, name: true },
            })
          : [];
      const collectorName = (id: string | null, rate: number | null) => {
        const collector = collectors.find((item) => item.id === id);
        return collector
          ? `${collector.displayId} | ${collector.name}`
          : rate === 0
            ? 'Sem cobrador'
            : 'Padrão por indicação';
      };
      const changes: AuditChange[] = (Object.keys(next) as Array<keyof typeof next>)
        .filter((field) => next[field] !== current[field])
        .map((field) => {
          if (field === 'quoteTableId')
            return { field, from: tableName(current.quoteTableId), to: tableName(next.quoteTableId) };
          if (field === 'collectorId')
            return {
              field,
              from: collectorName(current.collectorId, current.collectorCommissionBps),
              to: collectorName(next.collectorId, next.collectorCommissionBps),
            };
          return { field, from: current[field], to: next[field] };
        });
      if (disabledDrawIds.join(',') !== current.disabledDrawIds.join(',')) {
        changes.push({
          field: 'disabledDrawIds',
          from: current.disabledDrawIds.join(','),
          to: disabledDrawIds.join(','),
        });
      }
      const modalityRates = input.unitModalityCommissionBps;
      if (modalityRates !== undefined) {
        const previous = current.unitModalityCommissionBps as Record<string, number>;
        for (const modality of new Set([...Object.keys(previous), ...Object.keys(modalityRates)])) {
          if (previous[modality] !== modalityRates[modality]) {
            changes.push({
              field: `unitModalityCommissionBps.${modality}`,
              from: previous[modality] ?? null,
              to: modalityRates[modality] ?? null,
            });
          }
        }
      }
      if (changes.length > 0) {
        await tx.user.update({
          where: { id },
          data: { ...next, disabledDrawIds, unitModalityCommissionBps: modalityRates },
        });
        await recordAudit(tx, {
          tenantId: tenant.id,
          operatorId: operator.id,
          action: 'user.unit',
          targetType: 'user',
          targetId: id,
          details: { fields: changes.map((change) => change.field), changes },
        });
      }
      return this.detail(tx, tenant.id, id);
    });
  }

  private async detail(tx: TenantTx, tenantId: string, id: string): Promise<AdminUserDetail> {
    const found = await this.repo.findDetail(tx, tenantId, id);
    if (!found) throw Errors.userNotFound();
    if (!found.wallet) throw Errors.internal(); // invariante: todo usuário tem carteira
    const [tables, spent] = await Promise.all([quoteTableRefs(tx, tenantId), todaySpentCents(tx, id)]);
    return toAdminDetail(found, found.wallet, found.sessions[0]?.createdAt ?? null, {
      tables,
      todaySpentCents: spent,
    });
  }
}
