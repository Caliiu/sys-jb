/**
 * Jogos sobre os concursos da Caixa: Quininha (concurso da QUINA, 5 dezenas de 01 a 80), Seninha (MEGA-SENA, 6 de 01 a
 * 60) e Super15 (LOTOFÁCIL, 15 de 01 a 25). O apostador marca N dezenas (N = uma das quantidades da tabela de
 * pagamentos) e ganha se TODAS as dezenas sorteadas no concurso estiverem entre as marcadas. Prêmio = valor × cotação
 * do código de N (QUI12, SEN13, SUP17…) ÷ R$ 1,00, arredondado para baixo no centavo. Não há prêmio para menos acertos.
 *
 * A aposta vale para um concurso (número da Caixa), não para uma data: concurso adiado continua valendo pelo número.
 * A venda fecha `cutoffMinutes` antes do horário do sorteio (configuração nossa: 21h de segunda a sábado, 11h no
 * domingo); depois disso a aposta vai para o concurso seguinte. Pules ficam em lottery_tickets (game = o jogo,
 * contest = o concurso), com um item por volante. Valores em centavos; horários em Brasília (-03:00, sem horário de
 * verão).
 */

import { drawDateOf } from './fazendinha.js';
import { isCaixaWeeklyDrawDate } from './caixa-weekly-calendar.js';
import type { ItemPrize, TicketSettlement } from './settlement.js';

export const CAIXA_GAMES = ['quininha', 'seninha', 'super15'] as const;
export type CaixaGame = (typeof CAIXA_GAMES)[number];

export const isCaixaGame = (id: string): id is CaixaGame => (CAIXA_GAMES as readonly string[]).includes(id);

/** Jogo da Caixa como a API dela chama (servicebus2.caixa.gov.br/portaldeloterias/api/{provider}). */
export type CaixaProvider = 'quina' | 'megasena' | 'lotofacil';

export interface CaixaGameInfo {
  id: CaixaGame;
  /** Nome no app (ex.: Quininha). */
  label: string;
  /** Concurso da Caixa que vale (ex.: Quina). */
  contestName: string;
  provider: CaixaProvider;
  /** Dezenas sorteadas no concurso. */
  drawn: number;
  /** Maior dezena do volante (a menor é 01). */
  maxNumber: number;
  /** Prefixo do código na tabela de pagamentos (QUI12 = Quininha com 12 dezenas). */
  codePrefix: string;
  /** Nome no pule (coluna lottery) e na tabela de pagamentos ("QUININHA 12D"). */
  ticketName: string;
}

export const CAIXA_GAME_INFO: Record<CaixaGame, CaixaGameInfo> = {
  quininha: {
    id: 'quininha',
    label: 'Quininha',
    contestName: 'Quina',
    provider: 'quina',
    drawn: 5,
    maxNumber: 80,
    codePrefix: 'QUI',
    ticketName: 'QUININHA',
  },
  seninha: {
    id: 'seninha',
    label: 'Seninha',
    contestName: 'Mega-Sena',
    provider: 'megasena',
    drawn: 6,
    maxNumber: 60,
    codePrefix: 'SEN',
    ticketName: 'SENINHA',
  },
  super15: {
    id: 'super15',
    label: 'Super15',
    contestName: 'Lotofácil',
    provider: 'lotofacil',
    drawn: 15,
    maxNumber: 25,
    codePrefix: 'SUP',
    ticketName: 'SUPER15',
  },
};

/**
 * Tabela de pagamentos oficial (planilha da banca, aba Pagamentos): código, descrição e prêmio padrão para cada
 * R$ 1,00 (em centavos). Só as quantidades de dezenas que existem na planilha.
 */
export const CAIXA_QUOTE_CODES = [
  { code: 'QUI12', game: 'quininha', size: 12, label: 'QUININHA 12D', defaultPrizeCents: 1_000_000 },
  { code: 'QUI13', game: 'quininha', size: 13, label: 'QUININHA 13D', defaultPrizeCents: 600_000 },
  { code: 'QUI14', game: 'quininha', size: 14, label: 'QUININHA 14D', defaultPrizeCents: 400_000 },
  { code: 'QUI15', game: 'quininha', size: 15, label: 'QUININHA 15D', defaultPrizeCents: 300_000 },
  { code: 'QUI16', game: 'quininha', size: 16, label: 'QUININHA 16D', defaultPrizeCents: 230_000 },
  { code: 'QUI17', game: 'quininha', size: 17, label: 'QUININHA 17D', defaultPrizeCents: 170_000 },
  { code: 'QUI18', game: 'quininha', size: 18, label: 'QUININHA 18D', defaultPrizeCents: 125_000 },
  { code: 'QUI19', game: 'quininha', size: 19, label: 'QUININHA 19D', defaultPrizeCents: 96_000 },
  { code: 'QUI20', game: 'quininha', size: 20, label: 'QUININHA 20D', defaultPrizeCents: 75_000 },
  { code: 'QUI25', game: 'quininha', size: 25, label: 'QUININHA 25D', defaultPrizeCents: 23_000 },
  { code: 'QUI30', game: 'quininha', size: 30, label: 'QUININHA 30D', defaultPrizeCents: 9_000 },
  { code: 'QUI35', game: 'quininha', size: 35, label: 'QUININHA 35D', defaultPrizeCents: 4_000 },
  { code: 'QUI40', game: 'quininha', size: 40, label: 'QUININHA 40D', defaultPrizeCents: 2_200 },
  { code: 'QUI45', game: 'quininha', size: 45, label: 'QUININHA 45D', defaultPrizeCents: 1_300 },
  { code: 'SEN13', game: 'seninha', size: 13, label: 'SENINHA 13D', defaultPrizeCents: 1_000_000 },
  { code: 'SEN14', game: 'seninha', size: 14, label: 'SENINHA 14D', defaultPrizeCents: 600_000 },
  { code: 'SEN15', game: 'seninha', size: 15, label: 'SENINHA 15D', defaultPrizeCents: 400_000 },
  { code: 'SEN16', game: 'seninha', size: 16, label: 'SENINHA 16D', defaultPrizeCents: 260_000 },
  { code: 'SEN17', game: 'seninha', size: 17, label: 'SENINHA 17D', defaultPrizeCents: 160_000 },
  { code: 'SEN18', game: 'seninha', size: 18, label: 'SENINHA 18D', defaultPrizeCents: 130_000 },
  { code: 'SEN19', game: 'seninha', size: 19, label: 'SENINHA 19D', defaultPrizeCents: 90_000 },
  { code: 'SEN20', game: 'seninha', size: 20, label: 'SENINHA 20D', defaultPrizeCents: 65_000 },
  { code: 'SEN25', game: 'seninha', size: 25, label: 'SENINHA 25D', defaultPrizeCents: 15_000 },
  { code: 'SEN30', game: 'seninha', size: 30, label: 'SENINHA 30D', defaultPrizeCents: 4_800 },
  { code: 'SEN35', game: 'seninha', size: 35, label: 'SENINHA 35D', defaultPrizeCents: 1_800 },
  { code: 'SEN40', game: 'seninha', size: 40, label: 'SENINHA 40D', defaultPrizeCents: 900 },
  { code: 'SUP17', game: 'super15', size: 17, label: 'SUPER15 17D', defaultPrizeCents: 500_000 },
  { code: 'SUP18', game: 'super15', size: 18, label: 'SUPER15 18D', defaultPrizeCents: 100_000 },
  { code: 'SUP19', game: 'super15', size: 19, label: 'SUPER15 19D', defaultPrizeCents: 25_000 },
  { code: 'SUP20', game: 'super15', size: 20, label: 'SUPER15 20D', defaultPrizeCents: 8_000 },
  { code: 'SUP21', game: 'super15', size: 21, label: 'SUPER15 21D', defaultPrizeCents: 2_500 },
  { code: 'SUP22', game: 'super15', size: 22, label: 'SUPER15 22D', defaultPrizeCents: 800 },
  { code: 'SUP23', game: 'super15', size: 23, label: 'SUPER15 23D', defaultPrizeCents: 300 },
] as const satisfies ReadonlyArray<{
  code: string;
  game: CaixaGame;
  size: number;
  label: string;
  defaultPrizeCents: number;
}>;
export type CaixaQuoteCode = (typeof CAIXA_QUOTE_CODES)[number]['code'];

export const isCaixaQuoteCode = (code: string): code is CaixaQuoteCode =>
  CAIXA_QUOTE_CODES.some((q) => q.code === code);

/** Quantidades de dezenas que o jogo vende (as da tabela), em ordem crescente. */
export const caixaSizes = (game: CaixaGame): number[] =>
  CAIXA_QUOTE_CODES.filter((q) => q.game === game).map((q) => q.size);

/** Código da tabela de pagamentos: "QUI12". */
export const caixaQuoteCode = (game: CaixaGame, size: number): string =>
  `${CAIXA_GAME_INFO[game].codePrefix}${String(size).padStart(2, '0')}`;

/** Modalidade gravada no item do pule: "quininha_12". */
export const caixaModalityId = (game: CaixaGame, size: number): string => `${game}_${size}`;

/** Jogo e quantidade de dezenas de uma modalidade gravada; null se não for uma modalidade da tabela. */
export function parseCaixaModality(id: string): { game: CaixaGame; size: number } | null {
  const match = /^(quininha|seninha|super15)_(\d{2})$/.exec(id);
  if (!match) return null;
  const game = match[1] as CaixaGame;
  const size = Number(match[2]);
  return caixaSizes(game).includes(size) ? { game, size } : null;
}

/** Rótulo como na tabela de pagamentos e no comprovante: "QUININHA 12D". */
export const caixaModalityLabel = (game: CaixaGame, size: number): string =>
  `${CAIXA_GAME_INFO[game].ticketName} ${size}D`;

/** Colocação gravada nos itens dos jogos da Caixa (vale o concurso inteiro). */
export const CAIXA_PLACEMENT = 'concurso';
export const CAIXA_PLACEMENT_LABEL = 'CONCURSO';

/** Código da extração no pule e nos relatórios: prefixo + concurso ("QUI6890"). */
export const caixaDrawCode = (game: CaixaGame, contest: number): string =>
  `${CAIXA_GAME_INFO[game].codePrefix}${contest}`;

/** "Concurso 6890". */
export const caixaContestLabel = (contest: number): string => `Concurso ${contest}`;

/** Dezena com 2 dígitos ("05"). */
export const caixaNumber = (n: number): string => String(n).padStart(2, '0');

/** Dezenas válidas do jogo: cada uma com 2 dígitos, de 01 ao máximo, sem repetir. */
function validNumbers(game: CaixaGame, numbers: readonly string[]): boolean {
  const max = CAIXA_GAME_INFO[game].maxNumber;
  const values = numbers.map((n) => (/^\d{2}$/.test(n) ? Number(n) : NaN));
  return values.every((v) => Number.isInteger(v) && v >= 1 && v <= max) && new Set(values).size === values.length;
}

/** Dezenas em ordem crescente, com 2 dígitos (forma gravada no pule). */
export const sortCaixaNumbers = (numbers: readonly string[]): string[] =>
  [...numbers].sort((a, b) => Number(a) - Number(b));

/**
 * Volante válido: quantidade da tabela, dezenas válidas do jogo e em ordem crescente (a forma gravada; a tela ordena
 * antes de enviar).
 */
export function isValidCaixaPick(game: CaixaGame, numbers: readonly string[]): boolean {
  if (!caixaSizes(game).includes(numbers.length) || !validNumbers(game, numbers)) return false;
  return numbers.every((n, i) => i === 0 || Number(numbers[i - 1]) < Number(n));
}

/** Resultado válido do concurso: exatamente as dezenas sorteadas do jogo, válidas e sem repetir. */
export const isValidCaixaDraw = (game: CaixaGame, numbers: readonly string[]): boolean =>
  numbers.length === CAIXA_GAME_INFO[game].drawn && validNumbers(game, numbers);

/** Volante aleatório ("Surpresinha"), já em ordem crescente. */
export function randomCaixaPick(game: CaixaGame, size: number, random: () => number = Math.random): string[] {
  if (!caixaSizes(game).includes(size)) throw new RangeError('Invalid Caixa pick size');
  const pool = Array.from({ length: CAIXA_GAME_INFO[game].maxNumber }, (_, i) => i + 1);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool
    .slice(0, size)
    .sort((a, b) => a - b)
    .map(caixaNumber);
}

/** Cotação do código na tabela do jogador (centavos de prêmio por R$ 1,00); 0 = não vende. */
export const caixaQuoteCents = (
  quotes: { caixa: ReadonlyArray<{ code: string; prizeCents: number }> },
  game: CaixaGame,
  size: number,
): number => quotes.caixa.find((q) => q.code === caixaQuoteCode(game, size))?.prizeCents ?? 0;

/** Prêmio do volante premiado: valor × cotação ÷ R$ 1,00, para baixo no centavo (inteiros, sem ponto flutuante). */
export function caixaPrizeCents(amountCents: number, quoteCents: number): number {
  if (!Number.isSafeInteger(amountCents) || !Number.isSafeInteger(quoteCents)) {
    throw new RangeError('Caixa amounts must be safe integer cents');
  }
  if (amountCents <= 0 || quoteCents <= 0) return 0;
  const prize = (BigInt(amountCents) * BigInt(quoteCents)) / 100n;
  if (prize > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Caixa prize exceeds safe integer cents');
  return Number(prize);
}

/** O volante ganha: todas as dezenas sorteadas estão entre as marcadas. */
export const caixaPickWins = (numbers: readonly string[], drawn: readonly string[]): boolean =>
  drawn.length > 0 && drawn.every((d) => numbers.some((n) => Number(n) === Number(d)));

/** Volante de um pule dos jogos da Caixa, como gravado na venda. */
export interface CaixaSettlementItem {
  position: number;
  modality: string;
  /** Dezenas marcadas. */
  guesses: readonly string[];
  amountCents: number;
  /** Cotação gravada na venda. */
  quoteCents: number;
}

/**
 * Confere um pule dos jogos da Caixa contra as dezenas sorteadas do concurso. Cada volante premiado paga o valor ×
 * cotação gravada; os palpites do item premiado são as dezenas marcadas. Resultado incompleto (outro tamanho): pendente.
 */
export function settleCaixaTicket(
  game: CaixaGame,
  items: readonly CaixaSettlementItem[],
  drawn: readonly string[],
): TicketSettlement {
  if (items.length === 0 || !isValidCaixaDraw(game, drawn)) return { status: 'incomplete' };
  const won: ItemPrize[] = [];
  for (const item of items) {
    if (!caixaPickWins(item.guesses, drawn)) continue;
    const prizeCents = caixaPrizeCents(item.amountCents, item.quoteCents);
    if (prizeCents > 0) won.push({ position: item.position, guesses: [...item.guesses], prizeCents });
  }
  const prizeCents = won.reduce((sum, w) => sum + w.prizeCents, 0);
  if (!Number.isSafeInteger(prizeCents)) throw new RangeError('Caixa ticket prize exceeds safe integer cents');
  return { status: 'settled', prizeCents, items: won };
}

// ---------------------------------------------------------------------------
// Concurso à venda
// ---------------------------------------------------------------------------

/** Horário do sorteio (configuração nossa) e antecedência do fechamento da venda. */
export interface CaixaDrawClock {
  /** Hora do sorteio de segunda a sábado (0–23). */
  weekdayHour: number;
  /** Hora do sorteio no domingo (0–23). */
  sundayHour: number;
  /** Minutos antes do sorteio em que a venda fecha. */
  cutoffMinutes: number;
}

export const CAIXA_DRAW_CLOCK_DEFAULTS: CaixaDrawClock = { weekdayHour: 21, sundayHour: 11, cutoffMinutes: 30 };

/** Maior antecedência configurável (minutos): a venda nunca fecha na véspera. */
export const CAIXA_MAX_CUTOFF_MINUTES = 600;

/** Próximo concurso informado pela Caixa (numeroConcursoProximo / dataProximoConcurso). */
export interface CaixaNextContest {
  contest: number;
  /** YYYY-MM-DD. */
  date: string;
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Instante do sorteio na data (Brasília): a hora do domingo ou a dos outros dias. ISO 8601. */
export function caixaDrawAt(date: string, clock: CaixaDrawClock): string {
  const sunday = new Date(`${date}T12:00:00Z`).getUTCDay() === 0;
  const hour = sunday ? clock.sundayHour : clock.weekdayHour;
  return new Date(`${date}T${String(hour).padStart(2, '0')}:00:00-03:00`).toISOString();
}

/** Fim da venda do sorteio na data: o horário do sorteio menos a antecedência. ISO 8601. */
export const caixaClosesAt = (date: string, clock: CaixaDrawClock): string =>
  new Date(Date.parse(caixaDrawAt(date, clock)) - clock.cutoffMinutes * 60_000).toISOString();

export type CaixaSaleWindow =
  | {
      open: true;
      contest: number;
      /** Data do sorteio (YYYY-MM-DD): a da Caixa, ou a prevista quando `provisional`. */
      drawDate: string;
      /** ISO 8601. */
      drawAt: string;
      /** ISO 8601: fim da venda para este concurso. */
      closesAt: string;
      /**
       * Concurso seguinte ao informado pela Caixa (venda depois do fechamento do próximo): a data só sai depois do
       * resultado do concurso atual; a mostrada é a menor possível (dia seguinte). A aposta vale pelo número.
       */
      provisional: boolean;
    }
  | { open: false; reason: CaixaClosedReason };

/**
 * Venda fechada: UNAVAILABLE = ainda sem o próximo concurso (sincronização não rodou); STALE = a data do próximo
 * concurso já passou sem resultado, ou o resultado chegou sem o concurso seguinte (sincronização desatualizada: não
 * dá para saber o concurso certo).
 */
export type CaixaClosedReason = 'UNAVAILABLE' | 'STALE';

export const CAIXA_CLOSED_MESSAGES: Record<CaixaClosedReason, string> = {
  UNAVAILABLE: 'Concurso indisponível no momento. Tente mais tarde.',
  STALE: 'Aguardando a Caixa confirmar o próximo concurso. Tente mais tarde.',
};

/**
 * Datas vendáveis nos próximos sete dias. A Caixa fornece a data e o número do próximo concurso.
 * As demais datas são projeções da grade semanal vinculadas aos números seguintes.
 */
export function caixaSaleWindows(
  nowIso: string,
  next: CaixaNextContest | null,
  game: CaixaGame,
  clock: CaixaDrawClock,
): Extract<CaixaSaleWindow, { open: true }>[] {
  if (!next) return [];
  const today = drawDateOf(nowIso, 0);
  if (next.date < today) return [];
  const lastDate = drawDateOf(nowIso, 6);
  const now = Date.parse(nowIso);
  const sales: Extract<CaixaSaleWindow, { open: true }>[] = [];
  let contest = next.contest;
  for (let date = next.date; date <= lastDate && contest <= CAIXA_CONTEST_MAX; date = addDays(date, 1)) {
    const official = date === next.date;
    if (!official && !isCaixaWeeklyDrawDate(game, date)) continue;
    const closesAt = caixaClosesAt(date, clock);
    if (now < Date.parse(closesAt)) {
      sales.push({ open: true, contest, drawDate: date, drawAt: caixaDrawAt(date, clock), closesAt, provisional: !official });
    }
    contest += 1;
  }
  return sales;
}

/** Janela legada, para consumidores que exibem apenas um concurso. */
export function caixaSaleWindow(
  nowIso: string,
  next: CaixaNextContest | null,
  nextAlreadyDrawn: boolean,
  clock: CaixaDrawClock,
  game?: CaixaGame,
): CaixaSaleWindow {
  if (!next) return { open: false, reason: 'UNAVAILABLE' };
  const today = drawDateOf(nowIso, 0);
  if (nextAlreadyDrawn || next.date < today) {
    return { open: false, reason: 'STALE' };
  }
  const now = Date.parse(nowIso);
  const closesAt = caixaClosesAt(next.date, clock);
  if (now < Date.parse(closesAt)) {
    return {
      open: true,
      contest: next.contest,
      drawDate: next.date,
      drawAt: caixaDrawAt(next.date, clock),
      closesAt,
      provisional: false,
    };
  }
  let date = addDays(next.date, 1);
  while (game && !isCaixaWeeklyDrawDate(game, date)) date = addDays(date, 1);
  return {
    open: true,
    contest: next.contest + 1,
    drawDate: date,
    drawAt: caixaDrawAt(date, clock),
    closesAt: caixaClosesAt(date, clock),
    provisional: true,
  };
}

// ---------------------------------------------------------------------------
// API do jogador
// ---------------------------------------------------------------------------

/** Limites de uma compra (um pule por concurso, um item por volante em cada pule). */
export const CAIXA_LIMITS = {
  maxItems: 20,
  /** Valor de cada volante: até R$ 10.000,00. */
  maxAmountCents: 1_000_000,
} as const;

/** Resultado de um concurso, como o jogador vê. */
export interface PublicCaixaResult {
  game: CaixaGame;
  contest: number;
  /** YYYY-MM-DD (data de apuração). */
  drawDate: string;
  /** Dezenas sorteadas em ordem crescente. */
  numbers: string[];
}

/** Concursos à venda de um jogo (GET /v1/lotteries/caixa/contests). */
export interface PublicCaixaContest {
  game: CaixaGame;
  /** null = venda fechada (`closedReason`). */
  sale: Extract<CaixaSaleWindow, { open: true }> | null;
  /** Janelas em ordem de data. Ausente em servidores que retornam somente a primeira. */
  sales?: Extract<CaixaSaleWindow, { open: true }>[];
  closedReason: CaixaClosedReason | null;
  /** Último resultado conhecido (para conferir na tela). */
  lastResult: PublicCaixaResult | null;
}

export interface CaixaContestsResponse {
  /** ISO 8601 do servidor (a tela confere o fechamento com este relógio). */
  now: string;
  contests: PublicCaixaContest[];
}

export interface CaixaItemRequest {
  /** Dezenas marcadas, em ordem crescente, com 2 dígitos. */
  numbers: string[];
  amountCents: number;
  /** Cotação que o jogador viu (caixaQuoteCents). Diferente da atual: QUOTE_CHANGED. */
  quoteCents: number;
}

/**
 * POST /v1/lotteries/caixa/tickets: repete os volantes uma vez por concurso escolhido.
 * Se um concurso sair da janela de venda, a compra inteira retorna DRAW_CLOSED.
 */
export interface PlaceCaixaTicketRequest {
  /** UUID por tentativa de compra: repetir a mesma chave não compra de novo. */
  idempotencyKey: string;
  game: CaixaGame;
  contest: number;
  /** Data exibida na revisão, quando o jogador a selecionou. */
  drawDate?: string;
  /** Quando presente, informa todos os concursos selecionados, incluindo o primeiro. */
  selections?: { contest: number; drawDate: string }[];
  items: CaixaItemRequest[];
}

/** GET /v1/results/caixa: últimos resultados de cada jogo, mais recentes primeiro. */
export interface CaixaResultsResponse {
  results: PublicCaixaResult[];
}

/** Resultados por jogo na tela do jogador. */
export const CAIXA_RESULTS_PER_GAME = 10;

/** Tela dos resultados dos concursos no app (a notificação "Resultado saiu", montada pela API, abre esta tela). */
export const CAIXA_RESULTS_VIEW_PATH = '/resultados/caixa';

// ---------------------------------------------------------------------------
// Painel (Concursos Caixa)
// ---------------------------------------------------------------------------

/** Fonte do resultado: API da Caixa, API reserva ou lançado à mão no painel (só vale para a banca que lançou). */
export const CAIXA_RESULT_SOURCES = ['CAIXA', 'RESERVA', 'MANUAL'] as const;
export type CaixaResultSource = (typeof CAIXA_RESULT_SOURCES)[number];

export const CAIXA_RESULT_SOURCE_LABELS: Record<CaixaResultSource, string> = {
  CAIXA: 'Caixa',
  RESERVA: 'API reserva',
  MANUAL: 'Manual',
};

export interface AdminCaixaResult extends PublicCaixaResult {
  source: CaixaResultSource;
  /** 1 na primeira versão; sobe a cada correção. */
  revision: number;
  /** ISO 8601. */
  receivedAt: string;
  updatedAt: string;
}

/** Concurso com pules à espera (não cancelados e não apurados) na banca. */
export interface AdminCaixaPendingContest {
  contest: number;
  /** Data prevista na venda (YYYY-MM-DD). */
  drawDate: string;
  tickets: number;
  totalCents: number;
}

export interface AdminCaixaCancellation {
  contest: number;
  reason: string;
  operatorName: string;
  refundedCount: number;
  refundedCents: number;
  /** ISO 8601. */
  createdAt: string;
}

export interface AdminCaixaGame {
  game: CaixaGame;
  /** Próximo concurso pela última sincronização; null = nunca sincronizado. */
  next: (CaixaNextContest & { syncedAt: string }) | null;
  /** Venda agora (mesma regra do app). */
  sale: PublicCaixaContest['sale'];
  closedReason: CaixaClosedReason | null;
  /** Últimos resultados (oficiais e os lançados por esta banca), mais recentes primeiro. */
  results: AdminCaixaResult[];
  pending: AdminCaixaPendingContest[];
  cancellations: AdminCaixaCancellation[];
}

/** GET /v1/admin/caixa */
export interface AdminCaixaOverview {
  /** Busca automática na Caixa ligada (CAIXA_RESULTS_ENABLED). */
  syncEnabled: boolean;
  clock: CaixaDrawClock;
  games: AdminCaixaGame[];
}

/**
 * POST /v1/admin/caixa/results: resultado lançado à mão (as duas APIs falharam). Só vale para esta banca, só enquanto
 * não houver resultado oficial; se o oficial chegar depois, ele substitui o manual (correção vira aviso em Prêmios).
 */
export interface SaveCaixaResultRequest {
  game: CaixaGame;
  contest: number;
  /** YYYY-MM-DD. */
  drawDate: string;
  numbers: string[];
}

/**
 * POST /v1/admin/caixa/cancel: concurso cancelado de vez pela Caixa. Devolve as apostas de todos os pules do concurso
 * na banca (comissões anuladas) e fecha a venda dele. Recusado se o concurso já tiver resultado.
 */
export interface CancelCaixaContestRequest {
  game: CaixaGame;
  contest: number;
  /** Motivo (3 a 200 caracteres), na auditoria. */
  reason: string;
}

export interface CancelCaixaContestResponse {
  refundedCount: number;
  refundedCents: number;
}

/** Faixa aceita para o número do concurso. */
export const CAIXA_CONTEST_MAX = 99_999;
