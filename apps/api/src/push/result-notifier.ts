import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import {
  CAIXA_GAME_INFO,
  CAIXA_RESULTS_VIEW_PATH,
  type CaixaGame,
  type ResultSource,
  drawDateOf,
  resultsViewPath,
} from '@sysjb/contracts';
import { DatabaseService } from '../database/database.service.js';
import { PushService } from './push.service.js';

export interface ArrivedResult extends ResultSource {
  /** YYYY-MM-DD (Brasília). */
  date: string;
}

/** "2026-10-01" -> "01/10". */
const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/**
 * "Resultado saiu": quando chega o resultado de uma extração, avisa quem apostou (Loterias ou Fazendinha) nos sorteios
 * ligados a ela, em cada banca. Uma notificação por jogador e sorteio, que abre o resultado. Roda depois de gravar o
 * resultado, em segundo plano: quem chamou não espera e falha aqui não volta para ele. Resultado de antes de ontem
 * (recuperação atrasada) não avisa.
 */
@Injectable()
export class ResultNotifier implements OnApplicationShutdown {
  private readonly logger = new Logger('Push');
  private readonly pending = new Set<Promise<void>>();

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(PushService) private readonly push: PushService,
  ) {}

  /** Agenda os avisos do resultado e volta na hora. */
  resultArrived(result: ArrivedResult): void {
    if (!this.push.enabled) return;
    const task = this.notify(result)
      .catch((error: unknown) => {
        this.logger.error(`avisos do resultado ${result.lottery} ${result.date} falharam: ${(error as Error).message}`);
      })
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
  }

  /**
   * Resultado novo de um concurso da Caixa: avisa quem tem pule (não cancelado) da Quininha, Seninha ou Super15 nesse
   * concurso, em cada banca. Concurso de antes de ontem (recuperação atrasada) não avisa.
   */
  caixaResultArrived(result: { game: CaixaGame; contest: number; date: string }): void {
    if (!this.push.enabled) return;
    const task = this.notifyCaixa(result)
      .catch((error: unknown) => {
        this.logger.error(`avisos do resultado ${result.game} ${result.contest} falharam: ${(error as Error).message}`);
      })
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
  }

  /** Espera os avisos em andamento (desligamento da API e testes). */
  async idle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.idle();
  }

  private async notifyCaixa(result: { game: CaixaGame; contest: number; date: string }): Promise<void> {
    const now = new Date().toISOString();
    if (result.date > drawDateOf(now, 0) || result.date < drawDateOf(now, -1)) return;
    const info = CAIXA_GAME_INFO[result.game];
    const tenants = await this.db.client.tenant.findMany({ where: { active: true }, select: { id: true } });
    let delivered = 0;
    for (const { id: tenantId } of tenants) {
      const tickets = await this.db.withTenant(tenantId, (tx) =>
        tx.lotteryTicket.findMany({
          where: { tenantId, game: result.game, contest: result.contest, canceledAt: null },
          select: { userId: true },
          distinct: ['userId'],
        }),
      );
      if (tickets.length === 0) continue;
      delivered += await this.push.sendToUsers(
        tenantId,
        tickets.map((t) => t.userId),
        {
          title: 'Resultado saiu',
          body: `${info.label}: concurso ${result.contest} da ${info.contestName}. Toque para conferir.`,
          url: CAIXA_RESULTS_VIEW_PATH,
          tag: `result:${result.game}:${result.contest}`,
        },
      );
    }
    if (delivered > 0) this.logger.log(`resultado ${result.game} ${result.contest}: ${delivered} aviso(s) enviado(s)`);
  }

  private async notify(result: ArrivedResult): Promise<void> {
    const now = new Date().toISOString();
    if (result.date > drawDateOf(now, 0) || result.date < drawDateOf(now, -1)) return;
    const drawDate = new Date(`${result.date}T00:00:00Z`);

    const tenants = await this.db.client.tenant.findMany({ where: { active: true }, select: { id: true } });
    let delivered = 0;
    for (const { id: tenantId } of tenants) {
      const audiences = await this.db.withTenant(tenantId, async (tx) => {
        const draws = await tx.draw.findMany({
          where: { tenantId, resultLottery: result.lottery, resultExtraction: result.extraction },
          select: { id: true, name: true, drawMinutes: true },
        });
        return Promise.all(
          draws.map(async (draw) => {
            const where = { tenantId, lottery: draw.name, drawHour: Math.floor(draw.drawMinutes / 60), drawDate };
            const [tickets, bets] = await Promise.all([
              // Pule cancelada não concorre: quem só tinha pules canceladas não recebe o aviso.
              tx.lotteryTicket.findMany({
                where: { ...where, canceledAt: null, contest: null },
                select: { userId: true },
                distinct: ['userId'],
              }),
              tx.fazendinhaBet.findMany({ where, select: { userId: true }, distinct: ['userId'] }),
            ]);
            return { draw, userIds: [...new Set([...tickets, ...bets].map((row) => row.userId))] };
          }),
        );
      });

      for (const { draw, userIds } of audiences) {
        delivered += await this.push.sendToUsers(tenantId, userIds, {
          title: 'Resultado saiu',
          body: `${draw.name} de ${dayMonth(result.date)}. Toque para conferir.`,
          url: resultsViewPath(result.date, [draw.id]),
          tag: `result:${draw.id}:${result.date}`,
        });
      }
    }
    if (delivered > 0) {
      this.logger.log(`resultado ${result.lottery} ${result.date}: ${delivered} aviso(s) enviado(s)`);
    }
  }
}
