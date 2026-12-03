import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  type LoginResponse,
  type OperatorLoginResponse,
  type OperatorRole,
  type PublicUser,
  type TraditionalQuoteModality,
  brasiliaNow,
  drawDateOf,
  weekdayOfDate,
} from '@sysjb/contracts';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createApp } from '../src/app.factory.js';
import { PasswordService } from '../src/auth/password.service.js';
import { decryptTotpSecret, encryptTotpSecret, newTotpSecret, totpAtStep } from '../src/admin/operator-totp.js';
import { type AppConfig, digestKey, parseServiceKeys } from '../src/config/config.js';
import { PrizeSettlementService } from '../src/prizes/prize-settlement.service.js';
import { DEFAULT_RATE_LIMIT_RULES } from '../src/rate-limit/rate-limit.rules.js';
import { TEST_APP_URL, TEST_MIGRATOR_URL, TEST_TENANTS } from './env.js';

type TenantSlug = keyof typeof TEST_TENANTS;

/** Chaves geradas por execução; nunca reaproveitam as do .env. */
export const KEYS: Record<TenantSlug, string> = {
  aurora: randomBytes(24).toString('hex'),
  boreal: randomBytes(24).toString('hex'),
  cometa: randomBytes(24).toString('hex'),
};

/** Credencial do painel administrativo (admin.<domínio>); gerada por execução. */
export const ADMIN_KEY = randomBytes(24).toString('hex');
export const ADMIN_HOST = 'admin.test';
const TEST_AUTH_SECRET = randomBytes(24).toString('hex');

/** Token do webhook de resultados (32 caracteres, o máximo do provedor); gerado por execução. */
export const RESULTS_WEBHOOK_TOKEN = randomBytes(16).toString('hex');

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    host: '127.0.0.1',
    port: 0,
    trustProxy: false,
    databaseUrl: TEST_APP_URL,
    dbPoolMax: 5,
    serviceKeys: parseServiceKeys(
      Object.entries(KEYS)
        .map(([slug, key]) => `${slug}=${key}`)
        .join(','),
    ),
    adminKeyDigest: digestKey(ADMIN_KEY),
    authSecret: TEST_AUTH_SECRET,
    rateLimit: { enabled: false, rules: DEFAULT_RATE_LIMIT_RULES },
    resultsWebhookTokenDigest: digestKey(RESULTS_WEBHOOK_TOKEN),
    // Sem busca agendada nos testes: cada teste de horóscopo chama a sincronização com um provedor falso.
    horoscope: null,
    // Atrasados pelos resultados guardados; os testes da API de atrasados ligam com um provedor falso.
    overdue: null,
    // Notificações desligadas; os testes de push ligam com chaves de teste e um envio falso.
    push: null,
    // Sem rodada automática de apuração: os testes chamam a rodada (PrizeSettlementService.sweep) com o relógio que querem.
    prizes: { graceMinutes: 30, sweepIntervalMs: null },
    casino: null,
    // Pagamentos desligados; os testes de pagamento ligam com uma chave de teste e um gateway falso.
    payments: null,
    // Sem limpeza automática: os testes chamam MaintenanceService.purge quando querem.
    maintenancePurgeMs: null,
    // Jogos da Caixa: horário padrão (21h / domingo 11h, venda até 30 min antes) e sem busca automática (os testes
    // chamam CaixaSyncService.sync com um fetch falso).
    caixa: { clock: { weekdayHour: 21, sundayHour: 11, cutoffMinutes: 30 }, sync: null },
    ...overrides,
  };
}

export async function startApp(overrides: Partial<AppConfig> = {}): Promise<INestApplication> {
  const app = await createApp(testConfig(overrides), ['error']);
  // Porta efêmera: o supertest reutiliza o servidor em vez de abrir um por requisição.
  await app.listen(0, '127.0.0.1');
  return app;
}

function client(app: INestApplication, auth: Record<string, string>) {
  const server = app.getHttpServer() as App;
  return {
    post: (path: string, body: unknown) =>
      request(server)
        .post(path)
        .set(auth)
        .send(body as object),
    get: (path: string) => request(server).get(path).set(auth),
    put: (path: string, body: unknown) =>
      request(server)
        .put(path)
        .set(auth)
        .send(body as object),
    delete: (path: string) => request(server).delete(path).set(auth),
    patch: (path: string, body: unknown) =>
      request(server)
        .patch(path)
        .set(auth)
        .send(body as object),
    raw: () => request(server),
  };
}

/** Cliente HTTP já com Host e credencial da banca informada. */
export function api(
  app: INestApplication,
  tenant: TenantSlug,
  key: string = KEYS[tenant],
  extraHeaders: Record<string, string> = {},
) {
  return client(app, { Host: TEST_TENANTS[tenant].domain, Authorization: `Bearer ${key}`, ...extraHeaders });
}

/** Cliente HTTP do painel administrativo único: credencial do painel e nenhuma banca no endereço. */
export function consoleApi(app: INestApplication, extraHeaders: Record<string, string> = {}, key: string = ADMIN_KEY) {
  return client(app, { Host: ADMIN_HOST, Authorization: `Bearer ${key}`, ...extraHeaders });
}

/** Completa 9 dígitos-base com os dígitos verificadores do CPF (dados sintéticos). */
export function cpfFrom(base9: string): string {
  const d = base9.split('').map(Number);
  for (const length of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += d[i]! * (length + 1 - i);
    d.push(((sum * 10) % 11) % 10);
  }
  return d.join('');
}

export const formatCpf = (cpf: string) => `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;

export const SYNTHETIC_PASSWORD = 'correct horse battery staple';

const runBase = String(10_000 + Math.floor(Math.random() * 90_000));
let seq = 0;
/** Dados sintéticos únicos por execução, sem relação com pessoas reais. */
export function syntheticUser(extra: Record<string, unknown> = {}) {
  seq += 1;
  return {
    name: `Pessoa Sintética ${seq}`,
    phone: `119${runBase}${String(seq).padStart(3, '0')}`,
    document: cpfFrom(`8${runBase}${String(seq).padStart(3, '0')}`),
    birthDate: '1990-05-17',
    password: SYNTHETIC_PASSWORD,
    ...extra,
  };
}

export const migratorPool = new pg.Pool({ connectionString: TEST_MIGRATOR_URL, max: 3 });
export const runtimePool = new pg.Pool({ connectionString: TEST_APP_URL, max: 3 });

export async function tenantId(slug: TenantSlug): Promise<string> {
  const { rows } = await migratorPool.query<{ id: string }>('SELECT id FROM tenants WHERE slug = $1', [slug]);
  if (!rows[0]) throw new Error(`banca ${slug} ausente`);
  return rows[0].id;
}

/**
 * TRUNCATE não é afetado por RLS; a role de migração é dona das tabelas. O cadastro de sorteios volta ao
 * padrão (draws_seed_defaults).
 */
export async function resetUsers(): Promise<void> {
  await migratorPool.query(
    'TRUNCATE unit_regions, caixa_contest_cancellations, caixa_quotes, caixa_result_revisions, caixa_results, caixa_schedules, deposit_bonuses, casino_commission_payouts, pix_withdrawals, pix_deposits, payment_gateways, casino_transactions, casino_games, pule_settlements, pule_prizes, push_subscriptions,overdue_snapshots,horoscope_readings,result_consultations, lottery_result_revisions, lottery_results, rate_limit_counters, mural_views, murals, draw_exceptions, draws, lottery_ticket_items, lottery_tickets, traditional_quotes, fazendinha_quotes, quote_tables, wallet_entries, bet_commissions, commission_payouts, commission_closings, tenant_settings, fazendinha_bet_numbers, fazendinha_bets, audit_logs, operator_sessions, operators, operator_login_failures, sessions, login_failures, wallets, users',
  );
  await migratorPool.query('SELECT draws_seed_defaults(id) FROM tenants');
}

/**
 * Primeira data da janela de venda (de `from` até hoje + 6, em Brasília) cujo dia da semana atende à condição. Hoje
 * (`from` = 0) só conta se ainda não passou de `openUntil` (HH:MM, Brasília). Sem data na janela: undefined.
 */
export function saleDateWhere(
  test: (weekday: number) => boolean,
  { from = 1, openUntil = '00:00' }: { from?: number; openUntil?: string } = {},
): string | undefined {
  const nowIso = new Date().toISOString();
  const { hour, minute } = brasiliaNow(nowIso);
  const [h, m] = openUntil.split(':').map(Number);
  for (let offset = from; offset <= 6; offset += 1) {
    if (offset === 0 && hour * 60 + minute >= h! * 60 + m!) continue;
    const date = drawDateOf(nowIso, offset);
    if (test(weekdayOfDate(date))) return date;
  }
  return undefined;
}

/** Como saleDateWhere, mas falha se não houver data (de amanhã a hoje + 6 só falta o dia da semana de hoje). */
export function saleDayWhere(test: (weekday: number) => boolean, from = 1): string {
  const date = saleDateWhere(test, { from });
  if (!date) throw new Error('sem data na janela de venda');
  return date;
}

/** Segunda a sábado: os sorteios do Rio (PT RIO 09/11/21) e da Maluquinha não correm no domingo. */
export const notSunday = (weekday: number) => weekday !== 0;

/**
 * Id da tabela de cotação padrão da banca. Banca sem tabela gravada (o reset apaga todas) ganha a padrão, como o
 * painel faz ao abrir as tabelas.
 */
export async function defaultQuoteTableId(id: string): Promise<string> {
  return asTenant(migratorPool, id, async (c) => {
    await c.query(
      `INSERT INTO quote_tables (tenant_id, name, is_default)
       SELECT $1, '800/1/8000', true WHERE NOT EXISTS (SELECT 1 FROM quote_tables WHERE tenant_id = $1)`,
      [id],
    );
    const row = await c.query('SELECT id FROM quote_tables WHERE tenant_id = $1 AND is_default', [id]);
    return row.rows[0].id as string;
  });
}

/** Rota do painel da tabela de cotação padrão da banca (ex.: `${path}/tradicional`). */
export async function defaultQuoteTablePath(id: string): Promise<string> {
  return `/v1/admin/quote-tables/${await defaultQuoteTableId(id)}`;
}

/**
 * Grava um item do Tradicional na tabela padrão da banca, como o painel (ex.: liga a MILHAR E CENTENA, que vem
 * desligada no padrão).
 */
export async function setDefaultTraditionalQuote(
  id: string,
  modality: TraditionalQuoteModality,
  prizeCents: number,
): Promise<void> {
  const tableId = await defaultQuoteTableId(id);
  await asTenant(migratorPool, id, (c) =>
    c.query(
      `INSERT INTO traditional_quotes (tenant_id, quote_table_id, modality, prize_cents, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (tenant_id, quote_table_id, modality) DO UPDATE SET prize_cents = EXCLUDED.prize_cents, updated_at = now()`,
      [id, tableId, modality, prizeCents],
    ),
  );
}

/** Consulta como dona das tabelas, mas com contexto de banca (FORCE RLS também se aplica a ela). */
export async function asTenant<T>(pool: pg.Pool, id: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [id]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function createUser(app: INestApplication, tenant: TenantSlug, extra: Record<string, unknown> = {}) {
  const res = await api(app, tenant).post('/v1/users', syntheticUser(extra));
  if (res.status !== 201) throw new Error(`cadastro falhou: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as PublicUser;
}

/** Login do jogador (CPF + senha sintética): o token e um cliente HTTP já com a sessão dele. */
export async function loginPlayer(app: INestApplication, tenant: TenantSlug, user: { document: string }) {
  const res = await api(app, tenant).post('/v1/auth/login', { document: user.document, password: SYNTHETIC_PASSWORD });
  if (res.status >= 300) throw new Error(`login do jogador falhou: ${res.status} ${JSON.stringify(res.body)}`);
  const { token } = res.body as LoginResponse;
  return { token, http: api(app, tenant, KEYS[tenant], { 'X-Session-Token': token }) };
}

/** Dados do jogador como ele mesmo vê (login + GET /v1/me). */
export async function meOf(app: INestApplication, tenant: TenantSlug, user: { document: string }) {
  const { http } = await loginPlayer(app, tenant, user);
  const res = await http.get('/v1/me');
  if (res.status !== 200) throw new Error(`GET /v1/me falhou: ${res.status}`);
  return res.body as PublicUser;
}

/**
 * Apura todos os pules ainda abertos da banca (Loterias não cancelados e Fazendinha), como se as extrações tivessem
 * corrido ontem e o resultado chegado: leva os pules para ontem, grava o resultado de cada extração ligada (menos a
 * Federal, que tem 5 dígitos) e roda a apuração com a carência vencida. É aqui que a comissão de quem indicou é paga.
 */
export async function settleAll(
  app: INestApplication,
  tenant: TenantSlug,
  prizes = ['0000', '1111', '2222', '3333', '4444'],
) {
  const id = await tenantId(tenant);
  const yesterday = drawDateOf(new Date().toISOString(), -1);
  await asTenant(migratorPool, id, async (c) => {
    await c.query(
      `UPDATE lottery_tickets t SET draw_date = $1::date,
         closes_at = ($1::date + time '09:00') AT TIME ZONE 'America/Sao_Paulo'
       WHERE t.canceled_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM pule_settlements s WHERE s.lottery_ticket_id = t.id)`,
      [yesterday],
    );
    await c.query(
      `UPDATE fazendinha_bets b SET draw_date = $1::date
       WHERE NOT EXISTS (SELECT 1 FROM pule_settlements s WHERE s.fazendinha_bet_id = b.id)`,
      [yesterday],
    );
    const links = await c.query<{ lottery: string; extraction: number }>(
      `SELECT DISTINCT result_lottery AS lottery, result_extraction AS extraction FROM draws
       WHERE result_lottery IS NOT NULL AND result_lottery <> 'fd'`,
    );
    for (const { lottery, extraction } of links.rows) {
      await migratorPool.query(
        `INSERT INTO lottery_results (draw_date, lottery, extraction, prizes, source)
         VALUES ($1, $2, $3, $4, 'WEBHOOK') ON CONFLICT (draw_date, lottery, extraction) DO NOTHING`,
        [yesterday, lottery, extraction, prizes],
      );
    }
  });
  // Carência dos testes: 30 min.
  return app.get(PrizeSettlementService).sweep(new Date(Date.now() + 31 * 60_000));
}

export const OPERATOR_PASSWORD = 'operator horse battery staple';
const passwords = new PasswordService();
let operatorSeq = 0;

/** Offline enrollment equivalent for integration fixtures; never called by production code. */
export async function operatorOtpForTest(email: string): Promise<string> {
  return migratorPool.connect().then(async (connection) => {
    try {
      await connection.query('BEGIN');
      await connection.query("SELECT set_config('app.login_email', $1, true)", [email.trim().toLowerCase()]);
      const { rows } = await connection.query<{ id: string; tenant_id: string; mfa_secret_ciphertext: string | null }>(
        'SELECT id, tenant_id, mfa_secret_ciphertext FROM operators WHERE email = $1',
        [email.trim().toLowerCase()],
      );
      const operator = rows[0];
      if (!operator) {
        await connection.query('ROLLBACK');
        return '000000';
      }
      await connection.query("SELECT set_config('app.tenant_id', $1, true)", [operator.tenant_id]);
      const secret = operator.mfa_secret_ciphertext
        ? decryptTotpSecret(operator.mfa_secret_ciphertext, TEST_AUTH_SECRET, operator.id)
        : newTotpSecret();
      const encrypted = operator.mfa_secret_ciphertext ?? encryptTotpSecret(secret, TEST_AUTH_SECRET, operator.id);
      // Test login fixtures reset replay state instead of waiting 30 seconds between logins.
      // Dedicated MFA security tests use the raw HTTP client and do not call this fixture.
      await connection.query(
        'UPDATE operators SET mfa_secret_ciphertext = $1, mfa_enrolled_at = COALESCE(mfa_enrolled_at, now()), mfa_last_step = NULL WHERE id = $2',
        [encrypted, operator.id],
      );
      await connection.query('COMMIT');
      return totpAtStep(secret, Math.floor(Date.now() / 30_000));
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }
  });
}

export async function operatorLoginForTest(
  app: INestApplication,
  email: string,
  password: string,
): Promise<request.Response> {
  const otp = await operatorOtpForTest(email);
  return consoleApi(app).post('/v1/admin/auth/login', { email, password, otp });
}

/** Cria um operador (só a credencial de migração pode: a role de runtime não tem INSERT em operators). */
export async function createOperator(
  tenant: TenantSlug,
  options: { role?: OperatorRole; active?: boolean; email?: string } = {},
) {
  operatorSeq += 1;
  const email = options.email ?? `operador${operatorSeq}.${runBase}@example.test`;
  const passwordHash = await passwords.hash(OPERATOR_PASSWORD);
  const id = await tenantId(tenant);
  await asTenant(migratorPool, id, (client) =>
    client.query(
      `INSERT INTO operators (tenant_id, name, email, password_hash, role, active, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())`,
      [id, `Operador Sintético ${operatorSeq}`, email, passwordHash, options.role ?? 'MANAGER', options.active ?? true],
    ),
  );
  return { email, password: OPERATOR_PASSWORD };
}

/** Cria o operador, faz login e devolve um cliente HTTP já autenticado como ele. */
export async function loginOperator(app: INestApplication, tenant: TenantSlug, options: { role?: OperatorRole } = {}) {
  const { email, password } = await createOperator(tenant, options);
  const res = await operatorLoginForTest(app, email, password);
  if (res.status !== 200) throw new Error(`login do operador falhou: ${res.status} ${JSON.stringify(res.body)}`);
  const session = res.body as OperatorLoginResponse;
  return { ...session, email, http: consoleApi(app, { 'X-Operator-Token': session.token }) };
}

/** Credita Games pelo mesmo caminho do painel, mantendo a carteira conciliada em testes. */
export async function fundGames(app: INestApplication, tenant: TenantSlug, userId: string, amountCents: number) {
  const { http } = await loginOperator(app, tenant);
  const result = await http.post(`/v1/admin/users/${userId}/wallet/credits`, {
    bucket: 'games',
    amountCents,
    note: 'crédito de teste',
    idempotencyKey: randomUUID(),
  });
  if (result.status !== 201) throw new Error(`crédito Games falhou: ${result.status} ${JSON.stringify(result.body)}`);
}
