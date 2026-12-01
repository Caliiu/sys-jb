import { Body, Controller, Get, Header, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import type { AdminUserDetail, AdminUserListItem, Page } from '@sysjb/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/tenant.guard.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import { type AdminUpdateUserInput, adminUpdateUserSchema, userIdSchema } from '../users/user.schemas.js';
import { AdminUsersService } from './admin-users.service.js';
import {
  type CreateRegionInput,
  createRegionSchema,
  type ListUsersQuery,
  listUsersQuerySchema,
  type SetUserStatusInput,
  setUserStatusSchema,
  type UpdateUnitSettingsInput,
  updateUnitSettingsSchema,
  type WalletCreditInput,
  walletCreditSchema,
  type WalletDebitInput,
  walletDebitSchema,
} from './admin.schemas.js';
import { ConsoleGuard } from './console.guard.js';
import { CurrentOperator, OperatorGuard, RequirePermission } from './operator.guard.js';
import type { AuthenticatedOperator } from './operator.types.js';

/** Usuários vistos pelo operador. Cada rota exige a permissão correspondente ao perfil. */
@Controller('v1/admin/users')
@UseGuards(ConsoleGuard, OperatorGuard)
export class AdminUsersController {
  constructor(@Inject(AdminUsersService) private readonly users: AdminUsersService) {}

  @Get()
  @RequirePermission('users.read')
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentTenant() tenant: ResolvedTenant,
    @Query(new ZodValidationPipe(listUsersQuerySchema)) query: ListUsersQuery,
  ): Promise<Page<AdminUserListItem>> {
    return this.users.list(tenant, query);
  }

  @Get('region-options')
  @RequirePermission('users.read')
  @Header('Cache-Control', 'no-store')
  regionOptions(@CurrentTenant() tenant: ResolvedTenant): Promise<string[]> {
    return this.users.regionOptions(tenant);
  }

  @Post('region-options')
  @RequirePermission('units.manage')
  @Header('Cache-Control', 'no-store')
  createRegion(
    @CurrentTenant() tenant: ResolvedTenant,
    @Body(new ZodValidationPipe(createRegionSchema)) body: CreateRegionInput,
  ): Promise<{ name: string }> {
    return this.users.createRegion(tenant, body.name);
  }

  @Get(':id')
  @RequirePermission('users.read')
  @Header('Cache-Control', 'no-store')
  get(
    @CurrentTenant() tenant: ResolvedTenant,
    @Param('id', new ZodValidationPipe(userIdSchema)) id: string,
  ): Promise<AdminUserDetail> {
    return this.users.get(tenant, id);
  }

  @Patch(':id')
  @RequirePermission('users.update')
  @Header('Cache-Control', 'no-store')
  update(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentOperator() operator: AuthenticatedOperator,
    @Param('id', new ZodValidationPipe(userIdSchema)) id: string,
    @Body(new ZodValidationPipe(adminUpdateUserSchema)) body: AdminUpdateUserInput,
  ): Promise<AdminUserDetail> {
    return this.users.update(tenant, operator, id, body);
  }

  @Patch(':id/status')
  @RequirePermission('users.status')
  @Header('Cache-Control', 'no-store')
  setStatus(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentOperator() operator: AuthenticatedOperator,
    @Param('id', new ZodValidationPipe(userIdSchema)) id: string,
    @Body(new ZodValidationPipe(setUserStatusSchema)) body: SetUserStatusInput,
  ): Promise<AdminUserDetail> {
    return this.users.setStatus(tenant, operator, id, body.status);
  }

  /** Configurações da unidade (só o Gerente): região, comissão, tabela de cotação, milhar brinde, reter prêmios, limite. */
  @Patch(':id/settings')
  @RequirePermission('units.manage')
  @Header('Cache-Control', 'no-store')
  updateSettings(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentOperator() operator: AuthenticatedOperator,
    @Param('id', new ZodValidationPipe(userIdSchema)) id: string,
    @Body(new ZodValidationPipe(updateUnitSettingsSchema)) body: UpdateUnitSettingsInput,
  ): Promise<AdminUserDetail> {
    return this.users.updateSettings(tenant, operator, id, body);
  }

  /** Adiciona saldo, bônus ou disponível em games. Repetir a mesma chave não credita de novo (200 igual). */
  @Post(':id/wallet/credits')
  @RequirePermission('wallet.adjust')
  @Header('Cache-Control', 'no-store')
  creditWallet(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentOperator() operator: AuthenticatedOperator,
    @Param('id', new ZodValidationPipe(userIdSchema)) id: string,
    @Body(new ZodValidationPipe(walletCreditSchema)) body: WalletCreditInput,
  ): Promise<AdminUserDetail> {
    return this.users.creditWallet(tenant, operator, id, body);
  }

  /**
   * Retira saldo, prêmios ou disponível em games (nunca deixa a bolsa negativa: 409 INSUFFICIENT_FUNDS). Repetir a
   * mesma chave não debita de novo (200 igual).
   */
  @Post(':id/wallet/debits')
  @RequirePermission('wallet.adjust')
  @Header('Cache-Control', 'no-store')
  debitWallet(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentOperator() operator: AuthenticatedOperator,
    @Param('id', new ZodValidationPipe(userIdSchema)) id: string,
    @Body(new ZodValidationPipe(walletDebitSchema)) body: WalletDebitInput,
  ): Promise<AdminUserDetail> {
    return this.users.debitWallet(tenant, operator, id, body);
  }
}
