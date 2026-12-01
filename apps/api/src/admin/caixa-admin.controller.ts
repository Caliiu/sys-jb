import { Body, Controller, Get, Header, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import type { AdminCaixaOverview, CancelCaixaContestResponse } from '@sysjb/contracts';
import { CaixaSyncService } from '../caixa-results/caixa-sync.service.js';
import { CaixaService } from '../caixa-results/caixa.service.js';
import { AppError } from '../common/app-error.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/tenant.guard.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import {
  type CancelCaixaContestInput,
  type SaveCaixaResultInput,
  cancelCaixaContestSchema,
  saveCaixaResultSchema,
} from './admin.schemas.js';
import { ConsoleGuard } from './console.guard.js';
import { CurrentOperator, OperatorGuard, RequirePermission } from './operator.guard.js';
import type { AuthenticatedOperator } from './operator.types.js';

/**
 * Concursos da Caixa no painel (Quininha, Seninha e Super15): consultar exige `draws.read`; lançar resultado à mão,
 * cancelar concurso e pedir a busca na Caixa exigem `draws.manage` (lançamento e cancelamento auditados; o banco
 * confere o perfil de Gerente de novo).
 */
@Controller('v1/admin/caixa')
@UseGuards(ConsoleGuard, OperatorGuard)
export class CaixaAdminController {
  constructor(
    @Inject(CaixaService) private readonly caixa: CaixaService,
    @Inject(CaixaSyncService) private readonly sync: CaixaSyncService,
  ) {}

  @Get()
  @RequirePermission('draws.read')
  @Header('Cache-Control', 'no-store')
  overview(@CurrentTenant() tenant: ResolvedTenant): Promise<AdminCaixaOverview> {
    return this.caixa.overview(tenant);
  }

  /** Resultado lançado à mão (as APIs falharam): só vale para esta banca e até o oficial chegar. */
  @Post('results')
  @HttpCode(200)
  @RequirePermission('draws.manage')
  @Header('Cache-Control', 'no-store')
  saveResult(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentOperator() operator: AuthenticatedOperator,
    @Body(new ZodValidationPipe(saveCaixaResultSchema)) body: SaveCaixaResultInput,
  ): Promise<AdminCaixaOverview> {
    return this.caixa.saveManualResult(tenant, operator, body);
  }

  /** Concurso cancelado de vez: devolve as apostas dos pules dele na banca. */
  @Post('cancel')
  @HttpCode(200)
  @RequirePermission('draws.manage')
  @Header('Cache-Control', 'no-store')
  cancel(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentOperator() operator: AuthenticatedOperator,
    @Body(new ZodValidationPipe(cancelCaixaContestSchema)) body: CancelCaixaContestInput,
  ): Promise<CancelCaixaContestResponse> {
    return this.caixa.cancelContest(tenant, operator, body);
  }

  /**
   * Busca agora na Caixa (recuperação manual, sem esperar a rodada automática). Global: os resultados valem para todas
   * as bancas, então não há nada a auditar por banca.
   */
  @Post('sync')
  @HttpCode(200)
  @RequirePermission('draws.manage')
  @Header('Cache-Control', 'no-store')
  async syncNow(@CurrentTenant() tenant: ResolvedTenant): Promise<AdminCaixaOverview> {
    if (!this.sync.enabled) {
      throw new AppError(409, 'SERVICE_UNAVAILABLE', 'A busca automática na Caixa está desligada neste servidor.');
    }
    await this.sync.sync(new Date(), { force: true });
    return this.caixa.overview(tenant);
  }
}
