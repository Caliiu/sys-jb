'use server';

import { parsePuleKey } from '@/lib/admin/tickets-format';

import {
  type AdminBranding,
  type AdminCaixaOverview,
  type AdminCommissionSettings,
  type AdminDepositListItem,
  type AdminDrawsResponse,
  type AdminGiftMilharSettings,
  type AdminMural,
  type AdminPaymentSettings,
  type AdminQuoteTable,
  type AdminUserDetail,
  type AdminWithdrawalListItem,
  type ApiError,
  BRANDING_LIMITS,
  parseAdminRegion,
  CAIXA_CONTEST_MAX,
  CAIXA_GAMES,
  CAIXA_QUOTE_CODES,
  type CaixaQuoteCode,
  type CancelCaixaContestResponse,
  DEPOSIT_BONUS_LIMITS,
  DRAW_EXCEPTION_KINDS,
  DRAW_GAMES,
  DRAW_LIMITS,
  type DepositBonusSettings,
  FAZENDINHA_MODE_IDS,
  FAZENDINHA_QUOTE_STAKES_CENTS,
  GIFT_MILHAR_LIMITS,
  GIFT_MILHAR_PLACEMENTS,
  HEX_COLOR,
  HOME_BLOCK_IDS,
  type HomeLayout,
  LOGO_IMAGE_TYPES,
  LOTTERY_MODALITIES,
  MAX_COMMISSION_BPS,
  MAX_DAILY_LIMIT_CENTS,
  MAX_QUOTE_PRIZE_CENTS,
  MAX_WALLET_CREDIT_CENTS,
  MURAL_DISPLAY_MODES,
  MURAL_IMAGE_TYPES,
  MURAL_LIMITS,
  type OperatorLoginResponse,
  PAYMENT_CREDENTIAL_PATTERN,
  PAYMENT_GATEWAYS,
  type PaymentGatewayTestResult,
  QUOTE_TABLE_NAME_MAX,
  TRADITIONAL_QUOTE_MODALITIES,
  type TraditionalQuoteModality,
  UNIT_TYPES,
  WALLET_CREDIT_BUCKETS,
  WALLET_DEBIT_BUCKETS,
  WITHDRAWAL_LIMITS,
  type WithdrawalSettings,
  digitsOnly,
  isValidBrPhone,
} from '@sysjb/contracts';
import { headers } from 'next/headers';
import { z } from 'zod';
import { apiRequest } from '@/lib/api-client';
import { adminApi } from '@/lib/admin/admin-api';
import { type AdminActionResult, type AdminFailure, toAdminFailure } from '@/lib/admin/admin-result';
import { caixaKey, fazendinhaKey, remapQuoteFieldErrors, traditionalKey } from '@/lib/admin/quotes';
import { clearOperatorToken, readOperatorToken, writeOperatorToken } from '@/lib/admin/admin-session';
import { hostnameOnly, isAdminHost, serviceKeyFor } from '@/lib/server-env';
import { invalidateTenantCache } from '@/lib/tenant-cache';

/**
 * Ações do painel. Server action é endpoint público: toda ação confere o formato da entrada e,
 * principalmente, a API valida a sessão do operador e a permissão do perfil a cada chamada.
 * As ações das telas antigas estão em backup/admin/app/admin/actions.ts e voltam conforme as telas forem portadas.
 */

const invalidInput: AdminFailure = { ok: false, code: 'VALIDATION_ERROR', message: 'Dados inválidos.' };
const sessionEnded: AdminFailure = {
  ok: false,
  code: 'SESSION_INVALID',
  message: 'Sessão encerrada. Entre novamente.',
};
const unavailable: AdminFailure = {
  ok: false,
  code: 'TENANT_NOT_FOUND',
  message: 'Painel indisponível neste endereço.',
};

/** Só o host do painel (admin.<domínio>) aceita estas ações; a banca do operador vem da sessão dele. */
async function currentHost(): Promise<string | null> {
  const hostname = hostnameOnly((await headers()).get('host'));
  return hostname && isAdminHost(hostname) && serviceKeyFor(hostname) ? hostname : null;
}

/** Host do painel + token do operador (cookie HttpOnly), ou a falha pronta para devolver. */
async function operatorCaller(): Promise<{ hostname: string; token: string } | AdminFailure> {
  const hostname = await currentHost();
  if (!hostname) return unavailable;
  const token = await readOperatorToken();
  return token ? { hostname, token } : sessionEnded;
}

const isFailure = (value: object): value is AdminFailure => 'ok' in value;

const loginSchema = z.strictObject({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
  otp: z.string().regex(/^\d{6}$/),
});

/** O token fica só no cookie HttpOnly; o navegador não o recebe. */
export async function adminLoginAction(input: unknown): Promise<AdminActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return invalidInput;
  const hostname = await currentHost();
  if (!hostname) return unavailable;

  const res = await apiRequest<OperatorLoginResponse>(hostname, 'POST', '/v1/admin/auth/login', parsed.data);
  if (!res.ok) return toAdminFailure(res.status, res.error);
  await writeOperatorToken(res.data.token, res.data.expiresAt);
  return { ok: true, data: null };
}

export async function adminLogoutAction(): Promise<void> {
  const hostname = await currentHost();
  const token = await readOperatorToken();
  if (hostname && token) {
    await apiRequest<null>(hostname, 'POST', '/v1/admin/auth/logout', {}, { operatorToken: token });
  }
  await clearOperatorToken();
}

/** Apostador nas opções dos filtros (ex.: Pules Registradas). */
export interface PlayerOption {
  id: string;
  displayId: number;
  name: string;
}

const PLAYER_SEARCH_RESULTS = 10;
const playerSearchSchema = z.string().trim().min(2).max(100);

/** Busca de apostadores para os filtros (nome, CPF, telefone ou ID): as primeiras correspondências. */
export async function searchPlayersAction(search: unknown): Promise<AdminActionResult<PlayerOption[]>> {
  const term = playerSearchSchema.safeParse(search);
  if (!term.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.listUsers(caller, {
    page: 1,
    pageSize: PLAYER_SEARCH_RESULTS,
    search: term.data,
    status: '',
    promoterId: '',
  });
  return res.ok
    ? { ok: true, data: res.data.items.map(({ id, displayId, name }) => ({ id, displayId, name })) }
    : toAdminFailure(res.status, res.error);
}

// ---------------------------------------------------------------------------
// Unidades: a API confere a permissão (`units.manage`, `quotes.manage`) e as regras; aqui, só o formato.
// ---------------------------------------------------------------------------

const unitIdSchema = z.uuid();
const unitSettingsSchema = z
  .strictObject({
    region: z
      .string()
      .transform((value, ctx) => {
        if (!value.trim()) return null;
        const region = parseAdminRegion(value);
        if (region === null) {
          ctx.addIssue({ code: 'custom', message: 'Informe um nome de região válido.' });
          return z.NEVER;
        }
        return region;
      })
      .nullable()
      .optional(),
    unitCommissionBps: z.number().int().min(0).max(MAX_COMMISSION_BPS).optional(),
    quoteTableId: z.uuid().nullable().optional(),
    giftMilharEnabled: z.boolean().optional(),
    retainPrizes: z.boolean().optional(),
    dailyLimitEnabled: z.boolean().optional(),
    dailyLimitCents: z.number().int().min(1).max(MAX_DAILY_LIMIT_CENTS).nullable().optional(),
    disabledDrawIds: z.array(z.uuid()).max(1000).optional(),
    fazendinhaEnabled: z.boolean().optional(),
    casinoEnabled: z.boolean().optional(),
    collectorId: z.uuid().nullable().optional(),
    collectorCommissionBps: z.number().int().min(0).max(MAX_COMMISSION_BPS).nullable().optional(),
    collectorCommissionBase: z.enum(['gross', 'net']).optional(),
    fazendinhaCollectorCommissionBps: z.number().int().min(0).max(MAX_COMMISSION_BPS).nullable().optional(),
    unitModalityCommissionBps: z
      .record(
        z.string().refine((id) => LOTTERY_MODALITIES.some((modality) => modality.id === id)),
        z.number().int().min(0).max(MAX_COMMISSION_BPS),
      )
      .optional(),
  })
  .refine((body) => Object.keys(body).length > 0);

/** Configurações da unidade: só os campos enviados mudam. Devolve o detalhe atualizado. */
export async function updateUnitSettingsAction(
  id: unknown,
  input: unknown,
): Promise<AdminActionResult<AdminUserDetail>> {
  const unitId = unitIdSchema.safeParse(id);
  const body = unitSettingsSchema.safeParse(input);
  if (!unitId.success || !body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.updateUnitSettings(caller, unitId.data, body.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

const walletNoteSchema = z.string().trim().min(3).max(200);

export async function loadTicketDetailAction(key: unknown) {
  const ticket = typeof key === 'string' ? parsePuleKey(key) : null;
  if (!ticket) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;
  const res = await adminApi.getTicket(caller, ticket.game, ticket.number);
  return res.ok ? { ok: true as const, data: res.data } : toAdminFailure(res.status, res.error);
}

const unitProfileSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(150).optional(),
    phone: z.string().trim().min(1).max(30).optional(),
    unitNotes: z.string().trim().max(1000).nullable().optional(),
    unitType: z.enum(UNIT_TYPES).optional(),
    webAccessEnabled: z.boolean().optional(),
    password: z.string().min(1).max(256).optional(),
  })
  .refine((body) => Object.keys(body).length > 0);

export async function updateUnitProfileAction(
  id: unknown,
  input: unknown,
): Promise<AdminActionResult<AdminUserDetail>> {
  const unitId = unitIdSchema.safeParse(id);
  const body = unitProfileSchema.safeParse(input);
  if (!unitId.success || !body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;
  const res = await adminApi.updateUser(caller, unitId.data, body.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

export async function setUnitStatusAction(id: unknown, status: unknown): Promise<AdminActionResult<AdminUserDetail>> {
  const unitId = unitIdSchema.safeParse(id);
  if (!unitId.success || (status !== 'ACTIVE' && status !== 'BLOCKED')) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;
  const res = await adminApi.setUserStatus(caller, unitId.data, status);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

export async function createRegionAction(input: unknown): Promise<AdminActionResult<{ name: string }>> {
  const name = typeof input === 'string' ? parseAdminRegion(input) : null;
  if (!name) return { ok: false, code: 'VALIDATION_ERROR', message: 'Informe um nome de região válido.' };
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;
  const res = await adminApi.createRegion(caller, name);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}
const walletCreditSchema = z.strictObject({
  idempotencyKey: z.uuid(),
  bucket: z.enum(WALLET_CREDIT_BUCKETS),
  amountCents: z.number().int().min(1).max(MAX_WALLET_CREDIT_CENTS),
  note: walletNoteSchema,
});
const walletDebitSchema = walletCreditSchema.extend({ bucket: z.enum(WALLET_DEBIT_BUCKETS) });

/**
 * Crédito manual na carteira da unidade (`wallet.adjust`, conferida pela API). A chave vem da tela, uma por
 * lançamento: reenviar a mesma (ex.: após falha de rede) nunca credita duas vezes.
 */
export async function creditWalletAction(id: unknown, input: unknown): Promise<AdminActionResult<AdminUserDetail>> {
  const unitId = unitIdSchema.safeParse(id);
  const body = walletCreditSchema.safeParse(input);
  if (!unitId.success || !body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.creditWallet(caller, unitId.data, body.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

/**
 * Débito manual (saldo, prêmios ou games), com a mesma chave por lançamento do crédito. Sem saldo na bolsa, a API
 * responde INSUFFICIENT_FUNDS (a bolsa nunca fica negativa).
 */
export async function debitWalletAction(id: unknown, input: unknown): Promise<AdminActionResult<AdminUserDetail>> {
  const unitId = unitIdSchema.safeParse(id);
  const body = walletDebitSchema.safeParse(input);
  if (!unitId.success || !body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.debitWallet(caller, unitId.data, body.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

const giftMilharSchema = z.strictObject({
  enabled: z.boolean(),
  minPuleCents: z.number().int().min(1).max(GIFT_MILHAR_LIMITS.maxMinPuleCents),
  stakeCents: z.number().int().min(1).max(GIFT_MILHAR_LIMITS.maxStakeCents),
  placement: z.string().refine((placement) => GIFT_MILHAR_PLACEMENTS.includes(placement)),
});

/** Milhar Brinde da banca (vale para as unidades com o brinde ligado). */
export async function saveGiftMilharSettingsAction(
  input: unknown,
): Promise<AdminActionResult<AdminGiftMilharSettings>> {
  const body = giftMilharSchema.safeParse(input);
  if (!body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.saveGiftMilharSettings(caller, body.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

// ---------------------------------------------------------------------------
// Bônus de recarga: a API confere `commissions.manage`, os limites e audita.
// ---------------------------------------------------------------------------

/** Uma regra: ativa exige % e teto maiores que zero (pausada guarda os valores, até zerados). */
const depositBonusRuleSchema = z
  .strictObject({
    enabled: z.boolean(),
    bps: z.number().int().min(0).max(DEPOSIT_BONUS_LIMITS.maxBps),
    maxCents: z.number().int().min(0).max(DEPOSIT_BONUS_LIMITS.maxCapCents),
  })
  .refine((rule) => !rule.enabled || (rule.bps > 0 && rule.maxCents > 0));
const depositBonusSettingsSchema = z.strictObject({
  minDepositCents: z
    .number()
    .int()
    .min(DEPOSIT_BONUS_LIMITS.minDepositMinCents)
    .max(DEPOSIT_BONUS_LIMITS.minDepositMaxCents),
  firstDeposit: depositBonusRuleSchema,
  daily: depositBonusRuleSchema,
  federal: depositBonusRuleSchema,
});

/** Configurações da Operação > Bônus: as 3 regras e a recarga mínima, de uma vez. */
export async function saveDepositBonusSettingsAction(input: unknown): Promise<AdminActionResult<DepositBonusSettings>> {
  const parsed = depositBonusSettingsSchema.safeParse(input);
  if (!parsed.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.saveDepositBonusSettings(caller, parsed.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

// ---------------------------------------------------------------------------
// Loterias (sorteios): só o formato aqui; horários, dias, travas de pules vendidas e permissão (`draws.manage`) são da
// API, que também audita.
// ---------------------------------------------------------------------------

const drawIdSchema = z.uuid();
const drawTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const saveDrawSchema = z.strictObject({
  group: z.string().trim().min(1).max(DRAW_LIMITS.groupMax),
  name: z.string().trim().min(1).max(DRAW_LIMITS.nameMax),
  code: z.string().trim().max(DRAW_LIMITS.codeMax),
  drawTime: drawTimeSchema,
  closesAt: drawTimeSchema,
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  games: z.array(z.enum(DRAW_GAMES)).min(1).max(DRAW_GAMES.length),
  result: z.strictObject({ lottery: z.string().max(10), extraction: z.number().int() }).nullable(),
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(DRAW_LIMITS.sortOrderMax),
});
const drawExceptionSchema = z.strictObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  drawId: drawIdSchema.nullable(),
  kind: z.enum(DRAW_EXCEPTION_KINDS),
  note: z.string().trim().max(DRAW_LIMITS.noteMax).optional(),
});

/** Falha da API nas loterias: o 404 aqui é da loteria ou da exceção (a mensagem padrão fala de usuário). */
function drawFailure(status: number, error: ApiError): AdminFailure {
  const failure = toAdminFailure(status, error);
  return failure.code === 'NOT_FOUND' ? { ...failure, message: 'Loteria ou exceção não encontrada.' } : failure;
}

/** Cadastra (sem id) ou altera uma loteria. Com pules vendidas, a API recusa trocar nome/hora (DRAW_HAS_BETS). */
export async function saveDrawAction(id: unknown, input: unknown): Promise<AdminActionResult<AdminDrawsResponse>> {
  const drawId = id === null ? null : drawIdSchema.safeParse(id);
  const body = saveDrawSchema.safeParse(input);
  if ((drawId && !drawId.success) || !body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = drawId
    ? await adminApi.updateDraw(caller, drawId.data!, body.data)
    : await adminApi.createDraw(caller, body.data);
  return res.ok ? { ok: true, data: res.data } : drawFailure(res.status, res.error);
}

const caixaContestFields = {
  game: z.enum(CAIXA_GAMES),
  contest: z.number().int().min(1).max(CAIXA_CONTEST_MAX),
};

const caixaResultSchema = z.strictObject({
  ...caixaContestFields,
  drawDate: z.iso.date(),
  numbers: z
    .array(z.string().regex(/^\d{2}$/))
    .min(1)
    .max(15),
});

const caixaCancelSchema = z.strictObject({
  ...caixaContestFields,
  reason: z.string().trim().min(3).max(200),
});

/**
 * Resultado de concurso da Caixa lançado à mão (as APIs falharam): só vale para esta banca, até o oficial chegar. A API
 * confere a permissão (`draws.manage`), o perfil de Gerente, as dezenas e o concurso, e audita.
 */
export async function saveCaixaResultAction(input: unknown): Promise<AdminActionResult<AdminCaixaOverview>> {
  const body = caixaResultSchema.safeParse(input);
  if (!body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.saveCaixaResult(caller, body.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

/** Concurso da Caixa cancelado de vez: devolve as apostas dos pules dele na banca (Gerente; auditado pela API). */
export async function cancelCaixaContestAction(input: unknown): Promise<AdminActionResult<CancelCaixaContestResponse>> {
  const body = caixaCancelSchema.safeParse(input);
  if (!body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.cancelCaixaContest(caller, body.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

/** Busca agora na Caixa (sem esperar a rodada automática). */
export async function syncCaixaAction(): Promise<AdminActionResult<AdminCaixaOverview>> {
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.syncCaixa(caller);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

/** Exclui a loteria; recusada (DRAW_HAS_BETS) se já houve pule vendida com o nome e a hora dela. */
export async function deleteDrawAction(id: unknown): Promise<AdminActionResult<AdminDrawsResponse>> {
  const drawId = drawIdSchema.safeParse(id);
  if (!drawId.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.deleteDraw(caller, drawId.data);
  return res.ok ? { ok: true, data: res.data } : drawFailure(res.status, res.error);
}

/** Exceção de data: "Sem sorteio" (de uma loteria ou de todas) ou "Sorteio extra" (de uma loteria). */
export async function createDrawExceptionAction(input: unknown): Promise<AdminActionResult<AdminDrawsResponse>> {
  const body = drawExceptionSchema.safeParse(input);
  if (!body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const { note, ...rest } = body.data;
  const res = await adminApi.createDrawException(caller, { ...rest, ...(note ? { note } : {}) });
  return res.ok ? { ok: true, data: res.data } : drawFailure(res.status, res.error);
}

export async function deleteDrawExceptionAction(id: unknown): Promise<AdminActionResult<AdminDrawsResponse>> {
  const exceptionId = drawIdSchema.safeParse(id);
  if (!exceptionId.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.deleteDrawException(caller, exceptionId.data);
  return res.ok ? { ok: true, data: res.data } : drawFailure(res.status, res.error);
}

// ---------------------------------------------------------------------------
// Mural: só o formato aqui; datas reais, o conteúdo da imagem (formato pelos bytes e tamanho) e a permissão
// (`murals.manage`) são da API, que também audita.
// ---------------------------------------------------------------------------

const muralIdSchema = z.uuid();
const muralDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
const saveMuralSchema = z
  .strictObject({
    id: muralIdSchema.optional(),
    name: z
      .string()
      .trim()
      .min(1, 'Informe o nome.')
      .max(MURAL_LIMITS.nameMax, `No máximo ${MURAL_LIMITS.nameMax} caracteres.`),
    startsOn: muralDateSchema,
    endsOn: muralDateSchema,
    displayMode: z.enum(MURAL_DISPLAY_MODES),
  })
  .refine((input) => input.endsOn >= input.startsOn, {
    path: ['endsOn'],
    message: 'A data final deve ser igual ou depois da inicial.',
  });

const muralFieldFailure = (fieldErrors: Record<string, string>): AdminFailure => ({
  ok: false,
  code: 'VALIDATION_ERROR',
  message: 'Corrija os campos destacados.',
  fieldErrors,
});

function muralFailure(status: number, error: ApiError): AdminFailure {
  const failure = toAdminFailure(status, error);
  return failure.code === 'NOT_FOUND' ? { ...failure, message: 'Mural não encontrado. Atualize a página.' } : failure;
}

/**
 * Cadastra (sem id) ou altera um mural. Vem como FormData por causa da imagem (campo `image`, obrigatório no cadastro e
 * opcional na alteração: sem ela, mantém a atual). Vai para a API em base64; a API confere o formato pelos bytes.
 */
export async function saveMuralAction(form: unknown): Promise<AdminActionResult<AdminMural[]>> {
  if (!(form instanceof FormData)) return invalidInput;
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === 'string' ? value : undefined;
  };
  const id = text('id');
  const parsed = saveMuralSchema.safeParse({
    ...(id ? { id } : {}),
    name: text('name'),
    startsOn: text('startsOn'),
    endsOn: text('endsOn'),
    displayMode: text('displayMode'),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? '');
      if (!['name', 'startsOn', 'endsOn'].includes(field)) return invalidInput;
      fieldErrors[field] ??= issue.message;
    }
    return muralFieldFailure(fieldErrors);
  }

  const file = form.get('image');
  if (file !== null && !(file instanceof File)) return invalidInput;
  let image: string | undefined;
  if (file && file.size > 0) {
    if (file.size > MURAL_LIMITS.imageMaxBytes) return muralFieldFailure({ image: 'Imagem acima de 3 MB.' });
    // Tipo vazio (alguns navegadores): fica para a API, que confere pelos bytes.
    if (file.type && !(MURAL_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      return muralFieldFailure({ image: 'Use uma imagem PNG, JPG ou WebP.' });
    }
    image = Buffer.from(await file.arrayBuffer()).toString('base64');
  }
  if (!parsed.data.id && !image) return muralFieldFailure({ image: 'Envie a imagem do mural.' });

  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const { id: muralId, ...mural } = parsed.data;
  const body = { ...mural, ...(image ? { image } : {}) };
  const res = muralId ? await adminApi.updateMural(caller, muralId, body) : await adminApi.createMural(caller, body);
  return res.ok ? { ok: true, data: res.data } : muralFailure(res.status, res.error);
}

/** Exclui o mural: sai do app na hora e o registro de quem já viu é apagado. */
export async function deleteMuralAction(id: unknown): Promise<AdminActionResult<AdminMural[]>> {
  const muralId = muralIdSchema.safeParse(id);
  if (!muralId.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.deleteMural(caller, muralId.data);
  return res.ok ? { ok: true, data: res.data } : muralFailure(res.status, res.error);
}

// ---------------------------------------------------------------------------
// Personalização: identidade visual e cards do início (`branding.manage`) e o "Indique e ganhe"
// (`commissions.manage`). A API confere a permissão, o conteúdo da logo e audita.
// ---------------------------------------------------------------------------

const hexColorSchema = (label: string) =>
  z
    .string()
    .regex(HEX_COLOR, `${label}: use o formato #RRGGBB.`)
    .transform((value) => value.toUpperCase());

const saveBrandingSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(BRANDING_LIMITS.nameMin, `No mínimo ${BRANDING_LIMITS.nameMin} caracteres.`)
    .max(BRANDING_LIMITS.nameMax, `No máximo ${BRANDING_LIMITS.nameMax} caracteres.`),
  primaryColor: hexColorSchema('Cor principal'),
  buttonColor: z.union([z.literal('').transform(() => null), hexColorSchema('Cor dos botões')]).optional(),
  secondaryColor: hexColorSchema('Cor secundária'),
  inviteBarText: z
    .string()
    .trim()
    .min(1, 'Informe o texto da barra.')
    .max(BRANDING_LIMITS.inviteBarMax, `No máximo ${BRANDING_LIMITS.inviteBarMax} caracteres.`),
  inviteBarEnabled: z.enum(['0', '1']).transform((value) => value === '1'),
  // Com ou sem máscara; vazio = sem número (remove).
  supportPhone: z
    .string()
    .max(32, 'Telefone inválido.')
    .regex(/^[\d\s().-]*$/, 'Use só números.')
    .transform((value) => digitsOnly(value) || null)
    .refine((value) => value === null || isValidBrPhone(value), 'Informe DDD + número (10 ou 11 dígitos).'),
});

const BRANDING_TEXT_FIELDS = ['name', 'primaryColor', 'secondaryColor', 'buttonColor', 'inviteBarText', 'supportPhone'];

const brandingFieldFailure = (fieldErrors: Record<string, string>): AdminFailure => ({
  ok: false,
  code: 'VALIDATION_ERROR',
  message: 'Corrija os campos destacados.',
  fieldErrors,
});

/**
 * Altera a identidade visual da banca do operador. Vem como FormData por causa da logo (campo `logo`, opcional:
 * sem ela, mantém a atual; `removeLogo=1` volta à logo padrão). A logo vai para a API em base64.
 */
export async function saveBrandingAction(form: unknown): Promise<AdminActionResult<AdminBranding>> {
  if (!(form instanceof FormData)) return invalidInput;
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === 'string' ? value : undefined;
  };
  const parsed = saveBrandingSchema.safeParse({
    name: text('name'),
    primaryColor: text('primaryColor'),
    buttonColor: text('buttonColor'),
    secondaryColor: text('secondaryColor'),
    inviteBarText: text('inviteBarText'),
    inviteBarEnabled: text('inviteBarEnabled'),
    supportPhone: text('supportPhone') ?? '',
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? '');
      if (!BRANDING_TEXT_FIELDS.includes(field)) return invalidInput;
      fieldErrors[field] ??= issue.message;
    }
    return brandingFieldFailure(fieldErrors);
  }

  const file = form.get('logo');
  if (file !== null && !(file instanceof File)) return invalidInput;
  let logo: string | null | undefined = text('removeLogo') === '1' ? null : undefined;
  if (file && file.size > 0) {
    if (file.size > BRANDING_LIMITS.logoMaxBytes) return brandingFieldFailure({ logo: 'Logo acima de 3 MB.' });
    // Tipo vazio (alguns navegadores): fica para a API, que confere pelos bytes.
    if (file.type && !(LOGO_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      return brandingFieldFailure({ logo: 'Use uma imagem PNG, JPG ou WebP.' });
    }
    logo = Buffer.from(await file.arrayBuffer()).toString('base64');
  }

  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.saveBranding(caller, { ...parsed.data, ...(logo !== undefined ? { logo } : {}) });
  if (!res.ok) return toAdminFailure(res.status, res.error);
  // O app da banca mostra a identidade nova já na próxima página (os dados da banca ficam alguns segundos em cache).
  invalidateTenantCache();
  return { ok: true, data: res.data };
}

// Só o formato; a API confere que o layout está completo (todos os blocos e os cards de cada um).
const homeLayoutSchema = z.strictObject({
  blocks: z
    .array(
      z.strictObject({
        id: z.enum(HOME_BLOCK_IDS),
        visible: z.boolean(),
        cards: z.array(z.strictObject({ id: z.string().min(1).max(40), visible: z.boolean() })).max(10),
      }),
    )
    .length(HOME_BLOCK_IDS.length),
});

/** Salva a ordem e a visibilidade dos blocos e cards do início do app do jogador. */
export async function saveHomeLayoutAction(input: unknown): Promise<AdminActionResult<HomeLayout>> {
  const parsed = homeLayoutSchema.safeParse(input);
  if (!parsed.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.saveHomeLayout(caller, parsed.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

/** Altera a % do "Indique e ganhe" da banca (0% a 100%, em centésimos de %; 0 desliga). */
export async function setReferralRateAction(bps: unknown): Promise<AdminActionResult<AdminCommissionSettings>> {
  const rate = z.number().int().min(0).max(MAX_COMMISSION_BPS).safeParse(bps);
  if (!rate.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.setCommissionSettings(caller, rate.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

// ---------------------------------------------------------------------------
// Cotações: a API confere `quotes.manage`, a unicidade do nome e as regras (padrão, tabela em uso).
// ---------------------------------------------------------------------------

const quoteTableIdSchema = z.uuid();

export async function setFazendinhaQuoteAccessAction(id: unknown, enabled: unknown): Promise<AdminActionResult<AdminQuoteTable>> {
  const tableId = quoteTableIdSchema.safeParse(id);
  if (!tableId.success || typeof enabled !== 'boolean') return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;
  const res = await adminApi.setFazendinhaQuoteAccess(caller, tableId.data, enabled);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}
const quoteTableNameSchema = z.string().trim().min(1).max(QUOTE_TABLE_NAME_MAX);
const createQuoteTableSchema = z.strictObject({
  name: quoteTableNameSchema,
  copyFromId: z.uuid().nullable().optional(),
});
const renameQuoteTableSchema = z.strictObject({ name: quoteTableNameSchema });
const prizeCentsSchema = z.number().int().min(0).max(MAX_QUOTE_PRIZE_CENTS);
const quoteValuesSchema = z
  .strictObject({
    traditional: z
      .array(
        z.strictObject({
          modality: z.enum(
            TRADITIONAL_QUOTE_MODALITIES.map((m) => m.id) as [TraditionalQuoteModality, ...TraditionalQuoteModality[]],
          ),
          prizeCents: prizeCentsSchema,
        }),
      )
      .max(TRADITIONAL_QUOTE_MODALITIES.length),
    fazendinha: z
      .array(
        z.strictObject({
          mode: z.enum(FAZENDINHA_MODE_IDS),
          stakeCents: z
            .number()
            .int()
            .refine((stake) => FAZENDINHA_QUOTE_STAKES_CENTS.includes(stake)),
          prizeCents: prizeCentsSchema,
        }),
      )
      .max(FAZENDINHA_MODE_IDS.length * FAZENDINHA_QUOTE_STAKES_CENTS.length),
    caixa: z
      .array(
        z.strictObject({
          code: z.enum(CAIXA_QUOTE_CODES.map((q) => q.code) as [CaixaQuoteCode, ...CaixaQuoteCode[]]),
          prizeCents: prizeCentsSchema,
        }),
      )
      .max(CAIXA_QUOTE_CODES.length)
      .default([]),
  })
  .refine((body) => body.traditional.length + body.fazendinha.length + body.caixa.length > 0);

/** Falha da API nas cotações: o 404 aqui é da tabela (a mensagem padrão fala de usuário). */
function quoteFailure(status: number, error: ApiError): AdminFailure {
  const failure = toAdminFailure(status, error);
  return failure.code === 'NOT_FOUND' ? { ...failure, message: 'Tabela de cotação não encontrada.' } : failure;
}

/** Nova tabela; com `copyFromId`, começa com os prêmios daquela tabela (senão, os padrões). */
export async function createQuoteTableAction(input: unknown): Promise<AdminActionResult<AdminQuoteTable>> {
  const body = createQuoteTableSchema.safeParse(input);
  if (!body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.createQuoteTable(caller, body.data);
  return res.ok ? { ok: true, data: res.data } : quoteFailure(res.status, res.error);
}

export async function renameQuoteTableAction(id: unknown, input: unknown): Promise<AdminActionResult<AdminQuoteTable>> {
  const tableId = quoteTableIdSchema.safeParse(id);
  const body = renameQuoteTableSchema.safeParse(input);
  if (!tableId.success || !body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.renameQuoteTable(caller, tableId.data, body.data);
  return res.ok ? { ok: true, data: res.data } : quoteFailure(res.status, res.error);
}

/** Torna a tabela a padrão da banca (vale para toda unidade sem tabela própria). */
export async function setDefaultQuoteTableAction(id: unknown): Promise<AdminActionResult<AdminQuoteTable>> {
  const tableId = quoteTableIdSchema.safeParse(id);
  if (!tableId.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.setDefaultQuoteTable(caller, tableId.data);
  return res.ok ? { ok: true, data: res.data } : quoteFailure(res.status, res.error);
}

/** Exclui a tabela. A API recusa a padrão e a tabela em uso (QUOTE_TABLE_IN_USE, com a contagem em `usersCount`). */
export async function deleteQuoteTableAction(id: unknown): Promise<AdminActionResult> {
  const tableId = quoteTableIdSchema.safeParse(id);
  if (!tableId.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.deleteQuoteTable(caller, tableId.data);
  return res.ok ? { ok: true, data: null } : quoteFailure(res.status, res.error);
}

/**
 * Prêmios alterados da tabela: o Tradicional, a Fazendinha e os jogos da Caixa são endpoints separados na API; só chama
 * o de cada jogo com itens. Os erros de campo voltam pela chave da linha da tela ("tradicional:centena",
 * "fazendinha:grupo:100", "caixa:QUI12").
 */
export async function saveQuoteValuesAction(id: unknown, input: unknown): Promise<AdminActionResult<AdminQuoteTable>> {
  const tableId = quoteTableIdSchema.safeParse(id);
  const body = quoteValuesSchema.safeParse(input);
  if (!tableId.success || !body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;
  const { traditional, fazendinha, caixa } = body.data;

  const failed = (status: number, error: ApiError, sentKeys: string[], partial: boolean): AdminFailure => {
    const failure = quoteFailure(status, error);
    const fieldErrors = failure.fieldErrors && remapQuoteFieldErrors(failure.fieldErrors, sentKeys);
    return {
      ...failure,
      ...(fieldErrors ? { fieldErrors } : {}),
      ...(partial ? { message: `Parte dos prêmios foi salva; os demais, não. ${failure.message}` } : {}),
    };
  };

  let table: AdminQuoteTable | null = null;
  if (traditional.length > 0) {
    const res = await adminApi.setTraditionalQuotes(caller, tableId.data, { quotes: traditional });
    if (!res.ok)
      return failed(
        res.status,
        res.error,
        traditional.map((q) => traditionalKey(q.modality)),
        false,
      );
    table = res.data;
  }
  if (fazendinha.length > 0) {
    const res = await adminApi.setFazendinhaQuotes(caller, tableId.data, { quotes: fazendinha });
    if (!res.ok) {
      const keys = fazendinha.map((q) => fazendinhaKey(q.mode, q.stakeCents));
      return failed(res.status, res.error, keys, table !== null);
    }
    table = res.data;
  }
  if (caixa.length > 0) {
    const res = await adminApi.setCaixaQuotes(caller, tableId.data, { quotes: caixa });
    if (!res.ok) {
      const keys = caixa.map((q) => caixaKey(q.code));
      return failed(res.status, res.error, keys, table !== null);
    }
    table = res.data;
  }
  return { ok: true, data: table! };
}

const depositIdSchema = z.uuid();

/**
 * Recarga em análise (pagador diferente ou desconhecido): o Gerente libera o crédito ou recusa (a devolução ao pagador
 * é fora do sistema). A API confere o perfil (`payments.manage`) e a situação de novo, e audita.
 */
export async function reviewDepositAction(
  depositId: unknown,
  approve: unknown,
): Promise<AdminActionResult<AdminDepositListItem>> {
  const id = depositIdSchema.safeParse(depositId);
  if (!id.success || typeof approve !== 'boolean') return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.reviewDeposit(caller, id.data, approve);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

const withdrawalIdSchema = z.uuid();
const withdrawalNoteSchema = z
  .string()
  .trim()
  .min(WITHDRAWAL_LIMITS.noteMin)
  .max(WITHDRAWAL_LIMITS.noteMax)
  .regex(/^[^\p{Cc}]*$/u);

/**
 * Saque em análise: aprova (vai para o gateway) ou recusa com o motivo (obrigatório, mostrado ao jogador; o valor volta
 * para os prêmios). A API confere o perfil e a situação de novo, e audita.
 */
export async function reviewWithdrawalAction(
  withdrawalId: unknown,
  approve: unknown,
  note?: unknown,
): Promise<AdminActionResult<AdminWithdrawalListItem>> {
  const id = withdrawalIdSchema.safeParse(withdrawalId);
  if (!id.success || typeof approve !== 'boolean') return invalidInput;
  const reason = approve ? null : withdrawalNoteSchema.safeParse(note);
  if (reason && !reason.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.reviewWithdrawal(caller, id.data, approve, reason?.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

/** Envio sem resposta: o Gerente conferiu no painel do gateway e informa se foi pago (não pago = devolve). */
export async function resolveWithdrawalAction(
  withdrawalId: unknown,
  paid: unknown,
): Promise<AdminActionResult<AdminWithdrawalListItem>> {
  const id = withdrawalIdSchema.safeParse(withdrawalId);
  if (!id.success || typeof paid !== 'boolean') return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.resolveWithdrawal(caller, id.data, paid);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

// ---------------------------------------------------------------------------
// Configurações da Operação > Gateway de Pagamento: a API confere o perfil (`payments.manage`, só o Gerente), cifra as
// credenciais e audita. As credenciais seguem direto para a API e nunca voltam (nem aparecem em log).
// ---------------------------------------------------------------------------

const paymentGatewaySchema = z.enum(PAYMENT_GATEWAYS);
const paymentCredentialSchema = z.string().trim().regex(PAYMENT_CREDENTIAL_PATTERN);
const savePaymentGatewaySchema = z.strictObject({
  clientId: paymentCredentialSchema,
  clientSecret: paymentCredentialSchema,
  activate: z.boolean(),
});

/** Grava as credenciais do gateway (as duas juntas: substituem as gravadas); `activate` já o deixa como o ativo. */
export async function savePaymentGatewayAction(
  gateway: unknown,
  input: unknown,
): Promise<AdminActionResult<AdminPaymentSettings>> {
  const id = paymentGatewaySchema.safeParse(gateway);
  const body = savePaymentGatewaySchema.safeParse(input);
  if (!id.success || !body.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.savePaymentGateway(caller, id.data, body.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

/** Torna o gateway o ativo da banca (só um por vez) ou o desativa (a recarga Pix fica indisponível). */
export async function setPaymentGatewayActiveAction(
  gateway: unknown,
  active: unknown,
): Promise<AdminActionResult<AdminPaymentSettings>> {
  const id = paymentGatewaySchema.safeParse(gateway);
  if (!id.success || typeof active !== 'boolean') return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.setPaymentGatewayActive(caller, id.data, active);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

/** "Testar conexão" com as credenciais gravadas (o resultado, ok ou não, vem em `data`). */
export async function testPaymentGatewayAction(gateway: unknown): Promise<AdminActionResult<PaymentGatewayTestResult>> {
  const id = paymentGatewaySchema.safeParse(gateway);
  if (!id.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.testPaymentGateway(caller, id.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}

const withdrawalCentsSchema = z.number().int().min(WITHDRAWAL_LIMITS.minCents).max(WITHDRAWAL_LIMITS.maxCents);
const withdrawalSettingsSchema = z
  .strictObject({
    enabled: z.boolean(),
    minCents: withdrawalCentsSchema,
    maxCents: withdrawalCentsSchema,
    dailyCount: z.number().int().min(1).max(WITHDRAWAL_LIMITS.maxDailyCount),
    autoLimitCents: z.number().int().min(0).max(WITHDRAWAL_LIMITS.maxCents),
    feeFixedCents: z.number().int().min(0).max(WITHDRAWAL_LIMITS.maxFeeFixedCents),
    feePercentBps: z.number().int().min(0).max(WITHDRAWAL_LIMITS.maxFeePercentBps),
  })
  .refine((input) => input.minCents <= input.maxCents && input.autoLimitCents <= input.maxCents);

/**
 * Limites de saque da banca e a taxa do gateway (custo da banca: o cliente sempre recebe o valor cheio). A API e o
 * banco conferem a coerência de novo.
 */
export async function saveWithdrawalSettingsAction(input: unknown): Promise<AdminActionResult<WithdrawalSettings>> {
  const parsed = withdrawalSettingsSchema.safeParse(input);
  if (!parsed.success) return invalidInput;
  const caller = await operatorCaller();
  if (isFailure(caller)) return caller;

  const res = await adminApi.saveWithdrawalSettings(caller, parsed.data);
  return res.ok ? { ok: true, data: res.data } : toAdminFailure(res.status, res.error);
}
