import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const apiRequest = vi.fn();
const readOperatorToken = vi.fn();
const headerValues: Record<string, string | null> = { host: 'admin.localhost:3000' };

// Módulos de servidor (cabeçalhos, cookie, chamada HTTP): aqui só interessa o que a action decide e devolve.
vi.mock('next/headers', () => ({ headers: async () => ({ get: (name: string) => headerValues[name] ?? null }) }));
vi.mock('@/lib/api-client', () => ({ apiRequest: (...args: unknown[]) => apiRequest(...args) }));
vi.mock('@/lib/admin/admin-session', () => ({
  readOperatorToken: () => readOperatorToken(),
  writeOperatorToken: vi.fn(),
  clearOperatorToken: vi.fn(),
}));
const invalidateTenantCache = vi.fn();
vi.mock('@/lib/tenant-cache', () => ({ invalidateTenantCache: () => invalidateTenantCache() }));
vi.mock('@/lib/server-env', () => ({
  hostnameOnly: (host: string | null) => (host ? host.replace(/:\d+$/, '') : null),
  isAdminHost: (hostname: string | null) => hostname === 'admin.localhost',
  serviceKeyFor: (hostname: string) => (['admin.localhost', 'aurora.localhost'].includes(hostname) ? 'chave' : null),
}));

const {
  adminLoginAction,
  createDrawExceptionAction,
  createQuoteTableAction,
  creditWalletAction,
  debitWalletAction,
  deleteDrawAction,
  deleteDrawExceptionAction,
  deleteMuralAction,
  deleteQuoteTableAction,
  renameQuoteTableAction,
  resolveWithdrawalAction,
  reviewDepositAction,
  reviewWithdrawalAction,
  saveBrandingAction,
  saveDepositBonusSettingsAction,
  saveDrawAction,
  saveGiftMilharSettingsAction,
  saveHomeLayoutAction,
  saveMuralAction,
  savePaymentGatewayAction,
  saveQuoteValuesAction,
  saveWithdrawalSettingsAction,
  searchPlayersAction,
  setDefaultQuoteTableAction,
  setPaymentGatewayActiveAction,
  setReferralRateAction,
  testPaymentGatewayAction,
  updateUnitSettingsAction,
} = await import('./actions');

const TOKEN = 'a'.repeat(43);
const PLAYER = { id: '11111111-1111-4111-8111-111111111111', displayId: 1020, name: 'José Ávila' };

beforeEach(() => {
  vi.clearAllMocks();
  headerValues.host = 'admin.localhost:3000';
  readOperatorToken.mockResolvedValue(TOKEN);
});

describe('adminLoginAction MFA', () => {
  it('encaminha o código do autenticador junto das credenciais', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: { token: TOKEN, expiresAt: '2030-01-01T00:00:00Z' } });
    const input = { email: 'op@banca.test', password: 'senha de teste', otp: '012345' };
    expect(await adminLoginAction(input)).toEqual({ ok: true, data: null });
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith('admin.localhost', 'POST', '/v1/admin/auth/login', input);
  });

  it('rejeita código ausente ou malformado sem chamar a API', async () => {
    for (const otp of [undefined, '', '12345', '1234567', 'abcdef', 123456]) {
      expect(await adminLoginAction({ email: 'op@banca.test', password: 'senha de teste', otp })).toMatchObject({
        ok: false,
        code: 'VALIDATION_ERROR',
      });
    }
    expect(apiRequest).not.toHaveBeenCalled();
  });
});

describe('searchPlayersAction', () => {
  it('busca na lista de usuários com o token do operador e devolve só id, número e nome', async () => {
    apiRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: { items: [{ ...PLAYER, cpf: '123', balanceCents: 10 }], page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    expect(await searchPlayersAction('  josé ')).toEqual({ ok: true, data: [PLAYER] });
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
      'admin.localhost',
      'GET',
      '/v1/admin/users?page=1&pageSize=10&search=jos%C3%A9',
      undefined,
      { operatorToken: TOKEN },
    );
  });

  it('rejeita termo curto, longo ou que não é texto, sem chamar a API', async () => {
    for (const input of ['', ' a ', 'x'.repeat(101), 12, null, { search: 'ana' }]) {
      expect(await searchPlayersAction(input), JSON.stringify(input)).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('sem cookie de sessão ou fora do host do painel, não chama a API', async () => {
    readOperatorToken.mockResolvedValue(undefined);
    expect(await searchPlayersAction('ana')).toMatchObject({ code: 'SESSION_INVALID' });
    readOperatorToken.mockResolvedValue(TOKEN);
    headerValues.host = 'aurora.localhost:3000';
    expect(await searchPlayersAction('ana')).toMatchObject({ code: 'TENANT_NOT_FOUND' });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('falha da API vira mensagem para o operador', async () => {
    apiRequest.mockResolvedValue({
      ok: false,
      status: 403,
      error: { statusCode: 403, code: 'FORBIDDEN', message: 'x' },
    });
    expect(await searchPlayersAction('ana')).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });
});

describe('updateUnitSettingsAction', () => {
  const ID = '11111111-1111-4111-8111-111111111111';

  it('envia só os campos recebidos ao PATCH da unidade com o token do operador', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: { id: ID } });
    const body = { unitCommissionBps: 1000, quoteTableId: null, dailyLimitEnabled: true, dailyLimitCents: 25000 };
    expect(await updateUnitSettingsAction(ID, body)).toEqual({ ok: true, data: { id: ID } });
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
      'admin.localhost',
      'PATCH',
      `/v1/admin/users/${ID}/settings`,
      body,
      { operatorToken: TOKEN },
    );
  });

  it('rejeita id inválido, corpo vazio, campo desconhecido ou fora do limite, sem chamar a API', async () => {
    const cases: [unknown, unknown][] = [
      ['abc', { retainPrizes: true }],
      [ID, {}],
      [ID, { foo: 1 }],
      [ID, { region: 'none' }],
      [ID, { unitCommissionBps: 10001 }],
      [ID, { unitCommissionBps: 1.5 }],
      [ID, { dailyLimitCents: 0 }],
      [ID, { quoteTableId: 'padrão' }],
    ];
    for (const [id, input] of cases) {
      expect(await updateUnitSettingsAction(id, input), JSON.stringify(input)).toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('devolve os erros de campo da API', async () => {
    apiRequest.mockResolvedValue({
      ok: false,
      status: 400,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'x',
        details: [{ field: 'dailyLimitCents', message: 'Informe o limite diário para ligá-lo.' }],
      },
    });
    expect(await updateUnitSettingsAction(ID, { dailyLimitEnabled: true })).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { dailyLimitCents: 'Informe o limite diário para ligá-lo.' },
    });
  });
});

describe('crédito e débito manual na carteira', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const KEY = '22222222-2222-4222-8222-222222222222';

  it('débito: envia chave, bolsa, valor e motivo (aparado) ao POST de débitos', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 201, data: { id: ID } });
    const body = { idempotencyKey: KEY, bucket: 'prizes', amountCents: 1500, note: '  estorno de prêmio  ' };
    expect(await debitWalletAction(ID, body)).toEqual({ ok: true, data: { id: ID } });
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
      'admin.localhost',
      'POST',
      `/v1/admin/users/${ID}/wallet/debits`,
      { ...body, note: 'estorno de prêmio' },
      { operatorToken: TOKEN },
    );
  });

  it('crédito: vai ao POST de créditos', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 201, data: { id: ID } });
    const body = { idempotencyKey: KEY, bucket: 'bonus', amountCents: 100, note: 'cortesia' };
    expect(await creditWalletAction(ID, body)).toEqual({ ok: true, data: { id: ID } });
    expect(apiRequest).toHaveBeenCalledWith('admin.localhost', 'POST', `/v1/admin/users/${ID}/wallet/credits`, body, {
      operatorToken: TOKEN,
    });
  });

  it('rejeita bolsa, valor, motivo, chave ou id inválidos, sem chamar a API', async () => {
    const ok = { idempotencyKey: KEY, bucket: 'balance', amountCents: 100, note: 'ajuste' };
    const cases: [unknown, unknown][] = [
      ['abc', ok],
      [ID, { ...ok, bucket: 'bonus' }],
      [ID, { ...ok, amountCents: 0 }],
      [ID, { ...ok, amountCents: 10_000_001 }],
      [ID, { ...ok, amountCents: 1.5 }],
      [ID, { ...ok, note: ' ab ' }],
      [ID, { ...ok, note: 'x'.repeat(201) }],
      [ID, { ...ok, idempotencyKey: 'chave' }],
      [ID, { ...ok, extra: 1 }],
    ];
    for (const [id, input] of cases) {
      expect(await debitWalletAction(id, input), JSON.stringify(input)).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(await creditWalletAction(ID, { ...ok, bucket: 'prizes' })).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('sem saldo na bolsa: devolve INSUFFICIENT_FUNDS com a mensagem da API', async () => {
    apiRequest.mockResolvedValue({
      ok: false,
      status: 409,
      error: { code: 'INSUFFICIENT_FUNDS', message: 'Saldo insuficiente na bolsa escolhida.' },
    });
    expect(
      await debitWalletAction(ID, { idempotencyKey: KEY, bucket: 'games', amountCents: 100, note: 'ajuste' }),
    ).toEqual({ ok: false, code: 'INSUFFICIENT_FUNDS', message: 'Saldo insuficiente na bolsa escolhida.' });
  });
});

describe('saveGiftMilharSettingsAction', () => {
  const GIFT = { enabled: true, minPuleCents: 1000, stakeCents: 10, placement: 'p1' };

  it('grava a configuração inteira da banca', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: GIFT });
    expect(await saveGiftMilharSettingsAction(GIFT)).toEqual({ ok: true, data: GIFT });
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
      'admin.localhost',
      'PUT',
      '/v1/admin/quote-tables/gift-milhar',
      GIFT,
      { operatorToken: TOKEN },
    );
  });

  it('rejeita valores fora dos limites ou colocação desconhecida, sem chamar a API', async () => {
    for (const patch of [
      { minPuleCents: 0 },
      { minPuleCents: 10_000_001 },
      { stakeCents: 10_001 },
      { placement: 'p99' },
      { enabled: 'sim' },
    ]) {
      expect(await saveGiftMilharSettingsAction({ ...GIFT, ...patch }), JSON.stringify(patch)).toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
    expect(await saveGiftMilharSettingsAction({ enabled: true })).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(apiRequest).not.toHaveBeenCalled();
  });
});

describe('saveDepositBonusSettingsAction', () => {
  const BONUS = {
    minDepositCents: 1000,
    firstDeposit: { enabled: true, bps: 5000, maxCents: 20000 },
    daily: { enabled: true, bps: 1000, maxCents: 5000 },
    federal: { enabled: false, bps: 0, maxCents: 0 },
  };

  it('grava as 3 regras e a recarga mínima de uma vez', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: BONUS });
    expect(await saveDepositBonusSettingsAction(BONUS)).toEqual({ ok: true, data: BONUS });
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
      'admin.localhost',
      'PUT',
      '/v1/admin/deposit-bonus-settings',
      BONUS,
      { operatorToken: TOKEN },
    );
  });

  it('rejeita fora dos limites, regra ativa sem % ou teto e campos extras, sem chamar a API', async () => {
    for (const patch of [
      { minDepositCents: 99 },
      { minDepositCents: 10_000_001 },
      { minDepositCents: 10.5 },
      { firstDeposit: { enabled: true, bps: 10_001, maxCents: 100 } },
      { firstDeposit: { enabled: true, bps: 100, maxCents: 10_000_001 } },
      { firstDeposit: { enabled: true, bps: 0, maxCents: 100 } },
      { daily: { enabled: true, bps: 100, maxCents: 0 } },
      { federal: { enabled: 'sim', bps: 0, maxCents: 0 } },
      { federal: { enabled: false, bps: -1, maxCents: 0 } },
      { daily: { enabled: true, bps: 100, maxCents: 100, extra: 1 } },
      { extra: true },
    ]) {
      expect(await saveDepositBonusSettingsAction({ ...BONUS, ...patch }), JSON.stringify(patch)).toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
    expect(await saveDepositBonusSettingsAction({ minDepositCents: 1000 })).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('sem sessão não chama a API; erro da API vira falha com os campos', async () => {
    readOperatorToken.mockResolvedValueOnce(null);
    expect(await saveDepositBonusSettingsAction(BONUS)).toMatchObject({ ok: false, code: 'SESSION_INVALID' });
    expect(apiRequest).not.toHaveBeenCalled();

    apiRequest.mockResolvedValue({
      ok: false,
      status: 400,
      error: {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Payload inválido.',
        details: [{ field: 'daily.maxCents', message: 'Informe o valor máximo do bônus.' }],
      },
    });
    expect(await saveDepositBonusSettingsAction(BONUS)).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
      fieldErrors: { 'daily.maxCents': 'Informe o valor máximo do bônus.' },
    });
  });
});

describe('ações das loterias (sorteios)', () => {
  const ID = '66666666-6666-4666-8666-666666666666';
  const DATA = { draws: [], exceptions: [] };
  const DRAW = {
    group: 'RIO',
    name: 'LT PT RIO 09HS',
    code: '',
    drawTime: '09:20',
    closesAt: '09:15',
    weekdays: [1, 2, 3, 4, 5, 6],
    games: ['lotteries', 'fazendinha'],
    result: { lottery: 'rj', extraction: 9 },
    active: true,
    sortOrder: 10,
  };
  const called = (method: string, path: string, body?: unknown) =>
    expect(apiRequest).toHaveBeenCalledWith('admin.localhost', method, path, body, { operatorToken: TOKEN });

  it('cadastra (sem id), altera, exclui e cuida das exceções com o token do operador', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: DATA });
    expect(await saveDrawAction(null, DRAW)).toEqual({ ok: true, data: DATA });
    called('POST', '/v1/admin/draws', DRAW);
    expect(await saveDrawAction(ID, { ...DRAW, result: null })).toEqual({ ok: true, data: DATA });
    called('PUT', `/v1/admin/draws/${ID}`, { ...DRAW, result: null });
    expect(await deleteDrawAction(ID)).toEqual({ ok: true, data: DATA });
    called('DELETE', `/v1/admin/draws/${ID}`);

    const exception = { date: '2026-12-25', drawId: null, kind: 'CANCEL', note: '  Natal ' };
    expect(await createDrawExceptionAction(exception)).toEqual({ ok: true, data: DATA });
    called('POST', '/v1/admin/draws/exceptions', { date: '2026-12-25', drawId: null, kind: 'CANCEL', note: 'Natal' });
    expect(await createDrawExceptionAction({ ...exception, kind: 'EXTRA', drawId: ID, note: '  ' })).toEqual({
      ok: true,
      data: DATA,
    });
    called('POST', '/v1/admin/draws/exceptions', { date: '2026-12-25', drawId: ID, kind: 'EXTRA' });
    expect(await deleteDrawExceptionAction(ID)).toEqual({ ok: true, data: DATA });
    called('DELETE', `/v1/admin/draws/exceptions/${ID}`);
  });

  it('rejeita id, horário, dias, jogos, ordem e campos inválidos, sem chamar a API', async () => {
    for (const patch of [
      { name: '' },
      { name: 'x'.repeat(41) },
      { drawTime: '9:20' },
      { closesAt: '24:00' },
      { weekdays: [] },
      { weekdays: [7] },
      { games: ['bingo'] },
      { games: [] },
      { sortOrder: -1 },
      { sortOrder: 100_001 },
      { active: 'sim' },
      { extra: 1 },
    ]) {
      expect(await saveDrawAction(null, { ...DRAW, ...patch }), JSON.stringify(patch)).toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
    expect(await saveDrawAction('abc', DRAW)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await saveDrawAction(undefined, DRAW)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await deleteDrawAction('abc')).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await deleteDrawExceptionAction(1)).toMatchObject({ code: 'VALIDATION_ERROR' });
    for (const input of [
      { date: '25/12/2026', drawId: null, kind: 'CANCEL' },
      { date: '2026-12-25', drawId: 'x', kind: 'CANCEL' },
      { date: '2026-12-25', drawId: null, kind: 'OUTRO' },
      { date: '2026-12-25', drawId: null, kind: 'CANCEL', note: 'x'.repeat(81) },
      { date: '2026-12-25', kind: 'CANCEL' },
    ]) {
      expect(await createDrawExceptionAction(input), JSON.stringify(input)).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('sem sessão não chama a API; pules vendidas e 404 viram mensagem para o operador', async () => {
    readOperatorToken.mockResolvedValueOnce(null);
    expect(await deleteDrawAction(ID)).toMatchObject({ ok: false, code: 'SESSION_INVALID' });
    expect(apiRequest).not.toHaveBeenCalled();

    const message = 'Há apostas vendidas para este sorteio. Não é possível fazer esta alteração antes da apuração.';
    apiRequest.mockResolvedValueOnce({
      ok: false,
      status: 409,
      error: { statusCode: 409, code: 'DRAW_HAS_BETS', message },
    });
    expect(await saveDrawAction(ID, DRAW)).toEqual({ ok: false, code: 'DRAW_HAS_BETS', message });
    apiRequest.mockResolvedValueOnce({
      ok: false,
      status: 404,
      error: { statusCode: 404, code: 'NOT_FOUND', message: 'Sorteio não encontrado.' },
    });
    expect(await deleteDrawAction(ID)).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Loteria ou exceção não encontrada.',
    });
    apiRequest.mockResolvedValueOnce({
      ok: false,
      status: 400,
      error: {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Payload inválido.',
        details: [{ field: 'date', message: 'O sorteio já corre nesse dia da semana.' }],
      },
    });
    expect(await createDrawExceptionAction({ date: '2026-12-25', drawId: ID, kind: 'EXTRA' })).toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: { date: 'O sorteio já corre nesse dia da semana.' },
    });
  });
});

describe('ações das tabelas de cotação', () => {
  const ID = '55555555-5555-4555-8555-555555555555';
  const TABLE = { id: ID, name: 'VIP' };
  const okRes = { ok: true, status: 200, data: TABLE };
  const called = (method: string, path: string, body?: unknown) =>
    expect(apiRequest).toHaveBeenCalledWith('admin.localhost', method, path, body, { operatorToken: TOKEN });

  it('cria (nome sem espaços, cópia opcional), renomeia, escolhe a padrão e exclui com o token do operador', async () => {
    apiRequest.mockResolvedValue(okRes);
    expect(await createQuoteTableAction({ name: '  VIP  ', copyFromId: ID })).toEqual({ ok: true, data: TABLE });
    called('POST', '/v1/admin/quote-tables', { name: 'VIP', copyFromId: ID });
    expect(await createQuoteTableAction({ name: 'Nova' })).toEqual({ ok: true, data: TABLE });
    called('POST', '/v1/admin/quote-tables', { name: 'Nova' });
    expect(await renameQuoteTableAction(ID, { name: ' VIP 2 ' })).toEqual({ ok: true, data: TABLE });
    called('PATCH', `/v1/admin/quote-tables/${ID}`, { name: 'VIP 2' });
    expect(await setDefaultQuoteTableAction(ID)).toEqual({ ok: true, data: TABLE });
    called('POST', `/v1/admin/quote-tables/${ID}/default`);

    apiRequest.mockResolvedValue({ ok: true, status: 204, data: null });
    expect(await deleteQuoteTableAction(ID)).toEqual({ ok: true, data: null });
    called('DELETE', `/v1/admin/quote-tables/${ID}`);
  });

  it('rejeita id inválido, nome vazio ou longo e campo desconhecido, sem chamar a API', async () => {
    const inputs = [{ name: '   ' }, { name: 'x'.repeat(41) }, { name: 'A', foo: 1 }, { name: 'A', copyFromId: 'x' }];
    for (const input of inputs) {
      expect(await createQuoteTableAction(input), JSON.stringify(input)).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(await renameQuoteTableAction('abc', { name: 'A' })).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await renameQuoteTableAction(ID, {})).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await setDefaultQuoteTableAction(null)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await deleteQuoteTableAction('../x')).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('tabela em uso, nome repetido e tabela inexistente viram mensagem para o operador', async () => {
    const inUse = 'Há unidades usando esta tabela. Troque a tabela delas antes de excluir.';
    apiRequest.mockResolvedValue({
      ok: false,
      status: 409,
      error: { code: 'QUOTE_TABLE_IN_USE', message: inUse, details: [{ field: 'usersCount', message: '3' }] },
    });
    expect(await deleteQuoteTableAction(ID)).toEqual({
      ok: false,
      code: 'QUOTE_TABLE_IN_USE',
      message: inUse,
      fieldErrors: { usersCount: '3' },
    });
    apiRequest.mockResolvedValue({
      ok: false,
      status: 409,
      error: {
        code: 'CONFLICT',
        message: 'Já existe uma tabela com esse nome.',
        details: [{ field: 'name', message: 'Nome já usado.' }],
      },
    });
    expect(await renameQuoteTableAction(ID, { name: 'Padrão' })).toMatchObject({
      fieldErrors: { name: 'Nome já usado.' },
    });
    apiRequest.mockResolvedValue({ ok: false, status: 404, error: { code: 'NOT_FOUND', message: 'x' } });
    expect(await setDefaultQuoteTableAction(ID)).toMatchObject({ message: 'Tabela de cotação não encontrada.' });
  });

  describe('saveQuoteValuesAction', () => {
    const traditional = [{ modality: 'centena', prizeCents: 90_000 }];
    const fazendinha = [
      { mode: 'grupo', stakeCents: 100, prizeCents: 0 },
      { mode: 'dezena', stakeCents: 300, prizeCents: 30_000 },
    ];

    it('chama só o endpoint de cada jogo com itens e devolve a tabela da última chamada', async () => {
      apiRequest.mockResolvedValueOnce({ ok: true, status: 200, data: { id: ID, step: 1 } });
      apiRequest.mockResolvedValueOnce({ ok: true, status: 200, data: { id: ID, step: 2 } });
      expect(await saveQuoteValuesAction(ID, { traditional, fazendinha })).toEqual({
        ok: true,
        data: { id: ID, step: 2 },
      });
      expect(apiRequest).toHaveBeenCalledTimes(2);
      called('PUT', `/v1/admin/quote-tables/${ID}/tradicional`, { quotes: traditional });
      called('PUT', `/v1/admin/quote-tables/${ID}/fazendinha`, { quotes: fazendinha });

      apiRequest.mockClear();
      apiRequest.mockResolvedValue({ ok: true, status: 200, data: { id: ID } });
      await saveQuoteValuesAction(ID, { traditional, fazendinha: [] });
      expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
        'admin.localhost',
        'PUT',
        `/v1/admin/quote-tables/${ID}/tradicional`,
        { quotes: traditional },
        { operatorToken: TOKEN },
      );
    });

    it('rejeita nada alterado, modalidade, valor de aposta ou prêmio inválidos, sem chamar a API', async () => {
      const cases: unknown[] = [
        { traditional: [], fazendinha: [] },
        { traditional: [{ modality: 'quina', prizeCents: 1 }], fazendinha: [] },
        { traditional: [{ modality: 'centena', prizeCents: -1 }], fazendinha: [] },
        { traditional: [{ modality: 'centena', prizeCents: 100_000_001 }], fazendinha: [] },
        { traditional: [{ modality: 'centena', prizeCents: 1.5 }], fazendinha: [] },
        { traditional: [], fazendinha: [{ mode: 'grupo', stakeCents: 200, prizeCents: 1 }] },
        { traditional: [], fazendinha: [{ mode: 'milhar', stakeCents: 100, prizeCents: 1 }] },
        { traditional },
        { traditional, fazendinha: [], extra: 1 },
      ];
      for (const input of cases) {
        expect(await saveQuoteValuesAction(ID, input), JSON.stringify(input)).toMatchObject({
          code: 'VALIDATION_ERROR',
        });
      }
      expect(await saveQuoteValuesAction('abc', { traditional, fazendinha: [] })).toMatchObject({
        code: 'VALIDATION_ERROR',
      });
      expect(apiRequest).not.toHaveBeenCalled();
    });

    it('erros de campo voltam pela chave da linha; falha na Fazendinha avisa que parte foi salva', async () => {
      apiRequest.mockResolvedValueOnce({ ok: true, status: 200, data: { id: ID } });
      apiRequest.mockResolvedValueOnce({
        ok: false,
        status: 400,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Payload inválido.',
          details: [{ field: 'quotes.1.prizeCents', message: 'O prêmio máximo é R$ 1.000.000,00.' }],
        },
      });
      expect(await saveQuoteValuesAction(ID, { traditional, fazendinha })).toEqual({
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Parte dos prêmios foi salva; os demais, não. Corrija os campos destacados.',
        fieldErrors: { 'fazendinha:dezena:300': 'O prêmio máximo é R$ 1.000.000,00.' },
      });

      apiRequest.mockReset();
      apiRequest.mockResolvedValue({
        ok: false,
        status: 400,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'x',
          details: [{ field: 'quotes.0.prizeCents', message: 'Máximo.' }],
        },
      });
      expect(await saveQuoteValuesAction(ID, { traditional, fazendinha })).toEqual({
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Corrija os campos destacados.',
        fieldErrors: { 'tradicional:centena': 'Máximo.' },
      });
      expect(apiRequest).toHaveBeenCalledTimes(1);
    });
  });
});

describe('ações de Recargas e Saques', () => {
  const ID = '33333333-3333-4333-8333-333333333333';
  const call = (path: string, body: unknown) =>
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith('admin.localhost', 'POST', path, body, {
      operatorToken: TOKEN,
    });

  it('reviewDepositAction: aprova ou recusa a recarga em análise', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: { id: ID } });
    expect(await reviewDepositAction(ID, true)).toEqual({ ok: true, data: { id: ID } });
    call(`/v1/admin/deposits/${ID}/review`, { approve: true });
    apiRequest.mockClear();
    await reviewDepositAction(ID, false);
    call(`/v1/admin/deposits/${ID}/review`, { approve: false });
  });

  it('reviewWithdrawalAction: aprovar não leva motivo; recusar exige motivo de 3 a 200 caracteres (aparado)', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: { id: ID } });
    expect(await reviewWithdrawalAction(ID, true, 'ignorado')).toEqual({ ok: true, data: { id: ID } });
    call(`/v1/admin/withdrawals/${ID}/review`, { approve: true });
    apiRequest.mockClear();
    expect(await reviewWithdrawalAction(ID, false, '  conta de outro titular  ')).toMatchObject({ ok: true });
    call(`/v1/admin/withdrawals/${ID}/review`, { approve: false, note: 'conta de outro titular' });
  });

  it('resolveWithdrawalAction: conclui como pago ou não pago', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: { id: ID } });
    expect(await resolveWithdrawalAction(ID, false)).toMatchObject({ ok: true });
    call(`/v1/admin/withdrawals/${ID}/resolve`, { paid: false });
  });

  it('rejeita id, decisão ou motivo inválidos, sem chamar a API', async () => {
    const results = [
      await reviewDepositAction('abc', true),
      await reviewDepositAction(ID, 'sim'),
      await reviewWithdrawalAction(ID, false),
      await reviewWithdrawalAction(ID, false, '  ab '),
      await reviewWithdrawalAction(ID, false, 'x'.repeat(201)),
      await reviewWithdrawalAction(ID, false, 'linha'),
      await reviewWithdrawalAction(ID, false, 12),
      await reviewWithdrawalAction('abc', true),
      await resolveWithdrawalAction(ID, 'true'),
      await resolveWithdrawalAction(null, true),
    ];
    for (const result of results) expect(result).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('sem sessão não chama a API; falha da API vira mensagem', async () => {
    readOperatorToken.mockResolvedValue(undefined);
    expect(await resolveWithdrawalAction(ID, true)).toMatchObject({ code: 'SESSION_INVALID' });
    expect(apiRequest).not.toHaveBeenCalled();
    readOperatorToken.mockResolvedValue(TOKEN);
    apiRequest.mockResolvedValue({ ok: false, status: 403, error: { code: 'FORBIDDEN', message: 'x' } });
    expect(await reviewDepositAction(ID, true)).toEqual({
      ok: false,
      code: 'FORBIDDEN',
      message: 'Sem permissão para esta ação.',
    });
  });
});

describe('ações do Gateway de Pagamento', () => {
  const SETTINGS = { available: true, gateways: [] };
  const CREDENTIALS = { clientId: ' pk_cliente123 ', clientSecret: 'sk_segredo123', activate: true };

  it('grava as credenciais (aparadas) no gateway, com o token do operador', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: SETTINGS });
    expect(await savePaymentGatewayAction('MISTICPAY', CREDENTIALS)).toEqual({ ok: true, data: SETTINGS });
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
      'admin.localhost',
      'PUT',
      '/v1/admin/payments/MISTICPAY',
      { clientId: 'pk_cliente123', clientSecret: 'sk_segredo123', activate: true },
      { operatorToken: TOKEN },
    );
  });

  it('rejeita gateway desconhecido, credencial vazia, curta, com espaço e campos extras, sem chamar a API', async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['PAGSEGURO', CREDENTIALS],
      ['misticpay', CREDENTIALS],
      ['MISTICPAY', { ...CREDENTIALS, clientSecret: '' }],
      ['MISTICPAY', { ...CREDENTIALS, clientId: '   ' }],
      ['MISTICPAY', { ...CREDENTIALS, clientSecret: 'curta' }],
      ['MISTICPAY', { ...CREDENTIALS, clientSecret: 'sk segredo 123' }],
      ['MISTICPAY', { ...CREDENTIALS, activate: 'sim' }],
      ['MISTICPAY', { clientId: 'pk_cliente123', clientSecret: 'sk_segredo123' }],
      ['MISTICPAY', { ...CREDENTIALS, extra: 1 }],
    ];
    for (const [gateway, input] of cases) {
      expect(await savePaymentGatewayAction(gateway, input), gateway).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(await setPaymentGatewayActiveAction('MISTICPAY', 'true')).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await setPaymentGatewayActiveAction('OUTRO', true)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await testPaymentGatewayAction('OUTRO')).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('ativa/desativa e testa a conexão', async () => {
    apiRequest.mockResolvedValueOnce({ ok: true, status: 200, data: SETTINGS });
    expect(await setPaymentGatewayActiveAction('MISTICPAY', false)).toEqual({ ok: true, data: SETTINGS });
    expect(apiRequest).toHaveBeenLastCalledWith(
      'admin.localhost',
      'PUT',
      '/v1/admin/payments/MISTICPAY/active',
      { active: false },
      { operatorToken: TOKEN },
    );

    const result = { ok: false, message: 'Credenciais recusadas.', balanceCents: null };
    apiRequest.mockResolvedValueOnce({ ok: true, status: 200, data: result });
    expect(await testPaymentGatewayAction('MISTICPAY')).toEqual({ ok: true, data: result });
    expect(apiRequest).toHaveBeenLastCalledWith(
      'admin.localhost',
      'POST',
      '/v1/admin/payments/MISTICPAY/test',
      {},
      { operatorToken: TOKEN },
    );
  });

  it('sem sessão não chama a API; perfil sem permissão vira FORBIDDEN', async () => {
    readOperatorToken.mockResolvedValueOnce(null);
    expect(await savePaymentGatewayAction('MISTICPAY', CREDENTIALS)).toMatchObject({ code: 'SESSION_INVALID' });
    expect(apiRequest).not.toHaveBeenCalled();

    apiRequest.mockResolvedValue({
      ok: false,
      status: 403,
      error: { statusCode: 403, code: 'FORBIDDEN', message: 'x' },
    });
    expect(await testPaymentGatewayAction('MISTICPAY')).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });
});

describe('saveWithdrawalSettingsAction', () => {
  const WITHDRAWALS = {
    enabled: true,
    minCents: 2000,
    maxCents: 500000,
    dailyCount: 3,
    autoLimitCents: 0,
    feeFixedCents: 50,
    feePercentBps: 150,
  };

  it('grava os limites com a taxa do gateway (custo da banca)', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: WITHDRAWALS });
    expect(await saveWithdrawalSettingsAction(WITHDRAWALS)).toEqual({ ok: true, data: WITHDRAWALS });
    expect(apiRequest).toHaveBeenCalledExactlyOnceWith(
      'admin.localhost',
      'PUT',
      '/v1/admin/withdrawal-settings',
      WITHDRAWALS,
      { operatorToken: TOKEN },
    );
  });

  it('rejeita fora dos limites, mínimo acima do máximo, automático acima do máximo e campos extras', async () => {
    for (const patch of [
      { minCents: 99 },
      { maxCents: 100_000_001 },
      { minCents: 600_000 },
      { autoLimitCents: 600_000 },
      { autoLimitCents: -1 },
      { dailyCount: 0 },
      { dailyCount: 51 },
      { dailyCount: 2.5 },
      { feeFixedCents: 100_001 },
      { feeFixedCents: -1 },
      { feePercentBps: 10_001 },
      { feePercentBps: 1.5 },
      { enabled: 'sim' },
      { extra: true },
    ]) {
      expect(await saveWithdrawalSettingsAction({ ...WITHDRAWALS, ...patch }), JSON.stringify(patch)).toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
    expect(await saveWithdrawalSettingsAction({ ...WITHDRAWALS, feeFixedCents: undefined })).toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('erro de campo da API volta para a tela', async () => {
    apiRequest.mockResolvedValue({
      ok: false,
      status: 400,
      error: {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Payload inválido.',
        details: [{ field: 'minCents', message: 'O mínimo não pode passar do máximo.' }],
      },
    });
    expect(await saveWithdrawalSettingsAction(WITHDRAWALS)).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
      fieldErrors: { minCents: 'O mínimo não pode passar do máximo.' },
    });
  });
});

describe('ações do Mural', () => {
  const ID = '77777777-7777-4777-8777-777777777777';
  const DATA = [{ id: ID, name: 'Aviso' }];
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const BASE64 = Buffer.from(PNG).toString('base64');
  const MURAL = { name: '  Aviso  ', startsOn: '2026-10-14', endsOn: '2026-10-20', displayMode: 'ONCE' };
  const formOf = (fields: Record<string, string>, image?: File) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    if (image) form.set('image', image);
    return form;
  };
  const png = (bytes: Uint8Array<ArrayBuffer> = PNG, type = 'image/png') => new File([bytes], 'aviso.png', { type });
  const called = (method: string, path: string, body?: unknown) =>
    expect(apiRequest).toHaveBeenCalledWith('admin.localhost', method, path, body, { operatorToken: TOKEN });

  // O File do jsdom não tem arrayBuffer() (o do Node, que roda a action de verdade, tem).
  beforeAll(() => {
    if (typeof File.prototype.arrayBuffer === 'function') return;
    File.prototype.arrayBuffer = function (this: File) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
  });

  it('cadastra com a imagem em base64, altera sem imagem (mantém a atual) e exclui, com o token do operador', async () => {
    apiRequest.mockResolvedValue({ ok: true, status: 200, data: DATA });
    const body = { name: 'Aviso', startsOn: '2026-10-14', endsOn: '2026-10-20', displayMode: 'ONCE' };
    expect(await saveMuralAction(formOf(MURAL, png()))).toEqual({ ok: true, data: DATA });
    called('POST', '/v1/admin/murals', { ...body, image: BASE64 });
    expect(await saveMuralAction(formOf({ ...MURAL, id: ID, displayMode: 'ALWAYS' }))).toEqual({
      ok: true,
      data: DATA,
    });
    called('PUT', `/v1/admin/murals/${ID}`, { ...body, displayMode: 'ALWAYS' });
    // Arquivo vazio (campo sem escolha) = mantém a imagem.
    await saveMuralAction(formOf({ ...MURAL, id: ID }, new File([], '', { type: 'application/octet-stream' })));
    called('PUT', `/v1/admin/murals/${ID}`, body);
    expect(await deleteMuralAction(ID)).toEqual({ ok: true, data: DATA });
    called('DELETE', `/v1/admin/murals/${ID}`);
  });

  it('valida no servidor (FormData) sem chamar a API: campos, datas, imagem obrigatória, tamanho e formato', async () => {
    expect(await saveMuralAction({ ...MURAL })).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Dados inválidos.',
    });
    expect(await saveMuralAction(formOf({ ...MURAL, id: 'abc' }, png()))).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Dados inválidos.',
    });
    expect(await saveMuralAction(formOf({ ...MURAL, displayMode: 'NUNCA' }, png()))).toMatchObject({
      message: 'Dados inválidos.',
    });
    expect(await saveMuralAction(formOf({ ...MURAL, name: '   ' }, png()))).toMatchObject({
      fieldErrors: { name: 'Informe o nome.' },
    });
    expect(await saveMuralAction(formOf({ ...MURAL, name: 'x'.repeat(61) }, png()))).toMatchObject({
      fieldErrors: { name: 'No máximo 60 caracteres.' },
    });
    expect(await saveMuralAction(formOf({ ...MURAL, startsOn: '14/10/2026' }, png()))).toMatchObject({
      fieldErrors: { startsOn: 'Data inválida.' },
    });
    expect(await saveMuralAction(formOf({ ...MURAL, endsOn: '2026-10-13' }, png()))).toMatchObject({
      fieldErrors: { endsOn: 'A data final deve ser igual ou depois da inicial.' },
    });
    expect(await saveMuralAction(formOf(MURAL))).toMatchObject({
      fieldErrors: { image: 'Envie a imagem do mural.' },
    });
    expect(await saveMuralAction(formOf(MURAL, png(new Uint8Array(3 * 1024 * 1024 + 1))))).toMatchObject({
      fieldErrors: { image: 'Imagem acima de 3 MB.' },
    });
    expect(await saveMuralAction(formOf(MURAL, png(PNG, 'image/gif')))).toMatchObject({
      fieldErrors: { image: 'Use uma imagem PNG, JPG ou WebP.' },
    });
    const withText = formOf(MURAL);
    withText.set('image', 'abc');
    expect(await saveMuralAction(withText)).toMatchObject({ message: 'Dados inválidos.' });
    expect(await deleteMuralAction('abc')).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('sem sessão não chama a API; erros de campo e 404 da API viram mensagem para o operador', async () => {
    readOperatorToken.mockResolvedValueOnce(null);
    expect(await deleteMuralAction(ID)).toMatchObject({ ok: false, code: 'SESSION_INVALID' });
    expect(apiRequest).not.toHaveBeenCalled();

    apiRequest.mockResolvedValueOnce({
      ok: false,
      status: 400,
      error: {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Payload inválido.',
        details: [{ field: 'image', message: 'Use uma imagem PNG, JPG ou WebP.' }],
      },
    });
    expect(await saveMuralAction(formOf(MURAL, png()))).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Corrija os campos destacados.',
      fieldErrors: { image: 'Use uma imagem PNG, JPG ou WebP.' },
    });
    apiRequest.mockResolvedValueOnce({
      ok: false,
      status: 404,
      error: { statusCode: 404, code: 'NOT_FOUND', message: 'Mural não encontrado.' },
    });
    expect(await deleteMuralAction(ID)).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Mural não encontrado. Atualize a página.',
    });
  });
});

describe('ações da Personalização', () => {
  const called = (method: string, path: string, body?: unknown) =>
    expect(apiRequest).toHaveBeenCalledWith('admin.localhost', method, path, body, { operatorToken: TOKEN });

  // O File do jsdom não tem arrayBuffer() (o do Node, que roda a action de verdade, tem).
  beforeAll(() => {
    if (typeof File.prototype.arrayBuffer === 'function') return;
    File.prototype.arrayBuffer = function (this: File) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
  });

  describe('saveBrandingAction', () => {
    const FIELDS = {
      name: '  Trevo  ',
      primaryColor: '#df2120',
      secondaryColor: '#F4F1EA',
      inviteBarText: ' Indique ',
      inviteBarEnabled: '1',
      supportPhone: '(11) 98765-4321',
    };
    const BODY = {
      name: 'Trevo',
      primaryColor: '#DF2120',
      secondaryColor: '#F4F1EA',
      inviteBarText: 'Indique',
      inviteBarEnabled: true,
      supportPhone: '11987654321',
    };
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const formOf = (fields: Record<string, string>, logo?: File) => {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.set(key, value);
      if (logo) form.set('logo', logo);
      return form;
    };
    const png = (bytes: Uint8Array<ArrayBuffer> = PNG, type = 'image/png') => new File([bytes], 'logo.png', { type });

    it('envia os campos normalizados, a logo em base64 ou a remoção, e limpa o cache da banca', async () => {
      apiRequest.mockResolvedValue({ ok: true, status: 200, data: { name: 'Trevo' } });
      expect(await saveBrandingAction(formOf(FIELDS))).toEqual({ ok: true, data: { name: 'Trevo' } });
      called('PUT', '/v1/admin/branding', BODY);
      expect(invalidateTenantCache).toHaveBeenCalledTimes(1);

      await saveBrandingAction(formOf({ ...FIELDS, supportPhone: '', inviteBarEnabled: '0' }, png()));
      called('PUT', '/v1/admin/branding', {
        ...BODY,
        supportPhone: null,
        inviteBarEnabled: false,
        logo: Buffer.from(PNG).toString('base64'),
      });
      await saveBrandingAction(formOf({ ...FIELDS, removeLogo: '1' }));
      called('PUT', '/v1/admin/branding', { ...BODY, logo: null });
    });

    it('valida no servidor sem chamar a API: campos, logo (tamanho e formato) e formato da entrada', async () => {
      expect(await saveBrandingAction({ ...FIELDS })).toMatchObject({ message: 'Dados inválidos.' });
      expect(await saveBrandingAction(formOf({ ...FIELDS, inviteBarEnabled: 'sim' }))).toMatchObject({
        message: 'Dados inválidos.',
      });
      expect(
        await saveBrandingAction(
          formOf({ ...FIELDS, name: 'A', primaryColor: 'vermelho', inviteBarText: ' ', supportPhone: '1234' }),
        ),
      ).toEqual({
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Corrija os campos destacados.',
        fieldErrors: {
          name: 'No mínimo 2 caracteres.',
          primaryColor: 'Cor principal: use o formato #RRGGBB.',
          inviteBarText: 'Informe o texto da barra.',
          supportPhone: 'Informe DDD + número (10 ou 11 dígitos).',
        },
      });
      expect(await saveBrandingAction(formOf(FIELDS, png(new Uint8Array(3 * 1024 * 1024 + 1))))).toMatchObject({
        fieldErrors: { logo: 'Logo acima de 3 MB.' },
      });
      expect(await saveBrandingAction(formOf(FIELDS, png(PNG, 'image/svg+xml')))).toMatchObject({
        fieldErrors: { logo: 'Use uma imagem PNG, JPG ou WebP.' },
      });
      const withText = formOf(FIELDS);
      withText.set('logo', 'abc');
      expect(await saveBrandingAction(withText)).toMatchObject({ message: 'Dados inválidos.' });
      expect(apiRequest).not.toHaveBeenCalled();
      expect(invalidateTenantCache).not.toHaveBeenCalled();
    });

    it('sem sessão não chama a API; erro de campo da API volta para a tela', async () => {
      readOperatorToken.mockResolvedValueOnce(null);
      expect(await saveBrandingAction(formOf(FIELDS))).toMatchObject({ code: 'SESSION_INVALID' });
      expect(apiRequest).not.toHaveBeenCalled();

      apiRequest.mockResolvedValueOnce({
        ok: false,
        status: 400,
        error: {
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'x',
          details: [{ field: 'logo', message: 'Logo inválida.' }],
        },
      });
      expect(await saveBrandingAction(formOf(FIELDS, png()))).toEqual({
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Corrija os campos destacados.',
        fieldErrors: { logo: 'Logo inválida.' },
      });
      expect(invalidateTenantCache).not.toHaveBeenCalled();
    });
  });

  describe('saveHomeLayoutAction', () => {
    const LAYOUT = {
      blocks: [
        { id: 'support', visible: false, cards: [] },
        { id: 'draw', visible: true, cards: [] },
        {
          id: 'primary',
          visible: true,
          cards: [
            { id: 'fazendinha', visible: true },
            { id: 'loterias', visible: false },
          ],
        },
        { id: 'utility', visible: true, cards: [{ id: 'horoscopo', visible: true }] },
        { id: 'casino', visible: true, cards: [] },
        { id: 'games', visible: true, cards: [] },
      ],
    };

    it('envia o layout para a API com o token do operador', async () => {
      apiRequest.mockResolvedValue({ ok: true, status: 200, data: LAYOUT });
      expect(await saveHomeLayoutAction(LAYOUT)).toEqual({ ok: true, data: LAYOUT });
      called('PUT', '/v1/admin/branding/home', LAYOUT);
    });

    it('rejeita formato inválido sem chamar a API; sem sessão também não', async () => {
      for (const input of [
        null,
        { blocks: LAYOUT.blocks.slice(1) },
        { blocks: [{ ...LAYOUT.blocks[0], id: 'outro' }, ...LAYOUT.blocks.slice(1)] },
        { blocks: [{ ...LAYOUT.blocks[0], visible: 'sim' }, ...LAYOUT.blocks.slice(1)] },
        { ...LAYOUT, extra: 1 },
      ]) {
        expect(await saveHomeLayoutAction(input), JSON.stringify(input)).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
      readOperatorToken.mockResolvedValueOnce(null);
      expect(await saveHomeLayoutAction(LAYOUT)).toMatchObject({ code: 'SESSION_INVALID' });
      expect(apiRequest).not.toHaveBeenCalled();
    });
  });

  describe('setReferralRateAction', () => {
    it('envia o percentual em centésimos; valida de 0 a 100% (inteiro)', async () => {
      apiRequest.mockResolvedValue({ ok: true, status: 200, data: { referralCommissionBps: 250 } });
      expect(await setReferralRateAction(250)).toEqual({ ok: true, data: { referralCommissionBps: 250 } });
      called('PUT', '/v1/admin/commissions/settings', { referralCommissionBps: 250 });
      await setReferralRateAction(0);
      called('PUT', '/v1/admin/commissions/settings', { referralCommissionBps: 0 });
      apiRequest.mockClear();

      for (const input of [-1, 10_001, 2.5, '250', null]) {
        expect(await setReferralRateAction(input), String(input)).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
      expect(apiRequest).not.toHaveBeenCalled();
    });

    it('sem permissão: mensagem pronta', async () => {
      apiRequest.mockResolvedValue({
        ok: false,
        status: 403,
        error: { statusCode: 403, code: 'FORBIDDEN', message: 'x' },
      });
      expect(await setReferralRateAction(300)).toMatchObject({
        code: 'FORBIDDEN',
        message: 'Sem permissão para esta ação.',
      });
    });
  });
});
