/**
 * Cotações da banca: quanto cada aposta paga. A banca tem várias tabelas de cotação com nome; uma é a padrão
 * (vale para a unidade sem tabela própria). Em cada tabela, o que o Gerente não editou vale o padrão abaixo (o da
 * tabela de referência 800/1/8000). Prêmio R$ 0,00 = opção desligada. Valores em centavos.
 */

import { CAIXA_QUOTE_CODES, type CaixaGame, type CaixaQuoteCode } from './caixa.js';
import { FAZENDINHA_MODES, FAZENDINHA_STAKES_CENTS, type FazendinhaModeId } from './fazendinha.js';
import type { GiftMilharSettings } from './lotteries.js';

/**
 * Jogos com tabela de cotação editável (os outros tipos ainda não existem no sistema). Quininha, Seninha e Super15:
 * uma cotação por quantidade de dezenas (código da tabela de pagamentos, ex.: QUI12), gravadas juntas (caixa).
 */
export const QUOTE_GAMES = ['tradicional', 'fazendinha', 'quininha', 'seninha', 'super15'] as const;
export type QuoteGame = (typeof QUOTE_GAMES)[number];

/** Maior prêmio configurável num item da tabela: R$ 1.000.000,00. */
export const MAX_QUOTE_PRIZE_CENTS = 100_000_000;

/**
 * Tradicional: prêmio para cada R$ 1,00 apostado, por modalidade, na ordem da tabela de pagamentos oficial (planilha
 * da banca: descrição e valor padrão). Cada código tem cotação própria, inclusive as derivadas (invertida, esquerda,
 * meio) e as de mais números ("4D" = palpite com 4 algarismos ou números), logo depois da base. Dentro de cada base as
 * de mais números vão em ordem crescente (a planilha ordena 10D antes de 3D) e o PALPITAO fica depois da família da
 * Sena. O id é o da modalidade de Loterias (lotteries.ts).
 */
export const TRADITIONAL_QUOTE_MODALITIES = [
  { id: 'centena', label: 'CENTENA', defaultPrizeCents: 80_000 },
  { id: 'centena_invertida', label: 'CENTENA INV', defaultPrizeCents: 80_000 },
  { id: 'centena_invertida_4', label: 'CENTENA INV 4D', defaultPrizeCents: 80_000 },
  { id: 'centena_invertida_5', label: 'CENTENA INV 5D', defaultPrizeCents: 80_000 },
  { id: 'centena_invertida_6', label: 'CENTENA INV 6D', defaultPrizeCents: 80_000 },
  { id: 'centena_invertida_7', label: 'CENTENA INV 7D', defaultPrizeCents: 80_000 },
  { id: 'centena_invertida_8', label: 'CENTENA INV 8D', defaultPrizeCents: 80_000 },
  { id: 'centena_esquerda', label: 'CENTENA ESQUERDA', defaultPrizeCents: 80_000 },
  { id: 'centena_inv_esq', label: 'CENTENA INV ESQ', defaultPrizeCents: 80_000 },
  { id: 'centena_inv_esq_4', label: 'CENTENA INV ESQ 4D', defaultPrizeCents: 80_000 },
  { id: 'centena_inv_esq_5', label: 'CENTENA INV ESQ 5D', defaultPrizeCents: 80_000 },
  { id: 'centena_inv_esq_6', label: 'CENTENA INV ESQ 6D', defaultPrizeCents: 80_000 },
  { id: 'centena_inv_esq_7', label: 'CENTENA INV ESQ 7D', defaultPrizeCents: 80_000 },
  { id: 'centena_inv_esq_8', label: 'CENTENA INV ESQ 8D', defaultPrizeCents: 80_000 },
  { id: 'milhar', label: 'MILHAR', defaultPrizeCents: 800_000 },
  // Só liga/desliga a MILHAR E CENTENA (0 = não vende, o padrão da tabela oficial): o prêmio continua pelas
  // cotações da milhar e da centena (lotteryQuoteCents).
  { id: 'milhar_centena', label: 'MILHAR E CT', defaultPrizeCents: 0 },
  { id: 'milhar_invertida', label: 'MILHAR INV', defaultPrizeCents: 800_000 },
  { id: 'milhar_invertida_5', label: 'MILHAR INV 5D', defaultPrizeCents: 800_000 },
  { id: 'milhar_invertida_6', label: 'MILHAR INV 6D', defaultPrizeCents: 800_000 },
  { id: 'milhar_invertida_7', label: 'MILHAR INV 7D', defaultPrizeCents: 800_000 },
  { id: 'milhar_invertida_8', label: 'MILHAR INV 8D', defaultPrizeCents: 800_000 },
  { id: 'milhar_invertida_9', label: 'MILHAR INV 9D', defaultPrizeCents: 800_000 },
  { id: 'milhar_invertida_10', label: 'MILHAR INV 10D', defaultPrizeCents: 800_000 },
  { id: 'unidade', label: 'UNIDADE', defaultPrizeCents: 800 },
  { id: 'dezena', label: 'DEZENA', defaultPrizeCents: 8_000 },
  { id: 'dezena_esq', label: 'DEZENA ESQ', defaultPrizeCents: 8_000 },
  { id: 'dezena_meio', label: 'DEZENA MEIO', defaultPrizeCents: 8_000 },
  { id: 'duque_dez', label: 'DUQUE DEZ', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_3', label: 'DUQUE DEZ 3D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_4', label: 'DUQUE DEZ 4D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_5', label: 'DUQUE DEZ 5D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_6', label: 'DUQUE DEZ 6D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_7', label: 'DUQUE DEZ 7D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_8', label: 'DUQUE DEZ 8D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_9', label: 'DUQUE DEZ 9D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_10', label: 'DUQUE DEZ 10D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq', label: 'DUQUE DEZ ESQ', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq_3', label: 'DUQUE DEZ ESQ 3D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq_4', label: 'DUQUE DEZ ESQ 4D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq_5', label: 'DUQUE DEZ ESQ 5D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq_6', label: 'DUQUE DEZ ESQ 6D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq_7', label: 'DUQUE DEZ ESQ 7D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq_8', label: 'DUQUE DEZ ESQ 8D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq_9', label: 'DUQUE DEZ ESQ 9D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_esq_10', label: 'DUQUE DEZ ESQ 10D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio', label: 'DUQUE DEZ MEIO', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio_3', label: 'DUQUE DEZ MEIO 3D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio_4', label: 'DUQUE DEZ MEIO 4D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio_5', label: 'DUQUE DEZ MEIO 5D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio_6', label: 'DUQUE DEZ MEIO 6D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio_7', label: 'DUQUE DEZ MEIO 7D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio_8', label: 'DUQUE DEZ MEIO 8D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio_9', label: 'DUQUE DEZ MEIO 9D', defaultPrizeCents: 30_000 },
  { id: 'duque_dez_meio_10', label: 'DUQUE DEZ MEIO 10D', defaultPrizeCents: 30_000 },
  { id: 'terno_dez_seco', label: 'TERNO DEZ SECO', defaultPrizeCents: 1_000_000 },
  { id: 'terno_dez_seco_esq', label: 'TERNO DEZ SECO ESQ', defaultPrizeCents: 1_000_000 },
  { id: 'terno_dez_seco_meio', label: 'TERNO DEZ SECO MEIO', defaultPrizeCents: 1_000_000 },
  { id: 'terno_dez', label: 'TERNO DEZ', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_4', label: 'TERNO DEZ 4D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_5', label: 'TERNO DEZ 5D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_6', label: 'TERNO DEZ 6D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_7', label: 'TERNO DEZ 7D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_8', label: 'TERNO DEZ 8D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_9', label: 'TERNO DEZ 9D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_10', label: 'TERNO DEZ 10D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_esq', label: 'TERNO DEZ ESQ', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_esq_4', label: 'TERNO DEZ ESQ 4D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_esq_5', label: 'TERNO DEZ ESQ 5D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_esq_6', label: 'TERNO DEZ ESQ 6D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_esq_7', label: 'TERNO DEZ ESQ 7D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_esq_8', label: 'TERNO DEZ ESQ 8D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_esq_9', label: 'TERNO DEZ ESQ 9D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_esq_10', label: 'TERNO DEZ ESQ 10D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_meio', label: 'TERNO DEZ MEIO', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_meio_4', label: 'TERNO DEZ MEIO 4D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_meio_5', label: 'TERNO DEZ MEIO 5D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_meio_6', label: 'TERNO DEZ MEIO 6D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_meio_7', label: 'TERNO DEZ MEIO 7D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_meio_8', label: 'TERNO DEZ MEIO 8D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_meio_9', label: 'TERNO DEZ MEIO 9D', defaultPrizeCents: 500_000 },
  { id: 'terno_dez_meio_10', label: 'TERNO DEZ MEIO 10D', defaultPrizeCents: 500_000 },
  { id: 'grupo', label: 'GRUPO', defaultPrizeCents: 2_000 },
  { id: 'grupo_esq', label: 'GRUPO ESQ', defaultPrizeCents: 2_000 },
  { id: 'grupo_meio', label: 'GRUPO MEIO', defaultPrizeCents: 2_000 },
  { id: 'duque_gp', label: 'DUQUE GP', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_3', label: 'DUQUE GP 3D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_4', label: 'DUQUE GP 4D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_5', label: 'DUQUE GP 5D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_6', label: 'DUQUE GP 6D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_7', label: 'DUQUE GP 7D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_8', label: 'DUQUE GP 8D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_9', label: 'DUQUE GP 9D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_10', label: 'DUQUE GP 10D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq', label: 'DUQUE GP ESQ', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq_3', label: 'DUQUE GP ESQ 3D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq_4', label: 'DUQUE GP ESQ 4D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq_5', label: 'DUQUE GP ESQ 5D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq_6', label: 'DUQUE GP ESQ 6D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq_7', label: 'DUQUE GP ESQ 7D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq_8', label: 'DUQUE GP ESQ 8D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq_9', label: 'DUQUE GP ESQ 9D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_esq_10', label: 'DUQUE GP ESQ 10D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio', label: 'DUQUE GP MEIO', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio_3', label: 'DUQUE GP MEIO 3D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio_4', label: 'DUQUE GP MEIO 4D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio_5', label: 'DUQUE GP MEIO 5D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio_6', label: 'DUQUE GP MEIO 6D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio_7', label: 'DUQUE GP MEIO 7D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio_8', label: 'DUQUE GP MEIO 8D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio_9', label: 'DUQUE GP MEIO 9D', defaultPrizeCents: 18_000 },
  { id: 'duque_gp_meio_10', label: 'DUQUE GP MEIO 10D', defaultPrizeCents: 18_000 },
  { id: 'terno_gp', label: 'TERNO GP', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_4', label: 'TERNO GP 4D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_5', label: 'TERNO GP 5D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_6', label: 'TERNO GP 6D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_7', label: 'TERNO GP 7D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_8', label: 'TERNO GP 8D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_9', label: 'TERNO GP 9D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_10', label: 'TERNO GP 10D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_esq', label: 'TERNO GP ESQ', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_esq_4', label: 'TERNO GP ESQ 4D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_esq_5', label: 'TERNO GP ESQ 5D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_esq_6', label: 'TERNO GP ESQ 6D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_esq_7', label: 'TERNO GP ESQ 7D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_esq_8', label: 'TERNO GP ESQ 8D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_esq_9', label: 'TERNO GP ESQ 9D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_esq_10', label: 'TERNO GP ESQ 10D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_meio', label: 'TERNO GP MEIO', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_meio_4', label: 'TERNO GP MEIO 4D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_meio_5', label: 'TERNO GP MEIO 5D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_meio_6', label: 'TERNO GP MEIO 6D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_meio_7', label: 'TERNO GP MEIO 7D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_meio_8', label: 'TERNO GP MEIO 8D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_meio_9', label: 'TERNO GP MEIO 9D', defaultPrizeCents: 180_000 },
  { id: 'terno_gp_meio_10', label: 'TERNO GP MEIO 10D', defaultPrizeCents: 180_000 },
  { id: 'quadra_gp', label: 'QUADRA GP', defaultPrizeCents: 100_000 },
  { id: 'quadra_gp_esq', label: 'QUADRA GP ESQ', defaultPrizeCents: 100_000 },
  { id: 'quadra_gp_meio', label: 'QUADRA GP MEIO', defaultPrizeCents: 100_000 },
  { id: 'quina_gp_8_5', label: 'QUINA GP 8/5', defaultPrizeCents: 60_000 },
  { id: 'quina_gp_8_5_esq', label: 'QUINA GP 8/5 ESQ', defaultPrizeCents: 60_000 },
  { id: 'quina_gp_8_5_meio', label: 'QUINA GP 8/5 MEIO', defaultPrizeCents: 60_000 },
  { id: 'sena_gp_10_6', label: 'SENA GP 10/6', defaultPrizeCents: 60_000 },
  { id: 'sena_gp_10_6_esq', label: 'SENA GP 10/6 ESQ', defaultPrizeCents: 60_000 },
  { id: 'sena_gp_10_6_meio', label: 'SENA GP 10/6 MEIO', defaultPrizeCents: 60_000 },
  { id: 'palpitao', label: 'PALPITAO', defaultPrizeCents: 80_000 },
  { id: 'passe_vai', label: 'PASSE VAI', defaultPrizeCents: 9_000 },
  { id: 'passe_vai_vem', label: 'PASSE VAI VEM', defaultPrizeCents: 4_500 },
  // Não é aposta: cotação do Milhar Brinde (prêmio = valor do brinde × esta cotação). Nenhuma modalidade de Loterias
  // usa este item.
  { id: 'milhar_brinde', label: 'MILHAR BRINDE!', defaultPrizeCents: 100_000 },
] as const;
export type TraditionalQuoteModality = (typeof TRADITIONAL_QUOTE_MODALITIES)[number]['id'];

/** Sigla da modalidade da Fazendinha na tabela ("FAZENDINHA GP-1"). */
export const FAZENDINHA_MODE_CODES: Record<FazendinhaModeId, string> = { grupo: 'GP', dezena: 'DZ', centena: 'CT' };

/** Código do item da Fazendinha na tabela de pagamentos: "FZG1" = Fazendinha, modalidade (G/D/C) e valor em reais. */
export const fazendinhaQuoteCode = (mode: FazendinhaModeId, stakeCents: number): string =>
  `FZ${FAZENDINHA_MODE_CODES[mode][0]}${stakeCents % 100 === 0 ? stakeCents / 100 : (stakeCents / 100).toFixed(2).replace('.', ',')}`;

/** Valores de aposta da Fazendinha na tabela (R$ 1 a R$ 100). */
export const FAZENDINHA_QUOTE_STAKES_CENTS = FAZENDINHA_STAKES_CENTS;

/** Padrão da Fazendinha: valor × cotação da modalidade (22 / 88 / 880); CT-100 desligado, como na referência. */
export function defaultFazendinhaPrizeCents(mode: FazendinhaModeId, stakeCents: number): number {
  if (mode === 'centena' && stakeCents === 10000) return 0;
  return stakeCents * FAZENDINHA_MODES.find((m) => m.id === mode)!.multiplier;
}

export interface TraditionalQuote {
  modality: TraditionalQuoteModality;
  label: string;
  /** Prêmio para cada R$ 1,00 apostado. 0 = desligada. */
  prizeCents: number;
}

/** Quininha, Seninha e Super15: prêmio para cada R$ 1,00 com N dezenas marcadas (código da tabela, ex.: QUI12). */
export interface CaixaQuote {
  code: CaixaQuoteCode;
  game: CaixaGame;
  /** Dezenas marcadas no volante. */
  size: number;
  /** Como na tabela de pagamentos: "QUININHA 12D". */
  label: string;
  /** Prêmio para cada R$ 1,00 apostado. 0 = esta quantidade não é vendida. */
  prizeCents: number;
}

export interface FazendinhaQuote {
  mode: FazendinhaModeId;
  stakeCents: number;
  /** Prêmio de cada número. 0 = este valor não é oferecido. */
  prizeCents: number;
}

/** GET /v1/quotes: a tabela que vale para o jogador logado (a dele ou a padrão da banca). */
export interface PublicQuotes {
  giftMilhar?: Pick<GiftMilharSettings, 'minPuleCents' | 'stakeCents' | 'placement'>;
  /**
   * Rótulo dos valores da tabela, "centena/1/milhar" (ex.: 800/1/8000): o que sai no pule e no recibo. Não é o nome
   * da tabela no painel (esse fica só no admin).
   */
  tableLabel: string;
  traditional: TraditionalQuote[];
  fazendinha: FazendinhaQuote[];
  caixa: CaixaQuote[];
}

/** Nome de tabela de cotação: 1 a 40 caracteres, sem espaços nas pontas, único na banca (sem diferenciar maiúsculas). */
export const QUOTE_TABLE_NAME_MAX = 40;

/** GET /v1/admin/quote-tables: tabelas da banca (a padrão primeiro, depois por nome). */
export interface AdminQuoteTableSummary {
  fazendinhaSelectable?: boolean;
  id: string;
  name: string;
  /** A padrão vale para toda unidade sem tabela própria. Sempre exatamente uma. */
  isDefault: boolean;
  /** Unidades (jogadores) apontando para esta tabela. Tabela em uso não pode ser excluída. */
  usersCount: number;
  /** ISO 8601. */
  updatedAt: string;
}

/** GET /v1/admin/quote-tables/:id e respostas das alterações: a tabela completa (name = nome no painel; tableLabel = rótulo dos valores). */
export interface AdminQuoteTable extends AdminQuoteTableSummary, PublicQuotes {}

/** POST /v1/admin/quote-tables: nova tabela; com copyFromId, copia os prêmios daquela tabela (senão, os padrões). */
export interface CreateQuoteTableRequest {
  name: string;
  copyFromId?: string | null;
}

/** PATCH /v1/admin/quote-tables/:id: renomeia. */
export interface RenameQuoteTableRequest {
  name: string;
}

/**
 * PUT /v1/admin/quote-tables/:id/tradicional: só os itens alterados (cada modalidade no máximo uma vez). Parcial de
 * propósito: dois gerentes editando ao mesmo tempo não desfazem a alteração um do outro.
 */
export interface SetTraditionalQuotesRequest {
  quotes: Array<{ modality: TraditionalQuoteModality; prizeCents: number }>;
}

/** PUT /v1/admin/quote-tables/:id/fazendinha: só os itens alterados (cada modalidade × valor no máximo uma vez). */
export interface SetFazendinhaQuotesRequest {
  quotes: Array<{ mode: FazendinhaModeId; stakeCents: number; prizeCents: number }>;
}

/** PUT /v1/admin/quote-tables/:id/caixa: só os códigos alterados (Quininha, Seninha e Super15; cada um no máximo uma vez). */
export interface SetCaixaQuotesRequest {
  quotes: Array<{ code: CaixaQuoteCode; prizeCents: number }>;
}

/** "800/1/8000": cotação da centena / R$ 1 / cotação da milhar (em reais, sem centavos quando inteiro). */
export function quoteTableLabel(traditional: Array<Pick<TraditionalQuote, 'modality' | 'prizeCents'>>): string {
  const value = (id: string) => {
    const cents = traditional.find((q) => q.modality === id)?.prizeCents ?? 0;
    return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace('.', ',');
  };
  return `${value('centena')}/1/${value('milhar')}`;
}

/** Tabela com os prêmios padrão (nada salvo pela banca); o nome é o rótulo dos valores (800/1/8000). */
export function defaultQuotes(): PublicQuotes {
  const traditional = TRADITIONAL_QUOTE_MODALITIES.map((m) => ({
    modality: m.id,
    label: m.label,
    prizeCents: m.defaultPrizeCents,
  }));
  const fazendinha = FAZENDINHA_MODES.flatMap((mode) =>
    FAZENDINHA_QUOTE_STAKES_CENTS.map((stakeCents) => ({
      mode: mode.id,
      stakeCents,
      prizeCents: defaultFazendinhaPrizeCents(mode.id, stakeCents),
    })),
  );
  const caixa = CAIXA_QUOTE_CODES.map((q) => ({
    code: q.code,
    game: q.game,
    size: q.size,
    label: q.label,
    prizeCents: q.defaultPrizeCents,
  }));
  return { tableLabel: quoteTableLabel(traditional), traditional, fazendinha, caixa };
}

/** Prêmio de um número da Fazendinha na tabela (0 = valor não oferecido). */
export const fazendinhaPrizeFrom = (
  quotes: Pick<PublicQuotes, 'fazendinha'>,
  mode: FazendinhaModeId,
  stakeCents: number,
) => quotes.fazendinha.find((q) => q.mode === mode && q.stakeCents === stakeCents)?.prizeCents ?? 0;
