import { Inject, Injectable } from '@nestjs/common';
import {
  type AdminCaixaGame,
  type AdminCaixaOverview,
  type AdminCaixaResult,
  CAIXA_GAME_INFO,
  CAIXA_CONTEST_MAX,
  CAIXA_GAMES,
  CAIXA_RESULTS_PER_GAME,
  type CaixaContestsResponse,
  type CaixaGame,
  type CaixaResultSource,
  type CaixaResultsResponse,
  type CaixaSaleWindow,
  type CancelCaixaContestRequest,
  type CancelCaixaContestResponse,
  type PublicCaixaContest,
  type PublicCaixaResult,
  type SaveCaixaResultRequest,
  caixaDrawAt,
  caixaSaleWindow,
  caixaSaleWindows,
  drawDateOf,
  isValidCaixaDraw,
  sortCaixaNumbers,
} from '@sysjb/contracts';
import { recordAudit } from '../admin/audit.js';
import type { AuthenticatedOperator } from '../admin/operator.types.js';
import { AppError, Errors } from '../common/app-error.js';
import { hasSqlState } from '../common/prisma-errors.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { DatabaseService, type TenantTx } from '../database/database.service.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';

/** Resultados por jogo no painel. */
const ADMIN_RESULTS_PER_GAME = 15;
/** Cancelamentos por jogo no painel (os mais recentes). */
const ADMIN_CANCELLATIONS_PER_GAME = 10;

interface ResultRow {
  game: CaixaGame;
  contest: number;
  draw_date: Date;
  numbers: string[];
  source: CaixaResultSource;
  revision: number;
  received_at: Date;
  updated_at: Date;
}

const dateOnly = (date: Date) => date.toISOString().slice(0, 10);

const toPublicResult = (row: ResultRow): PublicCaixaResult => ({
  game: row.game,
  contest: row.contest,
  drawDate: dateOnly(row.draw_date),
  numbers: row.numbers,
});

const invalid = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [{ field, message }]);

/**
 * Concursos da Caixa para a banca: o concurso à venda (pela sincronização com a Caixa e o horário configurado), os
 * resultados (o oficial; sem ele, o lançado pela própria banca) e, no painel, o lançamento manual e o cancelamento do
 * concurso. Leituras com o RLS da banca: o resultado manual de uma banca nunca aparece para outra.
 */
@Injectable()
export class CaixaService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DatabaseService) private readonly db: DatabaseService,
  ) {}

  /**
   * Concurso que recebe a aposta agora, na transação de quem chama (a venda confere aqui e o banco de novo). O próximo
   * concurso com resultado (oficial ou da banca) ou cancelado na banca = sincronização atrasada: venda fechada.
   */
  async saleWindow(tx: TenantTx, tenantId: string, game: CaixaGame, nowIso: string): Promise<CaixaSaleWindow> {
    const schedule = await tx.caixaSchedule.findUnique({ where: { game } });
    if (!schedule) return caixaSaleWindow(nowIso, null, false, this.config.caixa.clock);
    const window = caixaSaleWindow(
      nowIso,
      { contest: schedule.nextContest, date: dateOnly(schedule.nextDate) },
      false,
      this.config.caixa.clock,
      game,
    );
    if (!window.open) return window;
    if (window.contest > CAIXA_CONTEST_MAX) return { open: false, reason: 'STALE' };
    // Também confere o seguinte, quando a janela o oferece com data provisória.
    const contests = [...new Set([schedule.nextContest, window.contest])];
    const [results, cancellations] = await Promise.all([
      tx.caixaResult.count({ where: { game, contest: { in: contests }, OR: [{ tenantId: null }, { tenantId }] } }),
      tx.caixaContestCancellation.count({ where: { tenantId, game, contest: { in: contests } } }),
    ]);
    return results + cancellations > 0 ? { open: false, reason: 'STALE' } : window;
  }

  /** Grade de venda: datas projetadas a partir do próximo concurso informado pela Caixa. */
  async saleWindows(tx: TenantTx, tenantId: string, game: CaixaGame, nowIso: string) {
    const schedule = await tx.caixaSchedule.findUnique({ where: { game } });
    if (!schedule) return [];
    const windows = caixaSaleWindows(
      nowIso,
      { contest: schedule.nextContest, date: dateOnly(schedule.nextDate) },
      game,
      this.config.caixa.clock,
    );
    if (windows.length === 0) return windows;
    const contests = [...new Set([schedule.nextContest, ...windows.map(({ contest }) => contest)])];
    const [results, cancellations] = await Promise.all([
      tx.caixaResult.findMany({
        where: { game, contest: { in: contests }, OR: [{ tenantId: null }, { tenantId }] },
        select: { contest: true },
      }),
      tx.caixaContestCancellation.findMany({
        where: { tenantId, game, contest: { in: contests } },
        select: { contest: true },
      }),
    ]);
    // O resultado do concurso âncora torna a grade desatualizada até a próxima sincronização.
    if (results.some(({ contest }) => contest === schedule.nextContest)) return [];
    const closed = new Set([...results, ...cancellations].map(({ contest }) => contest));
    return windows.filter(({ contest }) => !closed.has(contest));
  }

  /** GET /v1/lotteries/caixa/contests: o concurso à venda de cada jogo e o último resultado. */
  contests(tenant: ResolvedTenant): Promise<CaixaContestsResponse> {
    const now = new Date().toISOString();
    return this.db.withTenant(tenant.id, async (tx) => {
      const latest = await this.latestResults(tx, 1);
      const contests: PublicCaixaContest[] = [];
      for (const game of CAIXA_GAMES) {
        const [window, sales] = await Promise.all([
          this.saleWindow(tx, tenant.id, game, now),
          this.saleWindows(tx, tenant.id, game, now),
        ]);
        const last = latest.find((r) => r.game === game);
        contests.push({
          game,
          sale: window.open ? window : null,
          sales,
          closedReason: window.open ? null : window.reason,
          lastResult: last ? toPublicResult(last) : null,
        });
      }
      return { now, contests };
    });
  }

  /** GET /v1/results/caixa: os últimos resultados de cada jogo (o oficial; sem ele, o da banca). */
  results(tenant: ResolvedTenant): Promise<CaixaResultsResponse> {
    return this.db.withTenant(tenant.id, async (tx) => ({
      results: (await this.latestResults(tx, CAIXA_RESULTS_PER_GAME)).map(toPublicResult),
    }));
  }

  /**
   * Últimos `perGame` concursos de cada jogo visíveis para a banca (RLS): por concurso, o oficial se houver, senão o
   * manual dela. Mais recentes primeiro.
   */
  private latestResults(tx: TenantTx, perGame: number): Promise<ResultRow[]> {
    return tx.$queryRaw<ResultRow[]>`
      SELECT x."game", x."contest", x."draw_date", x."numbers", x."source", x."revision", x."received_at", x."updated_at"
      FROM (
        SELECT r.*, row_number() OVER (PARTITION BY r."game" ORDER BY r."contest" DESC) AS n
        FROM (
          SELECT DISTINCT ON (c."game", c."contest") c.*
          FROM "caixa_results" c
          ORDER BY c."game", c."contest", (c."tenant_id" IS NULL) DESC
        ) r
      ) x
      WHERE x.n <= ${perGame}
      ORDER BY x."game", x."contest" DESC`;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Painel
  // ---------------------------------------------------------------------------------------------------------------

  /** GET /v1/admin/caixa: por jogo, o próximo concurso, a venda, os resultados, os concursos com pules e os cancelados. */
  overview(tenant: ResolvedTenant): Promise<AdminCaixaOverview> {
    const now = new Date().toISOString();
    return this.db.withTenant(tenant.id, async (tx) => {
      const results = await this.latestResults(tx, ADMIN_RESULTS_PER_GAME);
      const pending = await tx.$queryRaw<
        Array<{ game: CaixaGame; contest: number; draw_date: Date; tickets: bigint; total_cents: bigint }>
      >`
        SELECT t."game", t."contest", min(t."draw_date") AS draw_date, count(*) AS tickets,
               sum(t."total_cents") AS total_cents
        FROM "lottery_tickets" t
        WHERE t."tenant_id" = ${tenant.id}::uuid AND t."contest" IS NOT NULL AND t."canceled_at" IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM "pule_settlements" s WHERE s."tenant_id" = t."tenant_id" AND s."lottery_ticket_id" = t."id")
        GROUP BY t."game", t."contest"
        ORDER BY t."game", t."contest"`;
      const cancellations = await tx.caixaContestCancellation.findMany({
        where: { tenantId: tenant.id },
        include: { operator: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      });
      const schedules = await tx.caixaSchedule.findMany();

      const games: AdminCaixaGame[] = [];
      for (const game of CAIXA_GAMES) {
        const schedule = schedules.find((s) => s.game === game);
        const window = await this.saleWindow(tx, tenant.id, game, now);
        games.push({
          game,
          next: schedule
            ? {
                contest: schedule.nextContest,
                date: dateOnly(schedule.nextDate),
                syncedAt: schedule.syncedAt.toISOString(),
              }
            : null,
          sale: window.open ? window : null,
          closedReason: window.open ? null : window.reason,
          results: results
            .filter((r) => r.game === game)
            .map((r): AdminCaixaResult => ({
              ...toPublicResult(r),
              source: r.source,
              revision: r.revision,
              receivedAt: r.received_at.toISOString(),
              updatedAt: r.updated_at.toISOString(),
            })),
          pending: pending
            .filter((p) => p.game === game)
            .map((p) => ({
              contest: p.contest,
              drawDate: dateOnly(p.draw_date),
              tickets: Number(p.tickets),
              totalCents: Number(p.total_cents),
            })),
          cancellations: cancellations
            .filter((c) => c.game === game)
            .slice(0, ADMIN_CANCELLATIONS_PER_GAME)
            .map((c) => ({
              contest: c.contest,
              reason: c.reason,
              operatorName: c.operator.name,
              refundedCount: c.refundedCount,
              refundedCents: Number(c.refundedCents),
              createdAt: c.createdAt.toISOString(),
            })),
        });
      }
      return { syncEnabled: this.config.caixa.sync !== null, clock: this.config.caixa.clock, games };
    });
  }

  /**
   * POST /v1/admin/caixa/results: resultado lançado à mão (só o Gerente; o banco confere de novo). Só para concurso já
   * sorteado (até o próximo da sincronização, depois do horário do sorteio) e sem o oficial. Auditado.
   */
  saveManualResult(
    tenant: ResolvedTenant,
    operator: AuthenticatedOperator,
    input: SaveCaixaResultRequest,
  ): Promise<AdminCaixaOverview> {
    const numbers = sortCaixaNumbers(input.numbers);
    if (!isValidCaixaDraw(input.game, numbers)) {
      const info = CAIXA_GAME_INFO[input.game];
      throw invalid('numbers', `Informe ${info.drawn} dezenas diferentes, de 01 a ${info.maxNumber}.`);
    }
    const now = new Date();
    if (input.drawDate > drawDateOf(now.toISOString(), 0)) throw invalid('drawDate', 'Data no futuro.');
    return this.db
      .withTenant(tenant.id, async (tx) => {
        const schedule = await tx.caixaSchedule.findUnique({ where: { game: input.game } });
        if (schedule) {
          const notDrawnYet =
            input.contest > schedule.nextContest ||
            (input.contest === schedule.nextContest &&
              now.getTime() < Date.parse(caixaDrawAt(dateOnly(schedule.nextDate), this.config.caixa.clock)));
          if (notDrawnYet) throw invalid('contest', 'Este concurso ainda não foi sorteado.');
        }
        await tx.$queryRaw`
          SELECT "caixa_result_manual"(${operator.id}::uuid, ${input.game}, ${input.contest}::integer,
                                       ${input.drawDate}::date, ${numbers}::text[])::text AS id`;
        await recordAudit(tx, {
          tenantId: tenant.id,
          operatorId: operator.id,
          action: 'caixa.result',
          targetType: 'tenant',
          targetId: tenant.id,
          details: { fields: [numbers.join('-')], draw: `${CAIXA_GAME_INFO[input.game].label} ${input.contest}` },
        });
      })
      .catch((error: unknown) => {
        if (hasSqlState(error, 'SJ027')) {
          throw new AppError(409, 'CONFLICT', 'Este concurso já tem o resultado oficial da Caixa.');
        }
        if (hasSqlState(error, 'SJ026')) throw new AppError(409, 'CONFLICT', 'Este concurso foi cancelado.');
        if (hasSqlState(error, '42501')) throw Errors.permissionDenied();
        throw error;
      })
      .then(() => this.overview(tenant));
  }

  /**
   * POST /v1/admin/caixa/cancel: concurso cancelado de vez pela Caixa. Devolve as apostas de todos os pules do concurso
   * na banca e fecha a venda dele (só o Gerente; o banco confere de novo). Recusado com resultado. Auditado.
   */
  cancelContest(
    tenant: ResolvedTenant,
    operator: AuthenticatedOperator,
    input: CancelCaixaContestRequest,
  ): Promise<CancelCaixaContestResponse> {
    return this.db
      .withTenant(tenant.id, async (tx) => {
        const schedule = await tx.caixaSchedule.findUnique({ where: { game: input.game } });
        if (schedule && input.contest > schedule.nextContest + 1) {
          throw invalid('contest', 'Concurso fora dos que estão à venda.');
        }
        const [row] = await tx.$queryRaw<Array<{ refunded_count: number; refunded_cents: bigint }>>`
          SELECT "refunded_count", "refunded_cents"
          FROM "caixa_contest_cancel"(${operator.id}::uuid, ${input.game}, ${input.contest}::integer, ${input.reason})`;
        const result = { refundedCount: row?.refunded_count ?? 0, refundedCents: Number(row?.refunded_cents ?? 0n) };
        await recordAudit(tx, {
          tenantId: tenant.id,
          operatorId: operator.id,
          action: 'caixa.cancel',
          targetType: 'tenant',
          targetId: tenant.id,
          details: {
            fields: [`${result.refundedCount} pule(s) devolvido(s)`],
            draw: `${CAIXA_GAME_INFO[input.game].label} ${input.contest}`,
            amount: result.refundedCents,
          },
        });
        return result;
      })
      .catch((error: unknown) => {
        if (hasSqlState(error, 'SJ025')) {
          throw new AppError(409, 'CONFLICT', 'Este concurso já tem resultado e não pode ser cancelado.');
        }
        if (hasSqlState(error, 'SJ026')) throw new AppError(409, 'CONFLICT', 'Este concurso já foi cancelado.');
        if (hasSqlState(error, '42501')) throw Errors.permissionDenied();
        throw error;
      });
  }
}
