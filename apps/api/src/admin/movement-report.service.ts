import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminMovementReport,
  AdminMovementRow,
  MovementReportSort,
  MovementTotals,
} from '@sysjb/contracts';
import { Prisma } from '@sysjb/database';
import { DatabaseService } from '../database/database.service.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import type { MovementReportQuery } from './admin.schemas.js';

const DAY_MS = 86_400_000;

/** Coluna SQL de cada ordenação (lista fixa: o valor da requisição nunca vai para o SQL). */
const SORT_COLUMNS: Record<MovementReportSort, Prisma.Sql> = {
  sales: Prisma.raw('r."sales"'),
  commission: Prisma.raw('r."commission"'),
  debits: Prisma.raw('r."debits"'),
  credits: Prisma.raw('r."credits"'),
  prizes: Prisma.raw('r."prizes"'),
  total: Prisma.raw('r."total"'),
};

/** Dinheiro de uma movimentação: saldo, prêmios e games (sem bônus). */
const MONEY = Prisma.raw(
  '(e."balance_jb_delta" + e."prizes_jb_delta" + e."balance_games_delta" + e."prizes_games_delta")',
);

/** Linha como vem do json_agg (bigint vira number no JSON; os valores cabem com folga). */
interface JsonRow {
  region: string | null;
  id: string | null;
  display_id: number | null;
  name: string | null;
  sales: number;
  commission: number;
  debits: number;
  credits: number;
  prizes: number;
  total: number;
  available_daily_limit?: number | null;
  retained_prizes?: number;
  opening_balance?: number;
  closing_balance?: number;
}

interface SummaryRow {
  total_rows: bigint;
  sales: bigint;
  commission: bigint;
  debits: bigint;
  credits: bigint;
  prizes: bigint;
  total: bigint;
  regions: Array<string | null> | null;
  items: JsonRow[] | null;
}

const totalsOf = (row: {
  sales: bigint | number;
  commission: bigint | number;
  debits: bigint | number;
  credits: bigint | number;
  prizes: bigint | number;
  total: bigint | number;
}): MovementTotals => ({
  salesCents: Number(row.sales),
  commissionCents: Number(row.commission),
  debitsCents: Number(row.debits),
  creditsCents: Number(row.credits),
  prizesCents: Number(row.prizes),
  totalCents: Number(row.total),
});

const toRow = (row: JsonRow): AdminMovementRow => ({
  region: row.region,
  unit: row.id === null ? null : { id: row.id, displayId: Number(row.display_id), name: row.name ?? '' },
  ...totalsOf(row),
  ...(row.id === null ? {} : {
    availableDailyLimitCents: row.available_daily_limit ?? null,
    retainedPrizesCents: row.retained_prizes ?? 0,
  }),
  ...(row.opening_balance === undefined ? {} : {
    openingBalanceCents: row.opening_balance,
    closingBalanceCents: row.closing_balance,
  }),
});

/**
 * Movimento geral da banca do operador, do ponto de vista da banca: por região (sintético) ou por unidade (analítico).
 * Só leitura, numa única consulta (cada fonte é agregada por usuário uma vez, depois agrupada; página, contagem, totais
 * e regiões saem juntos). Toda parte filtra pela banca, além do RLS da transação, e o SQL é sempre parametrizado.
 *
 * - vendas: pules de Loterias e Fazendinha vendidos no período (data da venda), sem os cancelados (= relatório geral);
 * - comissão: todas as comissões das apostas creditadas no período (indique e ganhe + promotor + unidade), menos os
 *   estornos, para quem recebeu (= soma das três colunas do relatório geral); a comissão de cassino fica de fora;
 * - débitos: débitos pelo painel (OPERATOR_DEBIT) e a parte negativa de cada ajuste manual, só em dinheiro; positivo;
 * - créditos: créditos pelo painel (OPERATOR_CREDIT) e a parte positiva de cada ajuste manual, só em dinheiro (saldo,
 *   prêmios e games) — bônus fica de fora;
 * - prêmios: pules premiadas apuradas no período (data da apuração);
 * - total = vendas − comissão + débitos − créditos − prêmios.
 * Débitos, créditos e comissão pela data do lançamento. Linhas com todos os valores zerados ficam de fora.
 */
@Injectable()
export class MovementReportService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  report(tenant: ResolvedTenant, query: MovementReportQuery): Promise<AdminMovementReport> {
    return this.db.withTenant(tenant.id, async (tx) => {
      // Dias de Brasília (sempre -03:00, sem horário de verão), fim exclusivo.
      const start = new Date(`${query.from}T00:00:00-03:00`);
      const end = new Date(new Date(`${query.to}T00:00:00-03:00`).getTime() + DAY_MS);
      const tenantId = Prisma.sql`${tenant.id}::uuid`;
      const period = (column: Prisma.Sql) => Prisma.sql`${column} >= ${start} AND ${column} < ${end}`;

      const regionFilter =
        query.region === undefined
          ? Prisma.empty
          : query.region === 'none'
            ? Prisma.sql`WHERE u."region" IS NULL`
            : Prisma.sql`WHERE u."region" = ${query.region}`;

      const analytic = query.mode === 'analytic';
      const includeBalances = analytic && query.includeBalances;
      // Mesmo total do extrato da unidade: saldo, bônus e prêmios de Loterias.
      const lotteryBalance = Prisma.raw('(e."balance_jb_delta" + e."bonus_jb_delta" + e."prizes_jb_delta")');
      const grouped = analytic
        ? Prisma.sql`
            SELECT f."region", f."id", f."display_id", f."name", f."sales", f."commission", f."debits", f."credits",
                   f."prizes"
            FROM filtered f`
        : Prisma.sql`
            SELECT f."region", NULL::uuid AS "id", NULL::integer AS "display_id", NULL::text AS "name",
                   sum(f."sales") AS "sales", sum(f."commission") AS "commission", sum(f."debits") AS "debits",
                   sum(f."credits") AS "credits", sum(f."prizes") AS "prizes"
            FROM filtered f
            GROUP BY f."region"`;
      const natural = analytic
        ? Prisma.sql`r."region" ASC NULLS LAST, r."name" ASC, r."display_id" ASC`
        : Prisma.sql`r."region" ASC NULLS LAST`;
      const order = query.sort
        ? Prisma.sql`${SORT_COLUMNS[query.sort]} ${Prisma.raw(query.dir === 'asc' ? 'ASC' : 'DESC')}, ${natural}`
        : natural;

      const [summary] = await tx.$queryRaw<SummaryRow[]>`
        WITH sales AS (
          SELECT x."user_id", sum(x."total_cents") AS v FROM (
            SELECT t."user_id", t."total_cents" FROM "lottery_tickets" t
            WHERE t."tenant_id" = ${tenantId} AND t."canceled_at" IS NULL AND ${period(Prisma.sql`t."created_at"`)}
            UNION ALL
            SELECT b."user_id", b."total_cents" FROM "fazendinha_bets" b
            WHERE b."tenant_id" = ${tenantId} AND ${period(Prisma.sql`b."created_at"`)}
          ) x GROUP BY x."user_id"
        ),
        prizes AS (
          SELECT p."user_id", sum(p."prize_cents") AS v FROM "pule_prizes" p
          WHERE p."tenant_id" = ${tenantId} AND ${period(Prisma.sql`p."settled_at"`)}
          GROUP BY p."user_id"
        ),
        -- Comissão e lançamentos do painel numa passada só pelo índice (banca, tipo, data).
        entries AS (
          SELECT e."user_id",
                 sum(CASE WHEN e."kind" IN ('COMMISSION', 'COMMISSION_REVERSAL')
                          THEN e."balance_jb_delta" + e."prizes_jb_delta" ELSE 0 END) AS commission,
                 sum(CASE WHEN e."kind" = 'OPERATOR_DEBIT' THEN -${MONEY}
                          WHEN e."kind" = 'MANUAL_ADJUSTMENT' THEN greatest(-${MONEY}, 0) ELSE 0 END) AS debits,
                 sum(CASE WHEN e."kind" = 'OPERATOR_CREDIT' THEN ${MONEY}
                          WHEN e."kind" = 'MANUAL_ADJUSTMENT' THEN greatest(${MONEY}, 0) ELSE 0 END) AS credits
          FROM "wallet_entries" e
          WHERE e."tenant_id" = ${tenantId}
            AND e."kind" IN ('COMMISSION', 'COMMISSION_REVERSAL', 'OPERATOR_CREDIT', 'OPERATOR_DEBIT', 'MANUAL_ADJUSTMENT')
            AND ${period(Prisma.sql`e."created_at"`)}
          GROUP BY e."user_id"
        ),
        ids AS (
          SELECT "user_id" FROM sales UNION SELECT "user_id" FROM prizes UNION SELECT "user_id" FROM entries
        ),
        units AS (
          SELECT u."id", u."display_id", u."name", u."region",
                 COALESCE(s.v, 0) AS sales, COALESCE(en.commission, 0) AS commission,
                 COALESCE(en.debits, 0) AS debits, COALESCE(en.credits, 0) AS credits, COALESCE(p.v, 0) AS prizes
          FROM ids
          JOIN "users" u ON u."tenant_id" = ${tenantId} AND u."id" = ids."user_id"
          LEFT JOIN sales s ON s."user_id" = u."id"
          LEFT JOIN prizes p ON p."user_id" = u."id"
          LEFT JOIN entries en ON en."user_id" = u."id"
          WHERE true
          ${query.userId ? Prisma.sql`AND u."id" = ${query.userId}::uuid` : Prisma.empty}
          ${
            query.promoterId ? Prisma.sql`AND EXISTS (
              SELECT 1 FROM "users" p
              WHERE p."tenant_id" = u."tenant_id" AND p."id" = u."referred_by_user_id"
                AND p."id" = ${query.promoterId}::uuid AND p."promoter_commission_bps" IS NOT NULL)` : Prisma.empty
          }
        ),
        filtered AS (
          SELECT * FROM units u ${regionFilter}
        ),
        r AS (
          SELECT g.*, g."sales" - g."commission" + g."debits" - g."credits" - g."prizes" AS "total"
          FROM (${grouped}) g
          WHERE g."sales" <> 0 OR g."commission" <> 0 OR g."debits" <> 0 OR g."credits" <> 0 OR g."prizes" <> 0
        ),
        page AS (
          SELECT r.*, row_number() OVER (ORDER BY ${order}) AS "position"
          FROM r
          ORDER BY ${order}
          LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}
        )
        SELECT
          (SELECT count(*) FROM r) AS total_rows,
          (SELECT COALESCE(sum(r."sales"), 0) FROM r) AS sales,
          (SELECT COALESCE(sum(r."commission"), 0) FROM r) AS commission,
          (SELECT COALESCE(sum(r."debits"), 0) FROM r) AS debits,
          (SELECT COALESCE(sum(r."credits"), 0) FROM r) AS credits,
          (SELECT COALESCE(sum(r."prizes"), 0) FROM r) AS prizes,
          (SELECT COALESCE(sum(r."total"), 0) FROM r) AS total,
          -- Regiões com movimento, sem o filtro de região (para o seletor).
          (SELECT array_agg(DISTINCT u."region" ORDER BY u."region")
           FROM units u
           WHERE u."sales" <> 0 OR u."commission" <> 0 OR u."debits" <> 0 OR u."credits" <> 0 OR u."prizes" <> 0)
            AS regions,
          (SELECT json_agg(json_build_object(
                    'region', p."region", 'id', p."id", 'display_id', p."display_id", 'name', p."name",
                    'sales', p."sales", 'commission', p."commission", 'debits', p."debits", 'credits', p."credits",
                    'prizes', p."prizes", 'total', p."total",
                    'available_daily_limit', CASE WHEN u."daily_limit_enabled" THEN
                      greatest(u."daily_limit_cents" - "unit_today_spent"(p."id"), 0) ELSE NULL END,
                    'retained_prizes', CASE WHEN u."retain_prizes" THEN w."prizes_jb" ELSE 0 END
                    ${includeBalances ? Prisma.sql`, 'opening_balance', b.opening, 'closing_balance', b.closing` : Prisma.empty}
                  ) ORDER BY p."position")
           FROM page p
           LEFT JOIN "users" u ON u."tenant_id" = ${tenantId} AND u."id" = p."id"
           LEFT JOIN "wallets" w ON w."tenant_id" = u."tenant_id" AND w."user_id" = u."id"
           ${includeBalances ? Prisma.sql`
             LEFT JOIN LATERAL (
               SELECT COALESCE(sum(${lotteryBalance}) FILTER (WHERE e."created_at" < ${start}), 0) AS opening,
                      COALESCE(sum(${lotteryBalance}), 0) AS closing
               FROM "wallet_entries" e
               WHERE e."tenant_id" = ${tenantId} AND e."user_id" = p."id" AND e."created_at" < ${end}
             ) b ON true
           ` : Prisma.empty}) AS items`;

      const total = Number(summary?.total_rows ?? 0n);
      return {
        from: query.from,
        to: query.to,
        mode: query.mode,
        region: query.region ?? null,
        items: (summary?.items ?? []).map(toRow),
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        totals: summary
          ? totalsOf(summary)
          : totalsOf({ sales: 0, commission: 0, debits: 0, credits: 0, prizes: 0, total: 0 }),
        regions: summary?.regions ?? [],
      };
    });
  }
}
