import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { CAIXA_GAMES, type CaixaGame, caixaDrawAt } from '@sysjb/contracts';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { DatabaseService } from '../database/database.service.js';
import { ResultNotifier } from '../push/result-notifier.js';
import { type CaixaClientOptions, CaixaClientError, fetchCaixaResult } from './caixa-client.js';
import type { NormalizedCaixaResult } from './caixa-normalizer.js';
import { storeCaixaResult, storeCaixaSchedule } from './caixa.store.js';

/** A rodada roda a cada minuto; cada jogo só consulta quando precisa (ver `due`). */
const TICK_MS = 60_000;
/** Busca pedida pelo painel: no máximo uma por jogo neste intervalo (protege as APIs de cliques repetidos). */
const FORCE_MIN_INTERVAL_MS = 60_000;
/** Concursos que ficaram para trás (API fora do ar em vários sorteios) buscados de uma vez, no máximo. */
const MAX_GAP = 10;

export interface CaixaSyncSummary {
  /** Jogos consultados nesta rodada. */
  checked: number;
  /** Resultados novos e corrigidos gravados. */
  created: number;
  updated: number;
  /** Falhas das duas APIs (tentadas de novo na próxima vez). */
  failed: number;
}

const dateOnly = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Sincronização com a Caixa: para cada jogo, consulta o último concurso (API da Caixa; reserva se ela falhar) e grava
 * o resultado e o próximo concurso (o que a venda usa). Consulta só quando precisa: sem próximo concurso conhecido; a
 * cada CAIXA_POLL_MINUTES depois do horário do sorteio do próximo, até sair o resultado; e a cada CAIXA_SYNC_MINUTES
 * para pegar mudança de data (concurso adiado). Concursos pulados (a API estava fora do ar em vários sorteios) são
 * buscados um a um. Resultado novo avisa quem apostou (ResultNotifier).
 */
@Injectable()
export class CaixaSyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Caixa');
  private timer: ReturnType<typeof setInterval> | null = null;
  private current: Promise<CaixaSyncSummary> | null = null;
  /** Última consulta de cada jogo (ms), para não repetir antes do intervalo. */
  private readonly lastAttempt = new Map<CaixaGame, number>();
  /** Opções do cliente HTTP (os testes trocam o fetch). */
  clientOptions: CaixaClientOptions = {};

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ResultNotifier) private readonly notifier: ResultNotifier,
  ) {}

  get enabled(): boolean {
    return this.config.caixa.sync !== null;
  }

  onApplicationBootstrap(): void {
    const sync = this.config.caixa.sync;
    if (!sync) return;
    this.logger.log(
      `resultados da Caixa: consulta a cada ${sync.pollMinutes} min após o sorteio; próximo concurso a cada ` +
        `${sync.syncMinutes} min`,
    );
    const tick = () => {
      this.sync(new Date()).catch((error: unknown) =>
        this.logger.error(`sincronização com a Caixa falhou (${(error as Error).name})`),
      );
    };
    this.timer = setInterval(tick, TICK_MS);
    this.timer.unref?.();
    tick();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Uma rodada (os jogos que precisam; `force` = todos, salvo os consultados há menos de um minuto). Uma por vez nesta
   * instância.
   */
  sync(now: Date = new Date(), options: { force?: boolean } = {}): Promise<CaixaSyncSummary> {
    this.current ??= this.run(now, options.force ?? false).finally(() => {
      this.current = null;
    });
    return this.current;
  }

  private async run(now: Date, force: boolean): Promise<CaixaSyncSummary> {
    const summary: CaixaSyncSummary = { checked: 0, created: 0, updated: 0, failed: 0 };
    if (!this.config.caixa.sync) return summary;
    for (const game of CAIXA_GAMES) {
      const last = this.lastAttempt.get(game);
      if (force ? last !== undefined && now.getTime() - last < FORCE_MIN_INTERVAL_MS : !(await this.due(game, now))) {
        continue;
      }
      this.lastAttempt.set(game, now.getTime());
      summary.checked += 1;
      try {
        await this.syncGame(game, summary);
      } catch (error) {
        summary.failed += 1;
        const reason = error instanceof CaixaClientError ? error.message : (error as Error).name;
        this.logger.warn(`resultado da Caixa (${game}) indisponível: ${reason}`);
      }
    }
    return summary;
  }

  /** O jogo precisa de consulta agora? */
  private async due(game: CaixaGame, now: Date): Promise<boolean> {
    const sync = this.config.caixa.sync!;
    const last = this.lastAttempt.get(game);
    if (last !== undefined && now.getTime() - last < sync.pollMinutes * 60_000) return false;
    const schedule = await this.db.client.caixaSchedule.findUnique({ where: { game } });
    if (!schedule) return true;
    if (now.getTime() - schedule.syncedAt.getTime() >= sync.syncMinutes * 60_000) return true;
    const drawAt = Date.parse(caixaDrawAt(dateOnly(schedule.nextDate), this.config.caixa.clock));
    if (now.getTime() < drawAt) return false;
    // Depois do horário do sorteio: até o resultado oficial do próximo concurso chegar.
    const official = await this.db.client.caixaResult.count({
      where: { game, contest: schedule.nextContest, tenantId: null },
    });
    return official === 0;
  }

  private async syncGame(game: CaixaGame, summary: CaixaSyncSummary): Promise<void> {
    const sync = this.config.caixa.sync!;
    const before = await this.db.client.caixaSchedule.findUnique({ where: { game } });
    const latest = await fetchCaixaResult(sync, game, null, this.clientOptions);
    if (latest.status !== 'ok') return;
    await this.save(game, latest.result, latest.source, summary);
    await this.recoverPending(game, latest.result.contest, summary);

    // Concursos entre o próximo que conhecíamos e o último (a API estava fora do ar): busca um a um.
    if (before && latest.result.contest > before.nextContest) {
      const from = Math.max(before.nextContest, latest.result.contest - MAX_GAP);
      for (let contest = from; contest < latest.result.contest; contest += 1) {
        const exists = await this.db.client.caixaResult.count({ where: { game, contest, tenantId: null } });
        if (exists > 0) continue;
        const missed = await fetchCaixaResult(sync, game, contest, this.clientOptions);
        if (missed.status === 'ok') await this.save(game, missed.result, missed.source, summary);
      }
    }
  }

  /** Reconsulta concursos com apostas mesmo depois de a agenda ter avançado após uma indisponibilidade. */
  private async recoverPending(game: CaixaGame, latestContest: number, summary: CaixaSyncSummary): Promise<void> {
    const tenants = await this.db.client.tenant.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
    const contests = new Set<number>();
    for (const tenant of tenants) {
      const rows = await this.db.withTenant(
        tenant.id,
        (tx) => tx.$queryRaw<Array<{ contest: number }>>`
        SELECT DISTINCT t.contest FROM lottery_tickets t
        WHERE t.tenant_id = ${tenant.id}::uuid AND t.game = ${game}
          AND t.contest < ${latestContest} AND t.canceled_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM caixa_results r
            WHERE r.game = t.game AND r.contest = t.contest AND r.tenant_id IS NULL)
        ORDER BY t.contest LIMIT ${MAX_GAP}
      `,
      );
      for (const row of rows) contests.add(row.contest);
    }
    for (const contest of [...contests].sort((a, b) => a - b).slice(0, MAX_GAP)) {
      try {
        const result = await fetchCaixaResult(this.config.caixa.sync!, game, contest, this.clientOptions);
        if (result.status === 'ok') await this.save(game, result.result, result.source, summary, false);
      } catch {
        summary.failed += 1;
        this.logger.warn(`resultado pendente ${game} ${contest} indisponível; será consultado novamente`);
      }
    }
  }

  private async save(
    game: CaixaGame,
    result: NormalizedCaixaResult,
    source: 'CAIXA' | 'RESERVA',
    summary: CaixaSyncSummary,
    updateSchedule = true,
  ): Promise<void> {
    const outcome = await storeCaixaResult(this.db.client, game, result, source);
    if (updateSchedule && result.next) await storeCaixaSchedule(this.db.client, game, result.next);
    if (outcome.status === 'created') {
      summary.created += 1;
      this.logger.log(`resultado ${game} ${result.contest} recebido (${source})`);
      this.notifier.caixaResultArrived({ game, contest: result.contest, date: result.date });
    } else if (outcome.status === 'updated') {
      summary.updated += 1;
      this.logger.warn(`resultado ${game} ${result.contest} corrigido (revisão ${outcome.revision})`);
    }
  }
}
