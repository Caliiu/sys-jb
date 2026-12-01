import type { CaixaGame, CaixaNextContest, CaixaResultSource } from '@sysjb/contracts';
import type { PrismaClient } from '@sysjb/database';
import type { NormalizedCaixaResult } from './caixa-normalizer.js';

export type CaixaStoreOutcome =
  { status: 'created' } | { status: 'updated'; revision: number } | { status: 'unchanged' };

type Db = Pick<PrismaClient, '$queryRaw' | '$executeRaw'>;

/**
 * Grava o resultado oficial pela função do banco (caixa_result_store): inclui, corrige (nova revisão, a anterior fica no
 * histórico) ou ignora o repetido; leva as mesmas dezenas aos resultados lançados à mão nas bancas.
 */
export async function storeCaixaResult(
  db: Db,
  game: CaixaGame,
  result: NormalizedCaixaResult,
  source: Exclude<CaixaResultSource, 'MANUAL'>,
): Promise<CaixaStoreOutcome> {
  const rows = await db.$queryRaw<Array<{ status: string; revision: number | null }>>`
    SELECT "status", "revision"
    FROM "caixa_result_store"(${game}, ${result.contest}::integer, ${result.date}::date, ${result.numbers}::text[],
                              ${source})`;
  const row = rows[0];
  if (row?.status === 'created') return { status: 'created' };
  if (row?.status === 'updated' && row.revision !== null) return { status: 'updated', revision: row.revision };
  return { status: 'unchanged' };
}

/**
 * Próximo concurso do jogo. Só avança (ou mantém o número com a data nova, quando a Caixa adia): uma resposta atrasada
 * de uma API nunca volta o concurso. Devolve false se a gravação foi ignorada por isso.
 */
export async function storeCaixaSchedule(db: Db, game: CaixaGame, next: CaixaNextContest): Promise<boolean> {
  const updated = await db.$executeRaw`
    INSERT INTO "caixa_schedules" AS s ("game", "next_contest", "next_date")
    VALUES (${game}, ${next.contest}::integer, ${next.date}::date)
    ON CONFLICT ("game") DO UPDATE SET
      "next_contest" = EXCLUDED."next_contest",
      "next_date" = EXCLUDED."next_date",
      "synced_at" = now()
    WHERE EXCLUDED."next_contest" >= s."next_contest"`;
  return updated > 0;
}
