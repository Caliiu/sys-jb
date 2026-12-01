import {
  CAIXA_CONTEST_MAX,
  type CaixaGame,
  type CaixaNextContest,
  caixaNumber,
  isValidCaixaDraw,
  sortCaixaNumbers,
} from '@sysjb/contracts';
import { z } from 'zod';

/** Resultado de um concurso já conferido: dezenas válidas do jogo, em ordem crescente, e o próximo concurso. */
export interface NormalizedCaixaResult {
  contest: number;
  /** YYYY-MM-DD (data de apuração). */
  date: string;
  numbers: string[];
  /** Próximo concurso informado junto; null se ausente ou incoerente (não confiamos para a venda). */
  next: CaixaNextContest | null;
}

export type CaixaNormalizeOutcome = { ok: true; result: NormalizedCaixaResult } | { ok: false; issues: string[] };

const contest = z.number().int().min(1).max(CAIXA_CONTEST_MAX);
/** Dezena como texto ("05") ou número (5). */
const dezena = z.union([z.string().regex(/^\d{1,2}$/), z.number().int().min(0).max(99)]);
const dezenas = z.array(dezena).min(1).max(20);
/** dd/mm/aaaa (formato das duas APIs). */
const brDate = z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/);

/** API da Caixa (portaldeloterias/api/{jogo}[/{concurso}]). Os outros campos são ignorados. */
const primarySchema = z.looseObject({
  numero: contest,
  dataApuracao: brDate,
  listaDezenas: dezenas,
  numeroConcursoProximo: contest.nullish(),
  dataProximoConcurso: brDate.nullish(),
});

/** API reserva (loteriascaixa-api: /api/{jogo}/{concurso|latest}). Os outros campos são ignorados. */
const fallbackSchema = z.looseObject({
  concurso: contest,
  data: brDate,
  dezenas,
  proximoConcurso: contest.nullish(),
  dataProximoConcurso: brDate.nullish(),
});

/** "18/10/2026" -> "2026-10-18"; null se não for uma data real a partir de 2000. */
function isoDate(br: string): string | null {
  const [d, m, y] = br.split('/');
  const iso = `${y}-${m}-${d}`;
  const parsed = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== iso || iso < '2000-01-01') return null;
  return iso;
}

function build(
  game: CaixaGame,
  raw: { contest: number; date: string; numbers: Array<string | number>; next: number | null; nextDate: string | null },
): CaixaNormalizeOutcome {
  const date = isoDate(raw.date);
  if (!date) return { ok: false, issues: ['data'] };
  const numbers = sortCaixaNumbers(raw.numbers.map((n) => caixaNumber(Number(n))));
  if (!isValidCaixaDraw(game, numbers)) return { ok: false, issues: ['dezenas'] };
  const nextDate = raw.nextDate ? isoDate(raw.nextDate) : null;
  // O próximo só vale se vier completo e depois deste concurso (número maior, data não anterior).
  const next =
    raw.next !== null && nextDate !== null && raw.next > raw.contest && nextDate >= date
      ? { contest: raw.next, date: nextDate }
      : null;
  return { ok: true, result: { contest: raw.contest, date, numbers, next } };
}

const issuesOf = (error: z.ZodError) => [...new Set(error.issues.map((i) => String(i.path[0] ?? 'corpo')))];

/** Resposta da API da Caixa -> resultado conferido (tamanho exato e faixa do jogo); o que não bater é recusado. */
export function normalizeCaixaPrimary(game: CaixaGame, body: unknown): CaixaNormalizeOutcome {
  const parsed = primarySchema.safeParse(body);
  if (!parsed.success) return { ok: false, issues: issuesOf(parsed.error) };
  const p = parsed.data;
  return build(game, {
    contest: p.numero,
    date: p.dataApuracao,
    numbers: p.listaDezenas,
    next: p.numeroConcursoProximo ?? null,
    nextDate: p.dataProximoConcurso ?? null,
  });
}

/** Resposta da API reserva -> resultado conferido, com as mesmas regras. */
export function normalizeCaixaFallback(game: CaixaGame, body: unknown): CaixaNormalizeOutcome {
  const parsed = fallbackSchema.safeParse(body);
  if (!parsed.success) return { ok: false, issues: issuesOf(parsed.error) };
  const p = parsed.data;
  return build(game, {
    contest: p.concurso,
    date: p.data,
    numbers: p.dezenas,
    next: p.proximoConcurso ?? null,
    nextDate: p.dataProximoConcurso ?? null,
  });
}
