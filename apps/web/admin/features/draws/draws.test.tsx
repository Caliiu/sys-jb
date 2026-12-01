import { type AdminDraw, type AdminDrawsResponse, drawDateOf, weekdayOfDate } from '@sysjb/contracts';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/configuracoes/loterias',
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const toast = { success: vi.fn(), error: vi.fn() };
vi.mock('sonner', () => ({ toast }));

const actions = {
  saveDrawAction: vi.fn(),
  deleteDrawAction: vi.fn(),
  createDrawExceptionAction: vi.fn(),
  deleteDrawExceptionAction: vi.fn(),
};
vi.mock('@/app/admin/actions', () => ({
  saveDrawAction: (...args: unknown[]) => actions.saveDrawAction(...args),
  deleteDrawAction: (...args: unknown[]) => actions.deleteDrawAction(...args),
  createDrawExceptionAction: (...args: unknown[]) => actions.createDrawExceptionAction(...args),
  deleteDrawExceptionAction: (...args: unknown[]) => actions.deleteDrawExceptionAction(...args),
}));

const gate = { ok: true as const, session: { operator: { permissions: [] as string[] } } };
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { listDraws: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { Draws } = await import('./index');
const { default: DrawsPage } = await import('@/app/admin/(panel)/configuracoes/loterias/page');

const NOW = new Date().toISOString();

const RIO_09: AdminDraw = {
  id: '11111111-1111-4111-8111-111111111111',
  group: 'RIO',
  name: 'LT PT RIO 09HS',
  code: 'PT09',
  hour: 9,
  drawTime: '09:20',
  closesAt: '09:15',
  weekdays: [1, 2, 3, 4, 5, 6],
  games: ['lotteries', 'fazendinha'],
  result: { lottery: 'rj', extraction: 9 },
  active: true,
  sortOrder: 10,
  hasBets: true,
};
const RIO_11: AdminDraw = {
  ...RIO_09,
  id: '22222222-2222-4222-8222-222222222222',
  name: 'LT PT RIO 11HS',
  code: 'PT11',
  hour: 11,
  drawTime: '11:20',
  closesAt: '11:10',
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  result: null,
  active: false,
  sortOrder: 20,
  hasBets: false,
};
const FEDERAL: AdminDraw = {
  ...RIO_09,
  id: '33333333-3333-4333-8333-333333333333',
  group: 'FEDERAL',
  name: 'LT FEDERAL 19HS',
  code: 'FED19',
  hour: 19,
  drawTime: '19:00',
  closesAt: '18:30',
  weekdays: [3, 6],
  games: ['lotteries'],
  result: null,
  sortOrder: 30,
  hasBets: false,
};

const TOMORROW = drawDateOf(NOW, 1);
const DATA: AdminDrawsResponse = {
  draws: [RIO_09, RIO_11, FEDERAL],
  exceptions: [
    {
      id: '44444444-4444-4444-8444-444444444444',
      date: TOMORROW,
      drawId: null,
      kind: 'CANCEL',
      drawName: null,
      note: 'Feriado',
      createdAt: NOW,
    },
  ],
};

/** Próxima data (a partir de amanhã) no dia da semana pedido. */
const nextWeekday = (weekday: number) => {
  for (let offset = 1; offset <= 7; offset++) {
    const date = drawDateOf(NOW, offset);
    if (weekdayOfDate(date) === weekday) return date;
  }
  throw new Error('sem data');
};

const card = (label: string) => screen.getByRole('region', { name: label });
/** Cabeçalho do card (o botão que abre/fecha): "RIO: 2 loterias · …". */
const toggle = (label: string) => within(card(label)).getByRole('button', { name: new RegExp(`^${label}: `) });
const expand = (label: string) => userEvent.click(toggle(label));
const cardTitles = () =>
  screen
    .queryAllByRole('button', { name: /^\S+: \d+ loteria/ })
    .map((button) => button.getAttribute('aria-label')?.split(':')[0]);
const rowNames = () => screen.queryAllByRole('rowheader').map((cell) => cell.querySelector('span')?.textContent);
const sheet = () => screen.getByRole('dialog');
const pick = async (combobox: HTMLElement, option: string) => {
  await userEvent.click(combobox);
  await userEvent.click(screen.getByRole('option', { name: option }));
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  gate.session.operator.permissions = [];
});

describe('Loterias: cards por categoria', () => {
  it('começam recolhidos, com o resumo; abrir mostra a tabela com horário, venda, dias, jogos, resultado e situação', async () => {
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    expect(screen.getByRole('heading', { name: 'Loterias', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/3 cadastradas, 2 ativas/)).toBeInTheDocument();
    expect(cardTitles()).toEqual(['RIO', 'FEDERAL']);
    expect(toggle('RIO')).toHaveTextContent('2 loterias · 1 ativa · 1 sem resultado');
    expect(toggle('FEDERAL')).toHaveTextContent('1 loteria · 1 ativa · 1 sem resultado');
    expect(toggle('RIO')).toHaveAttribute('aria-expanded', 'false');
    expect(rowNames()).toEqual([]);

    await expand('RIO');
    expect(toggle('RIO')).toHaveAttribute('aria-expanded', 'true');
    const rio = within(card('RIO')).getByRole('table', { name: 'Loterias RIO' });
    const row09 = within(rio).getByRole('row', { name: /LT PT RIO 09HS/ });
    expect(row09).toHaveTextContent('PT09');
    expect(row09).toHaveTextContent('09:20');
    expect(row09).toHaveTextContent('09:155 min antes');
    expect(row09).toHaveTextContent('Seg–Sáb');
    expect(row09).toHaveTextContent('Loterias 1/7 · Fazendinha');
    expect(row09).toHaveTextContent('PT Rio de Janeiro');
    expect(row09).toHaveTextContent('Ativa');
    const row11 = within(rio).getByRole('row', { name: /LT PT RIO 11HS/ });
    expect(row11).toHaveTextContent('Todos os dias');
    expect(row11).toHaveTextContent('Sem resultado');
    expect(row11).toHaveTextContent('Inativa');
    expect(rowNames()).toEqual(['LT PT RIO 09HS', 'LT PT RIO 11HS']);
    // Com pules vendidas, Excluir fica desabilitado (com a explicação na dica).
    expect(within(row09).getByRole('button', { name: 'Excluir LT PT RIO 09HS' })).toBeDisabled();
    expect(within(row11).getByRole('button', { name: 'Excluir LT PT RIO 11HS' })).toBeEnabled();

    // Teclado: Enter no cabeçalho fecha de novo.
    toggle('RIO').focus();
    await userEvent.keyboard('{Enter}');
    expect(toggle('RIO')).toHaveAttribute('aria-expanded', 'false');
    expect(rowNames()).toEqual([]);

    const exceptions = screen.getByRole('region', { name: 'Exceções de data' });
    const [, row] = within(exceptions).getAllByRole('row');
    expect(row).toHaveTextContent(`${TOMORROW.split('-').reverse().join('/')}Sem sorteioTodasFeriado`);
  });

  it('expandir/recolher todas; lembra as abertas no navegador', async () => {
    const { unmount } = render(<Draws data={DATA} canManage nowIso={NOW} />);
    await userEvent.click(screen.getByRole('button', { name: 'Expandir todas' }));
    expect(rowNames()).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Recolher todas' }));
    expect(rowNames()).toEqual([]);
    await expand('FEDERAL');
    unmount();

    render(<Draws data={DATA} canManage nowIso={NOW} />);
    expect(toggle('FEDERAL')).toHaveAttribute('aria-expanded', 'true');
    expect(toggle('RIO')).toHaveAttribute('aria-expanded', 'false');
    expect(rowNames()).toEqual(['LT FEDERAL 19HS']);
  });

  it('filtros: só os cards com resultado, abertos sozinhos; nenhum = aviso', async () => {
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    const filters = screen.getByRole('search', { name: 'Filtros' });
    await pick(within(filters).getByRole('combobox', { name: 'Categoria' }), 'FEDERAL');
    expect(cardTitles()).toEqual(['FEDERAL']);
    expect(rowNames()).toEqual(['LT FEDERAL 19HS']);

    await pick(within(filters).getByRole('combobox', { name: 'Categoria' }), 'Todas as categorias');
    await pick(within(filters).getByRole('combobox', { name: 'Situação' }), 'Inativas');
    expect(cardTitles()).toEqual(['RIO']);
    expect(toggle('RIO')).toHaveAttribute('aria-expanded', 'true');
    expect(rowNames()).toEqual(['LT PT RIO 11HS']);
    // O resumo continua sendo o da categoria inteira.
    expect(toggle('RIO')).toHaveTextContent('2 loterias · 1 ativa');

    await pick(within(filters).getByRole('combobox', { name: 'Situação' }), 'Ativas');
    await userEvent.type(within(filters).getByRole('searchbox', { name: 'Busca' }), 'fed19');
    expect(cardTitles()).toEqual(['FEDERAL']);
    expect(rowNames()).toEqual(['LT FEDERAL 19HS']);
    await userEvent.type(within(filters).getByRole('searchbox', { name: 'Busca' }), 'x');
    expect(cardTitles()).toEqual([]);
    expect(screen.getByText('Nenhuma loteria encontrada.')).toBeInTheDocument();

    await userEvent.click(within(filters).getByRole('button', { name: 'Limpar' }));
    expect(cardTitles()).toEqual(['RIO', 'FEDERAL']);
    expect(rowNames()).toEqual([]);
  });

  it('"Nova loteria" do card já vem com a categoria', async () => {
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    await userEvent.click(within(card('FEDERAL')).getByRole('button', { name: 'Nova loteria em FEDERAL' }));
    const form = within(sheet()).getByRole('form', { name: 'Nova loteria' });
    expect(within(form).getByLabelText('Categoria')).toHaveValue('FEDERAL');
  });
});

describe('Loterias: cadastro e edição', () => {
  it('nova loteria: valida, converte os minutos no horário de venda e salva', async () => {
    const saved: AdminDrawsResponse = { ...DATA, draws: [...DATA.draws] };
    actions.saveDrawAction.mockResolvedValue({ ok: true, data: saved });
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    await userEvent.click(screen.getByRole('button', { name: 'Nova loteria' }));
    const form = within(sheet()).getByRole('form', { name: 'Nova loteria' });
    expect(within(form).getByText(/Com “FEDERAL” no nome/)).toBeInTheDocument();
    expect(within(form).getByText(/Sem a fonte do resultado/)).toBeInTheDocument();

    // Vazio: os erros de cada campo, sem chamar a API.
    await userEvent.click(within(form).getByRole('button', { name: 'Cadastrar loteria' }));
    expect(within(form).getByText('Informe a categoria.')).toBeInTheDocument();
    expect(within(form).getByText('Informe o nome da loteria.')).toBeInTheDocument();
    expect(within(form).getByText('Informe o horário (HH:MM).')).toBeInTheDocument();
    expect(actions.saveDrawAction).not.toHaveBeenCalled();

    await userEvent.type(within(form).getByLabelText('Categoria'), 'rio');
    await userEvent.type(within(form).getByLabelText('Nome da Loteria'), 'lt pt rio 14hs');
    await userEvent.type(within(form).getByLabelText('Código'), 'pt-14');
    expect(within(form).getByLabelText('Código')).toHaveValue('PT14');
    fireEvent.change(within(form).getByLabelText('Horário'), { target: { value: '00:20' } });
    const limit = within(form).getByLabelText('Limite (minutos antes)');
    await userEvent.clear(limit);
    await userEvent.type(limit, '21');
    // Passaria da meia-noite.
    await userEvent.click(within(form).getByRole('button', { name: 'Cadastrar loteria' }));
    expect(within(form).getByText(/não pode fechar antes da meia-noite/)).toBeInTheDocument();
    expect(actions.saveDrawAction).not.toHaveBeenCalled();

    fireEvent.change(within(form).getByLabelText('Horário'), { target: { value: '14:20' } });
    await userEvent.clear(limit);
    await userEvent.type(limit, '10');
    expect(within(form).getByText('Venda até 14:10.')).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Domingo' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Loterias 1/10' }));
    await pick(within(form).getByRole('combobox', { name: 'Resultado (fonte)' }), 'PT Rio de Janeiro 14h');
    expect(within(form).queryByText(/Sem a fonte do resultado/)).toBeNull();
    await userEvent.click(within(form).getByRole('button', { name: 'Cadastrar loteria' }));

    expect(actions.saveDrawAction).toHaveBeenCalledExactlyOnceWith(null, {
      group: 'RIO',
      name: 'LT PT RIO 14HS',
      code: 'PT14',
      drawTime: '14:20',
      closesAt: '14:10',
      weekdays: [1, 2, 3, 4, 5, 6],
      games: ['lotteries', 'lotteries10', 'fazendinha'],
      result: { lottery: 'rj', extraction: 14 },
      active: true,
      sortOrder: 40,
    });
    expect(toast.success).toHaveBeenCalledWith('Loteria cadastrada.');
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    // Muitos passos de digitação: folga para a suíte inteira em paralelo.
  }, 20_000);

  it('edição: minutos vêm do horário de venda; sem pules, tudo editável; erro de campo da API aparece', async () => {
    actions.saveDrawAction.mockResolvedValue({
      ok: false,
      code: 'CONFLICT',
      message: 'Já existe uma loteria com este código.',
      fieldErrors: { code: 'Já existe um sorteio com este código.' },
    });
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    await expand('RIO');
    await userEvent.click(screen.getByRole('button', { name: 'Editar LT PT RIO 11HS' }));
    const form = within(sheet()).getByRole('form', { name: 'Editar LT PT RIO 11HS' });
    expect(within(form).getByLabelText('Nome da Loteria')).toBeEnabled();
    expect(within(form).getByLabelText('Limite (minutos antes)')).toHaveValue('10');
    expect(within(form).getByRole('switch', { name: 'Ativa' })).not.toBeChecked();
    expect(within(form).getByRole('button', { name: 'Domingo' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(within(form).getByRole('switch', { name: 'Ativa' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));
    expect(actions.saveDrawAction).toHaveBeenCalledWith(
      RIO_11.id,
      expect.objectContaining({ name: 'LT PT RIO 11HS', closesAt: '11:10', active: true }),
    );
    expect(within(form).getByText('Já existe um sorteio com este código.')).toBeInTheDocument();
    expect(within(form).getByLabelText('Código')).toHaveAttribute('aria-invalid', 'true');
  });

  it('com pules vendidas: nome travado e a hora não muda (só os minutos); recusa da API aparece', async () => {
    actions.saveDrawAction.mockResolvedValue({
      ok: false,
      code: 'DRAW_HAS_BETS',
      message: 'Há apostas vendidas para este sorteio. Não é possível fazer esta alteração antes da apuração.',
    });
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    await expand('RIO');
    await userEvent.click(screen.getByRole('button', { name: 'Editar LT PT RIO 09HS' }));
    const form = within(sheet()).getByRole('form', { name: 'Editar LT PT RIO 09HS' });
    expect(within(form).getByText(/já tem pules vendidas/)).toBeInTheDocument();
    expect(within(form).getByLabelText('Nome da Loteria')).toBeDisabled();
    expect(within(form).getByText('Travado: já há pules vendidas com este nome.')).toBeInTheDocument();
    expect(within(form).getByText(/Hora travada em 09h/)).toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText('Horário'), { target: { value: '10:20' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));
    expect(within(form).getByText(/a hora do sorteio fica em 09h/)).toBeInTheDocument();
    expect(actions.saveDrawAction).not.toHaveBeenCalled();

    fireEvent.change(within(form).getByLabelText('Horário'), { target: { value: '09:40' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Segunda' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }));
    expect(actions.saveDrawAction).toHaveBeenCalledWith(
      RIO_09.id,
      expect.objectContaining({
        name: 'LT PT RIO 09HS',
        drawTime: '09:40',
        closesAt: '09:35',
        weekdays: [2, 3, 4, 5, 6],
      }),
    );
    expect(within(form).getByText(/Há apostas vendidas para este sorteio/)).toBeInTheDocument();
  });
});

describe('Loterias: exclusão', () => {
  it('confirma antes de excluir; a recusa da API (pules vendidas) aparece no diálogo', async () => {
    actions.deleteDrawAction.mockResolvedValueOnce({
      ok: false,
      code: 'DRAW_HAS_BETS',
      message: 'Há apostas vendidas para este sorteio.',
    });
    actions.deleteDrawAction.mockResolvedValueOnce({ ok: true, data: { ...DATA, draws: [RIO_09, FEDERAL] } });
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    await expand('RIO');
    await userEvent.click(screen.getByRole('button', { name: 'Excluir LT PT RIO 11HS' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Excluir LT PT RIO 11HS?');
    expect(actions.deleteDrawAction).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(actions.deleteDrawAction).toHaveBeenCalledWith(RIO_11.id);
    expect(await within(dialog).findByText('Há apostas vendidas para este sorteio.')).toBeInTheDocument();

    await userEvent.click(await within(dialog).findByRole('button', { name: 'Excluir' }));
    expect(toast.success).toHaveBeenCalledWith('Loteria excluída.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(rowNames()).toEqual(['LT PT RIO 09HS']);
    expect(toggle('RIO')).toHaveTextContent('1 loteria · 1 ativa');
  });
});

describe('Loterias: exceções de data', () => {
  const exceptions = () => screen.getByRole('region', { name: 'Exceções de data' });

  it('nova exceção: regras da loteria e do dia; salva e mostra o erro de campo da API', async () => {
    const monday = nextWeekday(1);
    const sunday = nextWeekday(0);
    actions.createDrawExceptionAction.mockResolvedValueOnce({
      ok: false,
      code: 'CONFLICT',
      message: 'Corrija os campos destacados.',
      fieldErrors: { date: 'Já existe uma exceção para esta data e sorteio.' },
    });
    actions.createDrawExceptionAction.mockResolvedValueOnce({ ok: true, data: DATA });
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    await userEvent.click(within(exceptions()).getByRole('button', { name: 'Nova exceção' }));
    const dialog = screen.getByRole('dialog', { name: 'Nova exceção' });
    const add = async () => userEvent.click(await within(dialog).findByRole('button', { name: 'Adicionar exceção' }));

    await add();
    expect(within(dialog).getByText('Informe a data.')).toBeInTheDocument();

    // Extra: precisa da loteria e de um dia em que ela não corre.
    await pick(within(dialog).getByRole('combobox', { name: 'Tipo' }), 'Sorteio extra');
    fireEvent.change(within(dialog).getByLabelText('Data'), { target: { value: monday } });
    await add();
    expect(within(dialog).getByText('Escolha a loteria do sorteio extra.')).toBeInTheDocument();
    await pick(within(dialog).getByRole('combobox', { name: 'Loteria' }), 'LT PT RIO 09HS (09:20)');
    await add();
    expect(within(dialog).getByText('A loteria já corre nesse dia da semana.')).toBeInTheDocument();
    expect(actions.createDrawExceptionAction).not.toHaveBeenCalled();

    // Sem sorteio de uma loteria: só num dia em que ela corre.
    await pick(within(dialog).getByRole('combobox', { name: 'Tipo' }), 'Sem sorteio');
    fireEvent.change(within(dialog).getByLabelText('Data'), { target: { value: sunday } });
    await add();
    expect(within(dialog).getByText('A loteria não corre nesse dia da semana.')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Data'), { target: { value: monday } });
    await userEvent.type(within(dialog).getByLabelText('Observação'), 'Manutenção');
    await add();
    expect(actions.createDrawExceptionAction).toHaveBeenLastCalledWith({
      date: monday,
      kind: 'CANCEL',
      drawId: RIO_09.id,
      note: 'Manutenção',
    });
    expect(await within(dialog).findByText('Já existe uma exceção para esta data e sorteio.')).toBeInTheDocument();

    await add();
    expect(toast.success).toHaveBeenCalledWith('Exceção cadastrada.');
    expect(screen.queryByRole('dialog', { name: 'Nova exceção' })).toBeNull();
  });

  it('remove com confirmação', async () => {
    actions.deleteDrawExceptionAction.mockResolvedValue({ ok: true, data: { ...DATA, exceptions: [] } });
    render(<Draws data={DATA} canManage nowIso={NOW} />);
    await userEvent.click(within(exceptions()).getByRole('button', { name: /Remover exceção/ }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Sem sorteio em');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(actions.deleteDrawExceptionAction).toHaveBeenCalledWith(DATA.exceptions[0]!.id);
    expect(toast.success).toHaveBeenCalledWith('Exceção removida.');
    expect(within(exceptions()).getByText('Nenhuma exceção programada.')).toBeInTheDocument();
  });
});

describe('Loterias: permissões e página', () => {
  it('só consulta sem draws.manage: sem Nova loteria, Ações, Nova exceção nem remover', async () => {
    render(<Draws data={DATA} canManage={false} nowIso={NOW} />);
    await userEvent.click(screen.getByRole('button', { name: 'Expandir todas' }));
    expect(screen.getByText(/Somente consulta/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nova loteria' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Ações' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Editar|Excluir|Remover|Nova exceção|Nova loteria/ })).toBeNull();
    expect(rowNames()).toHaveLength(3);
  });

  it('página: sem draws.read, acesso negado (sem chamar a API)', async () => {
    render(await DrawsPage());
    expect(screen.getByText(/acesso|permiss/i)).toBeInTheDocument();
    expect(api.listDraws).not.toHaveBeenCalled();
  });

  it('página: carrega a lista e passa a permissão de gerenciar', async () => {
    api.listDraws.mockResolvedValue({ ok: true, status: 200, data: DATA });
    gate.session.operator.permissions = ['draws.read'];
    const { unmount } = render(await DrawsPage());
    expect(screen.getByRole('heading', { name: 'Loterias', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nova loteria' })).toBeNull();
    unmount();

    gate.session.operator.permissions = ['draws.read', 'draws.manage'];
    render(await DrawsPage());
    expect(screen.getByRole('button', { name: 'Nova loteria' })).toBeInTheDocument();
  });

  it('página: falha da API vira aviso', async () => {
    api.listDraws.mockResolvedValue({
      ok: false,
      status: 500,
      error: { statusCode: 500, code: 'INTERNAL_ERROR', message: 'x' },
    });
    gate.session.operator.permissions = ['draws.read'];
    render(await DrawsPage());
    expect(screen.getByText('Não foi possível carregar as loterias')).toBeInTheDocument();
  });
});
