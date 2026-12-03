import {
  ADMIN_PRIZE_FILTER_MAX_CENTS,
  ADMIN_PRIZE_STATUS_FILTERS,
  ADMIN_PRIZES_MAX_DAYS,
  AUDIT_ACTIONS,
  AUDIT_PERIODS,
  CAIXA_CONTEST_MAX,
  CAIXA_GAMES,
  CAIXA_QUOTE_CODES,
  type CaixaQuoteCode,
  casinoClosingMonths,
  dayOffsetOf,
  DRAW_MAX_DAY_OFFSET,
  GENERAL_REPORT_SORTS,
  GENERAL_REPORT_TYPES,
  OPERATION_SUMMARY_MAX_DAYS,
  FAZENDINHA_MODE_IDS,
  FAZENDINHA_STAKES_CENTS,
  GIFT_MILHAR_LIMITS,
  GIFT_MILHAR_PLACEMENTS,
  MAX_QUOTE_PRIZE_CENTS,
  LOTTERY_MODALITIES,
  QUOTE_TABLE_NAME_MAX,
  TRADITIONAL_QUOTE_MODALITIES,
  type TraditionalQuoteModality,
  MAX_COMMISSION_BPS,
  MAX_DAILY_LIMIT_CENTS,
  MAX_WALLET_CREDIT_CENTS,
  MIN_CASINO_COMMISSION_BPS,
  MIN_COMMISSION_BPS,
  MOVEMENT_NO_REGION,
  MOVEMENT_REPORT_MODES,
  MOVEMENT_REPORT_SORTS,
  parseAdminRegion,
  USER_STATUSES,
  WALLET_CREDIT_BUCKETS,
  WALLET_DEBIT_BUCKETS,
} from '@sysjb/contracts';
import { z } from 'zod';

const adminRegionSchema = z.string({ error: 'Região inválida.' }).transform((value, ctx) => {
  const region = parseAdminRegion(value);
  if (region !== null) return region;
  ctx.addIssue({ code: 'custom', message: 'Região inválida.' });
  return z.NEVER;
});

export const createRegionSchema = z.strictObject({ name: adminRegionSchema });
export type CreateRegionInput = z.output<typeof createRegionSchema>;

export const regionFilterSchema = z
  .union([z.literal(MOVEMENT_NO_REGION), adminRegionSchema], { error: 'Região inválida.' })
  .optional();

/** Login do operador por e-mail, senha e TOTP. Mensagens genéricas: a credencial é decidida no serviço. */
export const operatorLoginSchema = z.strictObject({
  email: z
    .string({ error: 'Informe o e-mail.' })
    .trim()
    .toLowerCase()
    .min(1, 'Informe o e-mail.')
    .max(254, 'E-mail inválido.'),
  password: z.string({ error: 'Informe a senha.' }).min(1, 'Informe a senha.').max(128, 'Senha inválida.'),
  // Missing/invalid codes use the same authentication failure as a wrong password.
  otp: z.string().max(128).optional(),
});

export const operatorTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Query da lista: página (padrão 1), tamanho (padrão 20, máx. 100), busca, status e promotor. Chaves desconhecidas são rejeitadas. */
export const listUsersQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z
    .string()
    .trim()
    .max(100, 'Busca muito longa.')
    .optional()
    .transform((value) => value || undefined),
  status: z.enum(USER_STATUSES).optional(),
  region: regionFilterSchema,
  userId: z.uuid({ error: 'userId deve ser um UUID.' }).optional(),
  promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
});

/** Lista de promotores (e de jogadores de um promotor): paginação e, na lista de promotores, busca. */
export const listPromotersQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z
    .string()
    .trim()
    .max(100, 'Busca muito longa.')
    .optional()
    .transform((value) => value || undefined),
});

export const referralsQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** Comissão em centésimos de %: inteiro de 1 a 10000 (nunca ponto flutuante). */
export const setPromoterSchema = z.strictObject({
  commissionBps: z
    .number({ error: 'Informe a comissão.' })
    .int('A comissão deve ser um inteiro (centésimos de %).')
    .min(MIN_COMMISSION_BPS, 'A comissão mínima é 0,01%.')
    .max(MAX_COMMISSION_BPS, 'A comissão máxima é 100%.'),
  casinoCommissionBps: z
    .number({ error: 'Informe a comissão de cassino.' })
    .int('A comissão de cassino deve ser um inteiro (centésimos de %).')
    .min(MIN_CASINO_COMMISSION_BPS, 'A comissão de cassino não pode ser negativa.')
    .max(MAX_COMMISSION_BPS, 'A comissão de cassino máxima é 100%.')
    .optional(),
});

export const setUserStatusSchema = z.strictObject({ status: z.enum(USER_STATUSES) });

/**
 * Configurações da unidade: só os campos enviados mudam (pelo menos um). Ligar o limite diário sem limite gravado é
 * conferido no serviço (depende do que já está gravado).
 */
export const updateUnitSettingsSchema = z
  .strictObject({
    region: adminRegionSchema.nullable().optional(),
    unitCommissionBps: z
      .number({ error: 'Informe a comissão da unidade.' })
      .int('A comissão deve ser um inteiro (centésimos de %).')
      .min(0, 'A comissão não pode ser negativa.')
      .max(MAX_COMMISSION_BPS, 'A comissão máxima é 100%.')
      .optional(),
    quoteTableId: z.uuid({ error: 'Tabela de cotação inválida.' }).nullable().optional(),
    giftMilharEnabled: z.boolean({ error: 'Valor inválido.' }).optional(),
    retainPrizes: z.boolean({ error: 'Valor inválido.' }).optional(),
    dailyLimitEnabled: z.boolean({ error: 'Valor inválido.' }).optional(),
    disabledDrawIds: z
      .array(z.uuid({ error: 'Extração inválida.' }))
      .max(1000)
      .optional(),
    fazendinhaEnabled: z.boolean().optional(),
    casinoEnabled: z.boolean().optional(),
    collectorId: z.uuid().nullable().optional(),
    collectorCommissionBps: z.number().int().min(0).max(MAX_COMMISSION_BPS).nullable().optional(),
    collectorCommissionBase: z.enum(['gross', 'net']).optional(),
    fazendinhaCollectorCommissionBps: z.number().int().min(0).max(MAX_COMMISSION_BPS).nullable().optional(),
    unitModalityCommissionBps: z
      .record(
        z.string().refine((id) => LOTTERY_MODALITIES.some((modality) => modality.id === id), 'Modalidade inválida.'),
        z.number().int().min(0).max(MAX_COMMISSION_BPS),
      )
      .optional(),
    dailyLimitCents: z
      .number({ error: 'Informe o limite diário.' })
      .int('O limite deve ser em centavos.')
      .min(1, 'O limite diário deve ser maior que zero.')
      .max(MAX_DAILY_LIMIT_CENTS, 'O limite diário máximo é R$ 1.000.000,00.')
      .nullable()
      .optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Informe pelo menos uma configuração.',
  });

/** Crédito de carteira pelo painel: bolsa, valor em centavos (até R$ 100.000,00), motivo e chave anti-repetição. */
export const walletCreditSchema = z.strictObject({
  idempotencyKey: z.uuid({ error: 'Chave inválida.' }),
  bucket: z.enum(WALLET_CREDIT_BUCKETS, { error: 'Escolha saldo, bônus ou games.' }),
  amountCents: z
    .number({ error: 'Informe o valor.' })
    .int('Valor em centavos.')
    .min(1, 'Informe um valor maior que zero.')
    .max(MAX_WALLET_CREDIT_CENTS, 'O valor máximo por crédito é R$ 100.000,00.'),
  note: z
    .string({ error: 'Informe o motivo.' })
    .trim()
    .min(3, 'Informe o motivo (3 a 200 caracteres).')
    .max(200, 'Motivo muito longo.'),
});

/** Débito de carteira pelo painel: bolsa de dinheiro, valor em centavos (até R$ 100.000,00), motivo e chave. */
export const walletDebitSchema = z.strictObject({
  idempotencyKey: z.uuid({ error: 'Chave inválida.' }),
  bucket: z.enum(WALLET_DEBIT_BUCKETS, { error: 'Escolha uma carteira válida para o débito.' }),
  amountCents: z
    .number({ error: 'Informe o valor.' })
    .int('Valor em centavos.')
    .min(1, 'Informe um valor maior que zero.')
    .max(MAX_WALLET_CREDIT_CENTS, 'O valor máximo por débito é R$ 100.000,00.'),
  note: z
    .string({ error: 'Informe o motivo.' })
    .trim()
    .min(3, 'Informe o motivo (3 a 200 caracteres).')
    .max(200, 'Motivo muito longo.'),
});

/** % do "Indique e ganhe": inteiro de 0 (desligado) a 10000 (100%), em centésimos de %. */
export const setCommissionSettingsSchema = z.strictObject({
  referralCommissionBps: z
    .number({ error: 'Informe o percentual.' })
    .int('O percentual deve ser um inteiro (centésimos de %).')
    .min(0, 'O percentual mínimo é 0%.')
    .max(MAX_COMMISSION_BPS, 'O percentual máximo é 100%.'),
});

const prizeCents = z
  .number({ error: 'Informe o prêmio.' })
  .int('O prêmio deve ser em centavos.')
  .min(0, 'O prêmio não pode ser negativo.')
  .max(MAX_QUOTE_PRIZE_CENTS, 'O prêmio máximo é R$ 1.000.000,00.');

/** Id da tabela de cotação na URL. */
export const quoteTableIdSchema = z.uuid('Id inválido.');

/** Nome da tabela de cotação: espaços das pontas removidos, 1 a 40 caracteres. A unicidade o serviço confere. */
const quoteTableName = z
  .string({ error: 'Informe o nome da tabela.' })
  .trim()
  .min(1, 'Informe o nome da tabela.')
  .max(QUOTE_TABLE_NAME_MAX, `O nome tem no máximo ${QUOTE_TABLE_NAME_MAX} caracteres.`);

/** Nova tabela de cotação: nome e, opcional, a tabela da banca de onde copiar os prêmios. */
export const createQuoteTableSchema = z.strictObject({
  name: quoteTableName,
  copyFromId: z.uuid('Tabela de origem inválida.').nullish(),
});

/** Renomear tabela de cotação. */
export const renameQuoteTableSchema = z.strictObject({ name: quoteTableName });

/** Itens alterados do Tradicional: ao menos um; o serviço recusa modalidade repetida. */
export const setTraditionalQuotesSchema = z.strictObject({
  quotes: z
    .array(
      z.strictObject({
        modality: z.enum(
          TRADITIONAL_QUOTE_MODALITIES.map((m) => m.id) as [TraditionalQuoteModality, ...TraditionalQuoteModality[]],
        ),
        prizeCents,
      }),
    )
    .min(1, 'Nenhuma alteração.')
    .max(TRADITIONAL_QUOTE_MODALITIES.length),
});

/**
 * Milhar Brinde da banca: a configuração inteira. Mínimo do pule de R$ 0,01 a R$ 100.000,00, brinde de R$ 0,01 a
 * R$ 100,00 (centavos) e uma colocação que vale nos dois jogos.
 */
export const setGiftMilharSchema = z.strictObject({
  enabled: z.boolean({ error: 'Informe se o brinde está ligado.' }),
  minPuleCents: z
    .number({ error: 'Informe o valor mínimo do pule.' })
    .int('O valor deve ser em centavos.')
    .min(1, 'O valor mínimo é R$ 0,01.')
    .max(GIFT_MILHAR_LIMITS.maxMinPuleCents, 'O valor máximo é R$ 100.000,00.'),
  stakeCents: z
    .number({ error: 'Informe o valor do brinde.' })
    .int('O valor deve ser em centavos.')
    .min(1, 'O valor mínimo é R$ 0,01.')
    .max(GIFT_MILHAR_LIMITS.maxStakeCents, 'O valor máximo é R$ 100,00.'),
  placement: z
    .string({ error: 'Informe a colocação.' })
    .refine((v) => GIFT_MILHAR_PLACEMENTS.includes(v), 'Colocação inválida.'),
});
export type SetGiftMilharInput = z.output<typeof setGiftMilharSchema>;

/** Itens alterados da Fazendinha: ao menos um; o serviço recusa item repetido. */
export const setFazendinhaQuotesSchema = z.strictObject({
  quotes: z
    .array(
      z.strictObject({
        mode: z.enum(FAZENDINHA_MODE_IDS),
        stakeCents: z
          .number()
          .int()
          .refine((v) => FAZENDINHA_STAKES_CENTS.includes(v), 'Valor de aposta inválido.'),
        prizeCents,
      }),
    )
    .min(1, 'Nenhuma alteração.')
    .max(FAZENDINHA_MODE_IDS.length * FAZENDINHA_STAKES_CENTS.length),
});

/** Códigos alterados da Quininha, Seninha e Super15: ao menos um; o serviço recusa código repetido. */
export const setCaixaQuotesSchema = z.strictObject({
  quotes: z
    .array(
      z.strictObject({
        code: z.enum(CAIXA_QUOTE_CODES.map((q) => q.code) as [CaixaQuoteCode, ...CaixaQuoteCode[]]),
        prizeCents,
      }),
    )
    .min(1, 'Nenhuma alteração.')
    .max(CAIXA_QUOTE_CODES.length),
});

/** Concurso da Caixa no painel: jogo e número. */
const caixaContestFields = {
  game: z.enum(CAIXA_GAMES, { error: 'Jogo inválido.' }),
  contest: z
    .number({ error: 'Informe o concurso.' })
    .int('Concurso inválido.')
    .min(1, 'Concurso inválido.')
    .max(CAIXA_CONTEST_MAX, 'Concurso inválido.'),
};

/** Resultado lançado à mão: as dezenas (o serviço confere quantidade e faixa do jogo) e a data de apuração. */
export const saveCaixaResultSchema = z.strictObject({
  ...caixaContestFields,
  drawDate: z.iso.date('Data inválida.').refine((v) => v >= '2020-01-01', 'Data inválida.'),
  numbers: z
    .array(z.string().regex(/^\d{2}$/, 'Dezena inválida.'))
    .min(1, 'Informe as dezenas.')
    .max(15),
});
export type SaveCaixaResultInput = z.output<typeof saveCaixaResultSchema>;

/** Cancelamento do concurso: motivo de 3 a 200 caracteres (fica no registro e na auditoria). */
export const cancelCaixaContestSchema = z.strictObject({
  ...caixaContestFields,
  reason: z
    .string({ error: 'Informe o motivo.' })
    .trim()
    .min(3, 'Informe o motivo (3 a 200 caracteres).')
    .max(200, 'Informe o motivo (3 a 200 caracteres).'),
});
export type CancelCaixaContestInput = z.output<typeof cancelCaixaContestSchema>;

/** Mês (fechamento de comissões): YYYY-MM (2000-01 a 2099-12). */
export const commissionMonthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM).');

/** Auditoria: página, tamanho e filtros opcionais por ação, usuário afetado e período. */
export const listAuditQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  action: z.enum(AUDIT_ACTIONS, { error: 'Ação inválida.' }).optional(),
  userId: z.uuid({ error: 'userId deve ser um UUID.' }).optional(),
  period: z.enum(AUDIT_PERIODS, { error: 'Período inválido.' }).optional(),
});

/**
 * Bilhetes: dia ou período da venda em Brasília, paginação e filtros opcionais.
 */
export const listTicketsQuerySchema = z
  .strictObject({
    date: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    region: regionFilterSchema,
    promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
    userId: z.uuid({ error: 'userId deve ser um UUID.' }).optional(),
    drawId: z.uuid({ error: 'drawId deve ser um UUID.' }).optional(),
  })
  .transform(({ date, from, to, ...query }, ctx) => {
    if (date !== undefined) {
      const offset = dayOffsetOf(new Date().toISOString(), date);
      if (from !== undefined || to !== undefined || offset === null || offset > 0 || date < '2000-01-01') {
        ctx.addIssue({ code: 'custom', path: ['date'], message: 'Data inválida ou futura.' });
        return z.NEVER;
      }
      return { ...query, from: date, to: date };
    }
    if (from === undefined || to === undefined) {
      ctx.addIssue({ code: 'custom', path: ['from'], message: 'Informe o início e o fim do período.' });
      return z.NEVER;
    }
    checkPeriod({ from, to }, ctx, OPERATION_SUMMARY_MAX_DAYS);
    return { ...query, from, to };
  });

const prizeFilterCents = z.coerce
  .number({ error: 'Valor de prêmio inválido.' })
  .int('Valor de prêmio inválido.')
  .min(0, 'Valor de prêmio inválido.')
  .max(ADMIN_PRIZE_FILTER_MAX_CENTS, 'Valor de prêmio alto demais.');

/** Pules premiadas: período pela data do jogo (até hoje, no máximo ADMIN_PRIZES_MAX_DAYS dias) e faixa de prêmio. */
export const listPrizesQuerySchema = z
  .strictObject({
    from: z.string({ error: 'Informe o início do período.' }),
    to: z.string({ error: 'Informe o fim do período.' }),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    region: regionFilterSchema,
    promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
    userId: z.uuid({ error: 'userId deve ser um UUID.' }).optional(),
    drawId: z.uuid({ error: 'drawId deve ser um UUID.' }).optional(),
    minPrizeCents: prizeFilterCents.optional(),
    maxPrizeCents: prizeFilterCents.optional(),
    status: z.enum(ADMIN_PRIZE_STATUS_FILTERS, { error: 'Situação inválida.' }).optional(),
  })
  .superRefine((query, ctx) => {
    const now = new Date().toISOString();
    const from = dayOffsetOf(now, query.from);
    const to = dayOffsetOf(now, query.to);
    if (from === null || query.from < '2000-01-01')
      ctx.addIssue({ code: 'custom', path: ['from'], message: 'Data inválida.' });
    if (to === null || to > 0) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Data inválida ou futura.' });
    if (from !== null && to !== null) {
      if (from > to) ctx.addIssue({ code: 'custom', path: ['from'], message: 'O início vem depois do fim.' });
      else if (to - from + 1 > ADMIN_PRIZES_MAX_DAYS) {
        ctx.addIssue({
          code: 'custom',
          path: ['from'],
          message: `Escolha um período de até ${ADMIN_PRIZES_MAX_DAYS} dias.`,
        });
      }
    }
    if (
      query.minPrizeCents !== undefined &&
      query.maxPrizeCents !== undefined &&
      query.minPrizeCents > query.maxPrizeCents
    ) {
      ctx.addIssue({ code: 'custom', path: ['minPrizeCents'], message: 'O prêmio mínimo passa do máximo.' });
    }
  });
export type ListPrizesQuery = z.output<typeof listPrizesQuerySchema>;

/**
 * Período de dias de Brasília: datas reais, início antes do fim, até `maxDays` dias (contando os dois) e fim até hoje
 * (ou até `futureDays` dias à frente, para o que é pela data do jogo).
 */
export function checkPeriod(
  query: { from: string; to: string },
  ctx: z.RefinementCtx,
  maxDays: number,
  futureDays = 0,
): void {
  const now = new Date().toISOString();
  const from = dayOffsetOf(now, query.from);
  const to = dayOffsetOf(now, query.to);
  if (from === null || query.from < '2000-01-01') {
    ctx.addIssue({ code: 'custom', path: ['from'], message: 'Data inválida.' });
  }
  if (to === null || to > futureDays) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'Data inválida ou futura.' });
  }
  if (from !== null && to !== null) {
    if (from > to) ctx.addIssue({ code: 'custom', path: ['from'], message: 'O início vem depois do fim.' });
    else if (to - from + 1 > maxDays) {
      ctx.addIssue({ code: 'custom', path: ['from'], message: `Escolha um período de até ${maxDays} dias.` });
    }
  }
}

/** Resumo da operação: período (até hoje, no máximo OPERATION_SUMMARY_MAX_DAYS dias) e promotor. */
export const operationSummaryQuerySchema = z
  .strictObject({
    from: z.string({ error: 'Informe o início do período.' }),
    to: z.string({ error: 'Informe o fim do período.' }),
    promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
  })
  .superRefine((query, ctx) => checkPeriod(query, ctx, OPERATION_SUMMARY_MAX_DAYS));
export type OperationSummaryQuery = z.output<typeof operationSummaryQuerySchema>;

/** Relatório geral: o mesmo período do resumo da operação, mais paginação, filtros e ordenação. */
export const generalReportQuerySchema = z
  .strictObject({
    from: z.string({ error: 'Informe o início do período.' }),
    to: z.string({ error: 'Informe o fim do período.' }),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
    userId: z.uuid({ error: 'userId deve ser um UUID.' }).optional(),
    type: z.enum(GENERAL_REPORT_TYPES, { error: 'Tipo inválido.' }).optional(),
    sort: z.enum(GENERAL_REPORT_SORTS, { error: 'Ordenação inválida.' }).default('sales'),
    dir: z.enum(['asc', 'desc'], { error: 'Direção inválida.' }).default('desc'),
  })
  .superRefine((query, ctx) => checkPeriod(query, ctx, OPERATION_SUMMARY_MAX_DAYS));

export type GeneralReportQuery = z.output<typeof generalReportQuerySchema>;

/** Movimento geral: o mesmo período do relatório geral, região, modo, paginação e ordenação. */
export const movementReportQuerySchema = z
  .strictObject({
    from: z.string({ error: 'Informe o início do período.' }),
    to: z.string({ error: 'Informe o fim do período.' }),
    region: regionFilterSchema,
    promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
    userId: z.uuid({ error: 'userId deve ser um UUID.' }).optional(),
    mode: z.enum(MOVEMENT_REPORT_MODES, { error: 'Modo inválido.' }).default('synthetic'),
    includeBalances: z
      .literal('true')
      .optional()
      .transform((value) => value === 'true'),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(10),
    sort: z.enum(MOVEMENT_REPORT_SORTS, { error: 'Ordenação inválida.' }).optional(),
    dir: z.enum(['asc', 'desc'], { error: 'Direção inválida.' }).default('desc'),
  })
  .superRefine((query, ctx) => checkPeriod(query, ctx, OPERATION_SUMMARY_MAX_DAYS));
export type MovementReportQuery = z.output<typeof movementReportQuerySchema>;

/** Vendas por extração: período pela data do jogo (até o fim da janela de apostas), promotor e apostador. */
export const salesByDrawQuerySchema = z
  .strictObject({
    from: z.string({ error: 'Informe o início do período.' }),
    to: z.string({ error: 'Informe o fim do período.' }),
    promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
    userId: z.uuid({ error: 'userId deve ser um UUID.' }).optional(),
  })
  .superRefine((query, ctx) => checkPeriod(query, ctx, OPERATION_SUMMARY_MAX_DAYS, DRAW_MAX_DAY_OFFSET));
export type SalesByDrawQuery = z.output<typeof salesByDrawQuerySchema>;

/** Geral cassino: período (até hoje), promotor, apostador e tipo. */
export const casinoGeneralQuerySchema = z
  .strictObject({
    from: z.string({ error: 'Informe o início do período.' }),
    to: z.string({ error: 'Informe o fim do período.' }),
    promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
    userId: z.uuid({ error: 'userId deve ser um UUID.' }).optional(),
    type: z.enum(GENERAL_REPORT_TYPES, { error: 'Tipo inválido.' }).optional(),
  })
  .superRefine((query, ctx) => checkPeriod(query, ctx, OPERATION_SUMMARY_MAX_DAYS));
export type CasinoGeneralQuery = z.output<typeof casinoGeneralQuerySchema>;

/** Fechamento cassino: o mês do detalhamento (opcional), até o mês atual (Brasília). */
export const casinoClosingQuerySchema = z
  .strictObject({ month: commissionMonthSchema.optional() })
  .refine((query) => !query.month || query.month <= casinoClosingMonths(new Date().toISOString()).current, {
    path: ['month'],
    message: 'Mês futuro.',
  });
export type CasinoClosingQuery = z.output<typeof casinoClosingQuerySchema>;

/** Pagamento do fechamento cassino: o mês (só encerrado; o banco confere de novo) e, opcional, um promotor. */
export const casinoClosingPaySchema = z
  .strictObject({
    month: commissionMonthSchema,
    promoterId: z.uuid({ error: 'promoterId deve ser um UUID.' }).optional(),
  })
  .refine((body) => body.month < casinoClosingMonths(new Date().toISOString()).current, {
    path: ['month'],
    message: 'O mês ainda não terminou.',
  });
export type CasinoClosingPayInput = z.output<typeof casinoClosingPaySchema>;

/** Extrato do apostador: período (até hoje) e paginação. */
export const playerStatementQuerySchema = z
  .strictObject({
    from: z.string({ error: 'Informe o início do período.' }),
    to: z.string({ error: 'Informe o fim do período.' }),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .superRefine((query, ctx) => checkPeriod(query, ctx, OPERATION_SUMMARY_MAX_DAYS));
export type PlayerStatementQuery = z.output<typeof playerStatementQuerySchema>;

/** Número do bilhete (pule): inteiro positivo dentro do int do banco. */
export const ticketNumberSchema = z.coerce
  .number({ error: 'Número do bilhete inválido.' })
  .int('Número do bilhete inválido.')
  .min(1, 'Número do bilhete inválido.')
  .max(2_147_483_647, 'Número do bilhete inválido.');

/** Jogo do bilhete no detalhe (cada um tem a sua numeração). */
export const ticketGameSchema = z.enum(['lotteries', 'fazendinha'], { error: 'Jogo inválido.' });

export type OperatorLoginInput = z.output<typeof operatorLoginSchema>;
export type ListUsersQuery = z.output<typeof listUsersQuerySchema>;
export type ListPromotersQuery = z.output<typeof listPromotersQuerySchema>;
export type ReferralsQuery = z.output<typeof referralsQuerySchema>;
export type SetPromoterInput = z.output<typeof setPromoterSchema>;
export type SetUserStatusInput = z.output<typeof setUserStatusSchema>;
export type UpdateUnitSettingsInput = z.output<typeof updateUnitSettingsSchema>;
export type ListAuditQuery = z.output<typeof listAuditQuerySchema>;
export type ListTicketsQuery = z.output<typeof listTicketsQuerySchema>;
export type WalletCreditInput = z.output<typeof walletCreditSchema>;
export type WalletDebitInput = z.output<typeof walletDebitSchema>;
export type SetCommissionSettingsInput = z.output<typeof setCommissionSettingsSchema>;
export type SetTraditionalQuotesInput = z.output<typeof setTraditionalQuotesSchema>;
export type SetFazendinhaQuotesInput = z.output<typeof setFazendinhaQuotesSchema>;
export type SetCaixaQuotesInput = z.output<typeof setCaixaQuotesSchema>;
export type CreateQuoteTableInput = z.output<typeof createQuoteTableSchema>;
export type RenameQuoteTableInput = z.output<typeof renameQuoteTableSchema>;
