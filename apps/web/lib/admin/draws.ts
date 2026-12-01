/**
 * Loterias do painel (Configurações da Operação > Loterias): formulário da loteria (sorteio/extração), conversão do
 * "Limite (minutos antes)" para o horário máximo de venda, rótulos da lista e as regras das exceções de data. A API
 * confere tudo de novo (e o banco trava o que já tem pule vendida).
 */
import {
  type AdminDraw,
  type CreateDrawExceptionRequest,
  DRAW_CODE_PATTERN,
  DRAW_DEFAULT_GAMES,
  DRAW_GAME_LABELS,
  DRAW_GAMES,
  DRAW_LIMITS,
  type DrawExceptionKind,
  type DrawGame,
  type ResultSource,
  type SaveDrawRequest,
  WEEKDAY_SHORT,
  dayOffsetOf,
  isResultSource,
  minutesToTime,
  timeToMinutes,
  weekdayOfDate,
} from '@sysjb/contracts';

/** Quanto à frente uma exceção pode ser cadastrada (a mesma conta da API: hoje + 366 dias). */
export const MAX_EXCEPTION_DAYS = 366;

/** Seg…Dom (a semana de trabalho primeiro), para os resumos de dias da lista. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** "Todos os dias", "Seg–Sáb", "Qua, Dom", "Seg–Qua, Sex": sequências de 3 ou mais dias viram intervalo. */
export function weekdaysLabel(weekdays: readonly number[]): string {
  if (weekdays.length === 7) return 'Todos os dias';
  const runs: number[][] = [];
  let run: number[] = [];
  for (const day of WEEK_ORDER) {
    if (weekdays.includes(day)) run.push(day);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs
    .flatMap((days) =>
      days.length >= 3
        ? [`${WEEKDAY_SHORT[days[0]!]}–${WEEKDAY_SHORT[days.at(-1)!]}`]
        : days.map((d) => WEEKDAY_SHORT[d]),
    )
    .join(', ');
}

export const gamesLabel = (games: readonly DrawGame[]) => games.map((game) => DRAW_GAME_LABELS[game]).join(' · ');

/** Minutos entre o fim da venda e o sorteio; null se algum horário for inválido. */
export function minutesBefore(drawTime: string, closesAt: string): number | null {
  const draw = timeToMinutes(drawTime);
  const closes = timeToMinutes(closesAt);
  return draw === null || closes === null ? null : draw - closes;
}

/** Horário máximo de venda = sorteio − N minutos (no mesmo dia); null se não der (horário inválido, N fora do dia). */
export function closesAtFrom(drawTime: string, minutes: number): string | null {
  const draw = timeToMinutes(drawTime);
  if (draw === null || !Number.isInteger(minutes) || minutes < 0 || minutes > draw) return null;
  return minutesToTime(draw - minutes);
}

/** Valor do select de resultado: "rj:9" (sigla + extração). */
export const resultSourceValue = (source: ResultSource) => `${source.lottery}:${source.extraction}`;
export function resultSourceFrom(value: string): ResultSource | null {
  const [lottery, extraction] = value.split(':');
  const source = lottery && extraction ? { lottery, extraction: Number(extraction) } : null;
  return source && isResultSource(source) ? source : null;
}

/** Formulário da loteria (o que a tela edita; os números ficam como texto até salvar). */
export interface DrawForm {
  group: string;
  name: string;
  code: string;
  drawTime: string;
  /** "Limite (minutos antes)": o horário máximo de venda é o do sorteio menos isto. */
  limitMinutes: string;
  weekdays: number[];
  games: DrawGame[];
  result: ResultSource | null;
  active: boolean;
  sortOrder: string;
}

/** Loteria nova: todos os dias, os jogos padrão, venda até 5 minutos antes, no fim da lista. */
export const emptyDrawForm = (sortOrder: number, group = ''): DrawForm => ({
  group,
  name: '',
  code: '',
  drawTime: '',
  limitMinutes: '5',
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  games: [...DRAW_DEFAULT_GAMES],
  result: null,
  active: true,
  sortOrder: String(sortOrder),
});

export const drawFormOf = (draw: AdminDraw): DrawForm => ({
  group: draw.group,
  name: draw.name,
  code: draw.code,
  drawTime: draw.drawTime,
  limitMinutes: String(minutesBefore(draw.drawTime, draw.closesAt) ?? 0),
  weekdays: [...draw.weekdays],
  games: [...draw.games],
  result: draw.result,
  active: draw.active,
  sortOrder: String(draw.sortOrder),
});

/** Ordem de uma loteria nova: depois da última (de 10 em 10). */
export const nextSortOrder = (draws: readonly AdminDraw[]) =>
  Math.min(DRAW_LIMITS.sortOrderMax, Math.max(0, ...draws.map((d) => d.sortOrder)) + 10);

export type DrawFormResult = { ok: true; body: SaveDrawRequest } | { ok: false; fieldErrors: Record<string, string> };

/**
 * Confere o formulário e monta o corpo da API. Os erros usam os campos da API (group, name, code, drawTime, closesAt,
 * weekdays, games, sortOrder), para os erros da API caírem no mesmo lugar. `locked` = loteria com pules vendidas: o
 * nome e a hora do sorteio não mudam (os minutos podem).
 */
export function drawFormBody(form: DrawForm, locked?: { name: string; hour: number }): DrawFormResult {
  const errors: Record<string, string> = {};
  const group = form.group.trim().toUpperCase();
  const name = form.name.trim().toUpperCase();
  const code = form.code.trim().toUpperCase();

  if (!group) errors.group = 'Informe a categoria.';
  else if (group.length > DRAW_LIMITS.groupMax) errors.group = `No máximo ${DRAW_LIMITS.groupMax} caracteres.`;
  if (!name) errors.name = 'Informe o nome da loteria.';
  else if (name.length > DRAW_LIMITS.nameMax) errors.name = `No máximo ${DRAW_LIMITS.nameMax} caracteres.`;
  else if (locked && name !== locked.name) errors.name = 'Com pules vendidas, o nome não pode mudar.';
  if (code && !DRAW_CODE_PATTERN.test(code)) errors.code = 'Use só letras e números, sem espaços (até 12).';

  const draw = timeToMinutes(form.drawTime);
  if (draw === null) errors.drawTime = 'Informe o horário (HH:MM).';
  else if (locked && Math.floor(draw / 60) !== locked.hour) {
    errors.drawTime = `Com pules vendidas, a hora do sorteio fica em ${String(locked.hour).padStart(2, '0')}h (só os minutos mudam).`;
  }

  const limitText = form.limitMinutes.trim();
  const limit = /^\d+$/.test(limitText) ? Number(limitText) : null;
  let closesAt: string | null = null;
  if (limit === null) errors.closesAt = 'Informe os minutos (0 ou mais).';
  else if (draw !== null) {
    closesAt = closesAtFrom(form.drawTime, limit);
    if (closesAt === null) errors.closesAt = 'A venda não pode fechar antes da meia-noite do dia do sorteio.';
  }

  if (form.weekdays.length === 0) errors.weekdays = 'Escolha pelo menos um dia.';
  if (form.games.length === 0) errors.games = 'Escolha pelo menos um jogo.';

  const sortText = form.sortOrder.trim();
  const sortOrder = /^\d+$/.test(sortText) ? Number(sortText) : null;
  if (sortOrder === null || sortOrder > DRAW_LIMITS.sortOrderMax) {
    errors.sortOrder = `Use um número de 0 a ${DRAW_LIMITS.sortOrderMax.toLocaleString('pt-BR')}.`;
  }

  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return {
    ok: true,
    body: {
      group,
      name,
      code,
      drawTime: form.drawTime,
      closesAt: closesAt!,
      weekdays: [...form.weekdays].sort((a, b) => a - b),
      games: DRAW_GAMES.filter((game) => form.games.includes(game)),
      result: form.result,
      active: form.active,
      sortOrder: sortOrder!,
    },
  };
}

// ---------------------------------------------------------------------------
// Lista
// ---------------------------------------------------------------------------

export const DRAW_SITUATIONS = ['todas', 'ativas', 'inativas'] as const;
export type DrawSituation = (typeof DRAW_SITUATIONS)[number];
export const DRAW_SITUATION_LABELS: Record<DrawSituation, string> = {
  todas: 'Todas',
  ativas: 'Ativas',
  inativas: 'Inativas',
};

export interface DrawFilters {
  /** '' = todas as categorias. */
  group: string;
  situation: DrawSituation;
  search: string;
}

/** Busca por nome ou código (sem diferenciar maiúsculas), categoria e situação. */
export function filterDraws(draws: readonly AdminDraw[], filters: DrawFilters): AdminDraw[] {
  const search = filters.search.trim().toUpperCase();
  return draws.filter(
    (draw) =>
      (!filters.group || draw.group === filters.group) &&
      (filters.situation === 'todas' || draw.active === (filters.situation === 'ativas')) &&
      (!search || draw.name.includes(search) || draw.code.includes(search)),
  );
}

// ---------------------------------------------------------------------------
// Exceções de data
// ---------------------------------------------------------------------------

export interface DrawExceptionForm {
  date: string;
  kind: DrawExceptionKind;
  /** '' = todas as loterias do dia (só "Sem sorteio"). */
  drawId: string;
  note: string;
}

export type DrawExceptionResult =
  { ok: true; body: CreateDrawExceptionRequest } | { ok: false; fieldErrors: Record<string, string> };

/**
 * As regras da API: data de hoje até um ano; "Sorteio extra" exige a loteria e um dia da semana em que ela não corre;
 * "Sem sorteio" de uma loteria exige um dia em que ela corre (sem loteria = feriado, todas).
 */
export function drawExceptionBody(
  form: DrawExceptionForm,
  draws: readonly Pick<AdminDraw, 'id' | 'weekdays'>[],
  nowIso: string,
): DrawExceptionResult {
  const errors: Record<string, string> = {};
  const offset = dayOffsetOf(nowIso, form.date);
  if (offset === null) errors.date = 'Informe a data.';
  else if (offset < 0 || offset > MAX_EXCEPTION_DAYS) errors.date = 'Escolha uma data de hoje até um ano.';

  const draw = form.drawId ? draws.find((d) => d.id === form.drawId) : undefined;
  if (form.drawId && !draw) errors.drawId = 'Loteria inexistente.';
  if (form.kind === 'EXTRA' && !form.drawId) errors.drawId = 'Escolha a loteria do sorteio extra.';

  if (!errors.date && draw) {
    const runs = draw.weekdays.includes(weekdayOfDate(form.date));
    if (form.kind === 'EXTRA' && runs) errors.date = 'A loteria já corre nesse dia da semana.';
    if (form.kind === 'CANCEL' && !runs) errors.date = 'A loteria não corre nesse dia da semana.';
  }

  const note = form.note.trim();
  if (note.length > DRAW_LIMITS.noteMax) errors.note = `No máximo ${DRAW_LIMITS.noteMax} caracteres.`;

  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return {
    ok: true,
    body: { date: form.date, kind: form.kind, drawId: form.drawId || null, ...(note ? { note } : {}) },
  };
}
