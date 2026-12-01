import {
  type AdminQuoteTable,
  CAIXA_GAME_INFO,
  type CaixaGame,
  type CaixaQuoteCode,
  FAZENDINHA_MODES,
  FAZENDINHA_MODE_CODES,
  type FazendinhaModeId,
  MAX_QUOTE_PRIZE_CENTS,
  QUOTE_TABLE_NAME_MAX,
  type SetCaixaQuotesRequest,
  type SetFazendinhaQuotesRequest,
  type SetTraditionalQuotesRequest,
  type TraditionalQuoteModality,
  fazendinhaQuoteCode,
} from '@sysjb/contracts';
import { formatBrl } from '../currency';
import { TRADITIONAL_QUOTE_CODES } from '../quote-codes';
import { ADMIN_ROUTES } from './admin-routes';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Tabela aberta pela URL (?tabela=<id>); null se ausente ou inválida. */
export function parseQuoteTableKey(raw: string | string[] | undefined): string | null {
  const value = first(raw) ?? '';
  return UUID.test(value) ? value.toLowerCase() : null;
}

/** Endereço da tela de cotações, com a tabela aberta (sem ela, a tela abre a padrão da banca). */
export const quotesHref = (tableId?: string | null): string =>
  tableId ? `${ADMIN_ROUTES.quotes}?tabela=${encodeURIComponent(tableId)}` : ADMIN_ROUTES.quotes;

/** Siglas da tabela oficial (compartilhadas com o app: a busca de modalidade aceita o código). */
export { TRADITIONAL_QUOTE_CODES };

/** Grupos da tela: Tradicional, Fazendinha e os jogos da Caixa (Quininha, Seninha e Super15, num grupo só). */
export type QuoteGameId = 'tradicional' | 'fazendinha' | 'caixa';

/**
 * Uma linha da tabela de pagamento (modalidade do Tradicional, modalidade × valor da Fazendinha ou código da Quininha,
 * Seninha e Super15).
 */
export type QuoteRow = {
  /** Chave estável da linha: "tradicional:centena" ou "fazendinha:grupo:100". */
  key: string;
  code: string;
  description: string;
  prizeCents: number;
  /** Família da linha na tela (cabeçalho recolhível): QUOTE_FAMILIES. */
  family: string;
  /** Explicação da linha, quando o valor não é um prêmio comum (ex.: MILHAR E CT só liga/desliga). */
  hint?: string;
} & (
  | { game: 'tradicional'; modality: TraditionalQuoteModality }
  | { game: 'fazendinha'; mode: FazendinhaModeId; stakeCents: number }
  | { game: 'caixa'; caixaCode: CaixaQuoteCode }
);

export const traditionalKey = (modality: string) => `tradicional:${modality}`;
export const fazendinhaKey = (mode: string, stakeCents: number) => `fazendinha:${mode}:${stakeCents}`;
export const caixaKey = (code: string) => `caixa:${code}`;

/**
 * Famílias da tabela na tela, cada uma com cabeçalho recolhível (a tabela tem ~180 linhas). O Tradicional é agrupado
 * pela sigla da tabela oficial (a base com as derivadas: invertida, esquerda, meio, mais números); a Fazendinha, por
 * modalidade. A ordem da tela é a das linhas.
 */
export const QUOTE_FAMILIES: ReadonlyArray<{ id: string; title: string; match?: RegExp }> = [
  { id: 'centena', title: 'Centena', match: /^C/ },
  { id: 'milhar', title: 'Milhar', match: /^M(?!BRINDE$)/ },
  { id: 'unidade', title: 'Unidade', match: /^U$/ },
  { id: 'dezena', title: 'Dezena', match: /^D[EM]?$/ },
  { id: 'duque-dezena', title: 'Duque de dezena', match: /^DD/ },
  { id: 'terno-dezena', title: 'Terno de dezena', match: /^TD/ },
  { id: 'grupo', title: 'Grupo', match: /^G[EM]?$/ },
  { id: 'duque-grupo', title: 'Duque de grupo', match: /^DG/ },
  { id: 'terno-grupo', title: 'Terno de grupo', match: /^TG/ },
  { id: 'quadra-quina-sena', title: 'Quadra, quina e sena de grupo', match: /^(QAG|QIG|SG)/ },
  { id: 'palpitao-passe', title: 'Palpitão e passe', match: /^(PP|PV)/ },
  { id: 'milhar-brinde', title: 'Milhar Brinde', match: /^MBRINDE$/ },
  { id: 'outras', title: 'Outras' },
  ...FAZENDINHA_MODES.map((mode) => ({ id: `fazendinha-${mode.id}`, title: `Fazendinha ${mode.label.toLowerCase()}` })),
  ...Object.values(CAIXA_GAME_INFO).map((info) => ({
    id: `caixa-${info.id}`,
    title: `${info.label} (concurso da ${info.contestName})`,
  })),
];

/** Família de uma linha dos jogos da Caixa ("caixa-quininha"). */
const caixaFamily = (game: CaixaGame) => `caixa-${game}`;

const traditionalFamily = (code: string) => QUOTE_FAMILIES.find((family) => family.match?.test(code))?.id ?? 'outras';

/** Dica da MILHAR E CT: o valor só liga/desliga (o prêmio é pela milhar e pela centena). */
export const MILHAR_CENTENA_HINT =
  'Só liga/desliga: R$ 0,00 = não vende; qualquer valor acima de zero = vende. O prêmio é pago pelas cotações da ' +
  'MILHAR (M) e da CENTENA (C), metade do valor apostado em cada; o valor digitado aqui não entra no prêmio.';

/**
 * As linhas da tabela, na ordem da tela: o Tradicional (ordem da API), a Fazendinha por modalidade e valor e os jogos
 * da Caixa por código (ordem da tabela de pagamentos).
 */
export function quoteRows(table: Pick<AdminQuoteTable, 'traditional' | 'fazendinha' | 'caixa'>): QuoteRow[] {
  const traditional: QuoteRow[] = table.traditional.map((q) => {
    const code = TRADITIONAL_QUOTE_CODES[q.modality] ?? q.modality.toUpperCase();
    return {
      key: traditionalKey(q.modality),
      game: 'tradicional',
      modality: q.modality,
      code,
      description: q.label,
      prizeCents: q.prizeCents,
      family: traditionalFamily(code),
      ...(q.modality === 'milhar_centena' ? { hint: MILHAR_CENTENA_HINT } : {}),
    };
  });
  const modeOrder = new Map(FAZENDINHA_MODES.map((mode, index) => [mode.id, index]));
  const fazendinha: QuoteRow[] = [...table.fazendinha]
    .sort((a, b) => (modeOrder.get(a.mode) ?? 0) - (modeOrder.get(b.mode) ?? 0) || a.stakeCents - b.stakeCents)
    .map((q) => ({
      key: fazendinhaKey(q.mode, q.stakeCents),
      game: 'fazendinha',
      mode: q.mode,
      stakeCents: q.stakeCents,
      code: fazendinhaQuoteCode(q.mode, q.stakeCents),
      description: `FAZENDINHA ${FAZENDINHA_MODE_CODES[q.mode]}-${q.stakeCents / 100}`,
      prizeCents: q.prizeCents,
      family: `fazendinha-${q.mode}`,
    }));
  const caixa: QuoteRow[] = table.caixa.map((q) => ({
    key: caixaKey(q.code),
    game: 'caixa',
    caixaCode: q.code,
    code: q.code,
    description: q.label,
    prizeCents: q.prizeCents,
    family: caixaFamily(q.game),
  }));
  return [...traditional, ...fazendinha, ...caixa];
}

/** Linhas de uma família na tela. */
export interface QuoteFamilyRows {
  id: string;
  title: string;
  rows: QuoteRow[];
}

/** Agrupa as linhas por família, na ordem em que a família aparece pela primeira vez. */
export function groupQuoteRows(rows: readonly QuoteRow[]): QuoteFamilyRows[] {
  const groups = new Map<string, QuoteFamilyRows>();
  for (const row of rows) {
    let group = groups.get(row.family);
    if (!group) {
      const title = QUOTE_FAMILIES.find((family) => family.id === row.family)?.title ?? row.family;
      group = { id: row.family, title, rows: [] };
      groups.set(row.family, group);
    }
    group.rows.push(row);
  }
  return [...groups.values()];
}

/** Texto comparável: sem acentos, sem diferenciar maiúsculas, espaços das pontas removidos. */
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** Filtro da tela por código ou descrição (ex.: "c", "centena", "fzg1", "gp-1"); vazio = todas. */
export function filterQuoteRows(rows: readonly QuoteRow[], term: string): readonly QuoteRow[] {
  const needle = normalize(term);
  if (!needle) return rows;
  return rows.filter((row) =>
    normalize(row.code).includes(needle) ||
    normalize(row.description).includes(needle) ||
    (row.game === 'fazendinha' && normalize(row.mode).includes(needle)),
  );
}

/** Itens alterados, no formato dos endpoints (cada jogo grava separado na API). */
export interface QuoteValuesChanges {
  traditional: SetTraditionalQuotesRequest['quotes'];
  fazendinha: SetFazendinhaQuotesRequest['quotes'];
  caixa: SetCaixaQuotesRequest['quotes'];
}

export type QuoteValuesDiff =
  { ok: true; changes: QuoteValuesChanges; count: number } | { ok: false; fieldErrors: Record<string, string> };

export const QUOTE_PRIZE_HELP = `De R$ 0,00 (desligada) a ${formatBrl(MAX_QUOTE_PRIZE_CENTS)}.`;

/**
 * Só o que mudou em relação à tabela salva (a API grava os itens enviados: dois gerentes editando ao mesmo tempo não
 * desfazem a alteração um do outro). `draft` = chave da linha -> centavos digitados.
 */
export function quoteValuesDiff(rows: readonly QuoteRow[], draft: Readonly<Record<string, number>>): QuoteValuesDiff {
  const fieldErrors: Record<string, string> = {};
  const changes: QuoteValuesChanges = { traditional: [], fazendinha: [], caixa: [] };
  for (const row of rows) {
    const prizeCents = draft[row.key];
    if (prizeCents === undefined || prizeCents === row.prizeCents) continue;
    if (!Number.isInteger(prizeCents) || prizeCents < 0 || prizeCents > MAX_QUOTE_PRIZE_CENTS) {
      fieldErrors[row.key] = QUOTE_PRIZE_HELP;
      continue;
    }
    if (row.game === 'tradicional') changes.traditional.push({ modality: row.modality, prizeCents });
    else if (row.game === 'fazendinha')
      changes.fazendinha.push({ mode: row.mode, stakeCents: row.stakeCents, prizeCents });
    else changes.caixa.push({ code: row.caixaCode, prizeCents });
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return {
    ok: true,
    changes,
    count: changes.traditional.length + changes.fazendinha.length + changes.caixa.length,
  };
}

/**
 * Erros de campo da API ("quotes.3.prizeCents") apontam a posição do item no corpo enviado: troca pela chave da
 * linha da tela. O que não é de um item (ex.: "quotes") fica como veio.
 */
export function remapQuoteFieldErrors(
  fieldErrors: Readonly<Record<string, string>>,
  sentKeys: readonly string[],
): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const [field, message] of Object.entries(fieldErrors)) {
    const index = /^quotes\.(\d+)(?:\.|$)/.exec(field)?.[1];
    const key = index === undefined ? undefined : sentKeys[Number(index)];
    mapped[key ?? field] ??= message;
  }
  return mapped;
}

/** Nome da tabela como a API aceita: sem espaços nas pontas, 1 a 40 caracteres. Devolve o erro, ou null. */
export function quoteTableNameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Informe o nome da tabela.';
  if (trimmed.length > QUOTE_TABLE_NAME_MAX) return `O nome tem no máximo ${QUOTE_TABLE_NAME_MAX} caracteres.`;
  return null;
}
