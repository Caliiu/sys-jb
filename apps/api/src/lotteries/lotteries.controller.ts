import { Body, Controller, Get, Header, Inject, Post, UseGuards } from '@nestjs/common';
import type { CaixaContestsResponse, PlaceLotteryTicketsResponse } from '@sysjb/contracts';
import { CurrentSession, SessionGuard } from '../auth/session.guard.js';
import { CaixaService } from '../caixa-results/caixa.service.js';
import type { UserSession } from '../auth/session.types.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant, TenantGuard } from '../tenancy/tenant.guard.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import { CaixaSalesService } from './caixa-sales.service.js';
import {
  type PlaceCaixaTicketInput,
  type PlaceLotteryTicketsInput,
  type RepeatLotteryTicketInput,
  placeCaixaTicketSchema,
  placeLotteryTicketsSchema,
  repeatLotteryTicketSchema,
} from './lotteries.schemas.js';
import { LotteriesService } from './lotteries.service.js';

/** Loterias do cliente logado: credencial da banca E sessão; a compra é sempre em nome do usuário da sessão. */
@Controller('v1/lotteries')
@UseGuards(TenantGuard, SessionGuard)
export class LotteriesController {
  constructor(
    @Inject(LotteriesService) private readonly lotteries: LotteriesService,
    @Inject(CaixaSalesService) private readonly caixaSales: CaixaSalesService,
    @Inject(CaixaService) private readonly caixa: CaixaService,
  ) {}

  @Post('tickets')
  @Header('Cache-Control', 'no-store')
  place(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentSession() session: UserSession,
    @Body(new ZodValidationPipe(placeLotteryTicketsSchema)) body: PlaceLotteryTicketsInput,
  ): Promise<PlaceLotteryTicketsResponse> {
    return this.lotteries.place(tenant, session, body);
  }

  /** Repetir pule: as apostas de uma pule do próprio jogador, na data e nas loterias escolhidas. */
  @Post('tickets/repeat')
  @Header('Cache-Control', 'no-store')
  repeat(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentSession() session: UserSession,
    @Body(new ZodValidationPipe(repeatLotteryTicketSchema)) body: RepeatLotteryTicketInput,
  ): Promise<PlaceLotteryTicketsResponse> {
    return this.lotteries.repeat(tenant, session, body);
  }

  /** Quininha, Seninha e Super15: o concurso à venda de cada jogo (número, data, horário limite) e o último resultado. */
  @Get('caixa/contests')
  @Header('Cache-Control', 'no-store')
  caixaContests(@CurrentTenant() tenant: ResolvedTenant): Promise<CaixaContestsResponse> {
    return this.caixa.contests(tenant);
  }

  /** Compra num concurso da Caixa: um pule com os volantes. */
  @Post('caixa/tickets')
  @Header('Cache-Control', 'no-store')
  placeCaixa(
    @CurrentTenant() tenant: ResolvedTenant,
    @CurrentSession() session: UserSession,
    @Body(new ZodValidationPipe(placeCaixaTicketSchema)) body: PlaceCaixaTicketInput,
  ): Promise<PlaceLotteryTicketsResponse> {
    return this.caixaSales.place(tenant, session, body);
  }
}
