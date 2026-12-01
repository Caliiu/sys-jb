import { Controller, Get, Header, Inject, Query, UseGuards } from '@nestjs/common';
import type { AdminMovementReport } from '@sysjb/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/tenant.guard.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import { type MovementReportQuery, movementReportQuerySchema } from './admin.schemas.js';
import { ConsoleGuard } from './console.guard.js';
import { MovementReportService } from './movement-report.service.js';
import { OperatorGuard, RequirePermission } from './operator.guard.js';

/** Movimento geral da banca do operador: só consulta, com `operation.read` (Gerente e Financeiro). */
@Controller('v1/admin/reports/movement')
@UseGuards(ConsoleGuard, OperatorGuard)
export class MovementReportController {
  constructor(@Inject(MovementReportService) private readonly reports: MovementReportService) {}

  @Get()
  @RequirePermission('operation.read')
  @Header('Cache-Control', 'no-store')
  get(
    @CurrentTenant() tenant: ResolvedTenant,
    @Query(new ZodValidationPipe(movementReportQuerySchema)) query: MovementReportQuery,
  ): Promise<AdminMovementReport> {
    return this.reports.report(tenant, query);
  }
}
