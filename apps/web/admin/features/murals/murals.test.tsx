import { type AdminMural, type PublicTenant, drawDateOf } from '@sysjb/contracts';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/configuracoes/mural',
  unauthorized: () => {
    throw new Error('unauthorized');
  },
}));

const toast = { success: vi.fn(), error: vi.fn() };
vi.mock('sonner', () => ({ toast }));

const actions = { saveMuralAction: vi.fn(), deleteMuralAction: vi.fn() };
vi.mock('@/app/admin/actions', () => ({
  saveMuralAction: (...args: unknown[]) => actions.saveMuralAction(...args),
  deleteMuralAction: (...args: unknown[]) => actions.deleteMuralAction(...args),
}));

const TENANT: PublicTenant = {
  name: 'Banca Trevo',
  slug: 'trevo',
  logoUrl: null,
  primaryColor: '#0a7d32',
  secondaryColor: '#111111',
  inviteBarText: 'Indique um amigo',
  inviteBarEnabled: true,
  supportPhone: null,
};
const gate = {
  ok: true as const,
  session: { operator: { permissions: [] as string[] }, tenant: TENANT, hostname: 'admin.localhost', token: 't' },
};
vi.mock('@/lib/admin/admin-context', () => ({
  requireAdmin: async () => gate,
  can: (operator: { permissions: string[] }, permission: string) => operator.permissions.includes(permission),
}));
const api = { listMurals: vi.fn() };
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: api }));

const { Murals } = await import('./index');
const { default: MuralsPage } = await import('@/app/admin/(panel)/configuracoes/mural/page');

const NOW = new Date().toISOString();
const TODAY = drawDateOf(NOW, 0);
const day = (offset: number) => drawDateOf(NOW, offset);
const br = (date: string) => date.split('-').reverse().join('/');

const LIVE: AdminMural = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Raspadinha da Sorte',
  startsOn: day(-2),
  endsOn: day(5),
  displayMode: 'ONCE',
  imageType: 'image/png',
  imageBytes: 200 * 1024,
  viewsCount: 1234,
  version: 'v1',
  createdAt: NOW,
  updatedAt: NOW,
};
const SCHEDULED: AdminMural = {
  ...LIVE,
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Promoção de Natal',
  startsOn: day(3),
  endsOn: day(10),
  displayMode: 'ALWAYS',
  viewsCount: 0,
  version: 'v2',
};
const ENDED: AdminMural = {
  ...LIVE,
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Copa',
  startsOn: day(-10),
  endsOn: day(-1),
  version: 'v3',
};
const MURALS = [LIVE, SCHEDULED, ENDED];

const png = (name = 'aviso.png', size = 1024) => new File([new Uint8Array(size)], name, { type: 'image/png' });
const sheet = () => screen.getByRole('dialog');
const imageInput = () => sheet().querySelector<HTMLInputElement>('input[type="file"]')!;
const sentForm = () => actions.saveMuralAction.mock.calls[0]![0] as FormData;

const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:mural-local');
  URL.revokeObjectURL = vi.fn();
});
afterAll(() => {
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
});

beforeEach(() => {
  vi.clearAllMocks();
  gate.session.operator.permissions = [];
});

describe('Mural: lista', () => {
  it('mostra miniatura, vigência, exibição, quem já viu e a situação (No ar, Agendado, Encerrado)', () => {
    render(<Murals murals={MURALS} canManage today={TODAY} tenant={TENANT} />);
    expect(screen.getByRole('heading', { name: 'Mural', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('3 cadastrados · 1 no ar')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Murais cadastrados' });
    const live = within(table).getByRole('row', { name: /Raspadinha da Sorte/ });
    expect(live).toHaveTextContent(`${br(LIVE.startsOn)} a ${br(LIVE.endsOn)}`);
    expect(live).toHaveTextContent('Apenas uma vez');
    expect(live).toHaveTextContent('1.234 jogador(es)');
    expect(live).toHaveTextContent('No ar');
    expect(live.querySelector('img')).toHaveAttribute('src', `/configuracoes/mural/${LIVE.id}/imagem?v=v1`);
    const scheduled = within(table).getByRole('row', { name: /Promoção de Natal/ });
    expect(scheduled).toHaveTextContent('Sempre');
    expect(scheduled).toHaveTextContent('—');
    expect(scheduled).toHaveTextContent('Agendado');
    expect(within(table).getByRole('row', { name: /Copa/ })).toHaveTextContent('Encerrado');
  });

  it('sem murais: aviso', () => {
    render(<Murals murals={[]} canManage today={TODAY} tenant={TENANT} />);
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum mural cadastrado.');
  });

  it('visualizar abre a pré-visualização na tela do jogador com a imagem salva', async () => {
    render(<Murals murals={MURALS} canManage={false} today={TODAY} tenant={TENANT} />);
    await userEvent.click(screen.getByRole('button', { name: 'Visualizar Copa' }));
    const dialog = screen.getByRole('dialog', { name: 'Copa' });
    expect(within(dialog).getByTestId('mural-preview-image')).toHaveAttribute(
      'src',
      `/configuracoes/mural/${ENDED.id}/imagem?v=v3`,
    );
    expect(dialog).toHaveTextContent('Indique um amigo');
  });
});

describe('Mural: cadastro e edição', () => {
  it('cadastra com imagem: valida, mostra a prévia e envia FormData com o arquivo', async () => {
    actions.saveMuralAction.mockResolvedValue({ ok: true, data: [...MURALS] });
    render(<Murals murals={MURALS} canManage today={TODAY} tenant={TENANT} />);
    await userEvent.click(screen.getByRole('button', { name: 'Novo mural' }));
    expect(sheet()).toHaveTextContent('Sua imagem aqui');

    await userEvent.click(within(sheet()).getByRole('button', { name: 'Cadastrar mural' }));
    expect(actions.saveMuralAction).not.toHaveBeenCalled();
    expect(within(sheet()).getByText('Informe o nome.')).toBeInTheDocument();
    expect(within(sheet()).getByText('Envie a imagem do mural.')).toBeInTheDocument();

    await userEvent.type(within(sheet()).getByLabelText('Nome do mural'), '  Bônus de sexta ');
    await userEvent.click(within(sheet()).getByRole('radio', { name: /Sempre/ }));
    const file = png();
    await userEvent.upload(imageInput(), file);
    expect(sheet()).toHaveTextContent('aviso.png');
    expect(within(sheet()).getByTestId('mural-preview-image')).toHaveAttribute('src', 'blob:mural-local');
    expect(sheet()).toHaveTextContent('Pré-visualização: Bônus de sexta');

    await userEvent.click(within(sheet()).getByRole('button', { name: 'Cadastrar mural' }));
    const form = sentForm();
    expect(form.get('id')).toBeNull();
    expect(form.get('name')).toBe('Bônus de sexta');
    expect(form.get('startsOn')).toBe(TODAY);
    expect(form.get('endsOn')).toBe(TODAY);
    expect(form.get('displayMode')).toBe('ALWAYS');
    expect(form.get('image')).toBe(file);
    expect(toast.success).toHaveBeenCalledWith('Mural cadastrado.');
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('recusa arquivo de outro formato ou acima de 3 MB (sem chamar a action)', async () => {
    render(<Murals murals={MURALS} canManage today={TODAY} tenant={TENANT} />);
    await userEvent.click(screen.getByRole('button', { name: 'Novo mural' }));
    fireEvent.change(imageInput(), { target: { files: [new File(['x'], 'doc.gif', { type: 'image/gif' })] } });
    expect(within(sheet()).getByText('Use uma imagem PNG, JPG ou WebP.')).toBeInTheDocument();
    fireEvent.change(imageInput(), { target: { files: [png('grande.png', 3 * 1024 * 1024 + 1)] } });
    expect(within(sheet()).getByText('Imagem acima de 3 MB.')).toBeInTheDocument();
    expect(sheet()).not.toHaveTextContent('grande.png');
    expect(actions.saveMuralAction).not.toHaveBeenCalled();
  });

  it('valida as datas: final antes da inicial', async () => {
    render(<Murals murals={MURALS} canManage today={TODAY} tenant={TENANT} />);
    await userEvent.click(screen.getByRole('button', { name: 'Novo mural' }));
    await userEvent.type(within(sheet()).getByLabelText('Nome do mural'), 'Aviso');
    await userEvent.upload(imageInput(), png());
    fireEvent.change(within(sheet()).getByLabelText('Data inicial'), { target: { value: br(day(5)) } });
    // A data final acompanha a inicial; voltar a final para antes dela é recusado.
    expect(within(sheet()).getByLabelText('Data final')).toHaveValue(br(day(5)));
    fireEvent.change(within(sheet()).getByLabelText('Data final'), { target: { value: br(day(4)) } });
    await userEvent.click(within(sheet()).getByRole('button', { name: 'Cadastrar mural' }));
    expect(within(sheet()).getByText('A data final deve ser igual ou depois da inicial.')).toBeInTheDocument();
    expect(actions.saveMuralAction).not.toHaveBeenCalled();
  });

  it('edição sem arquivo novo mantém a imagem (sem campo image); mostra os erros de campo da API', async () => {
    actions.saveMuralAction
      .mockResolvedValueOnce({
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Corrija os campos destacados.',
        fieldErrors: { endsOn: 'A data final já passou.' },
      })
      .mockResolvedValueOnce({ ok: true, data: [{ ...ENDED, name: 'Copa 2026' }] });
    render(<Murals murals={MURALS} canManage today={TODAY} tenant={TENANT} />);
    await userEvent.click(screen.getByRole('button', { name: 'Editar Copa' }));
    expect(within(sheet()).getByLabelText('Nome do mural')).toHaveValue('Copa');
    expect(within(sheet()).getByTestId('mural-preview-image')).toHaveAttribute(
      'src',
      `/configuracoes/mural/${ENDED.id}/imagem?v=v3`,
    );
    expect(sheet()).toHaveTextContent('Sem arquivo novo, a imagem atual continua (200 KB).');

    // Mural encerrado: renomear sem mudar a data final passa na tela.
    const name = within(sheet()).getByLabelText('Nome do mural');
    await userEvent.clear(name);
    await userEvent.type(name, 'Copa 2026');
    await userEvent.click(within(sheet()).getByRole('button', { name: 'Salvar alterações' }));
    const form = sentForm();
    expect(form.get('id')).toBe(ENDED.id);
    expect(form.get('name')).toBe('Copa 2026');
    expect(form.get('endsOn')).toBe(ENDED.endsOn);
    expect(form.has('image')).toBe(false);
    expect(await within(sheet()).findByText('A data final já passou.')).toBeInTheDocument();
    expect(within(sheet()).getByText('Corrija os campos destacados.')).toBeInTheDocument();

    await userEvent.click(await within(sheet()).findByRole('button', { name: 'Salvar alterações' }));
    expect(toast.success).toHaveBeenCalledWith('Mural alterado.');
    expect(screen.getByRole('row', { name: /Copa 2026/ })).toBeInTheDocument();
  });

  it('edição com arquivo novo envia a imagem; "Manter a imagem atual" desfaz a troca', async () => {
    actions.saveMuralAction.mockResolvedValue({ ok: true, data: MURALS });
    render(<Murals murals={MURALS} canManage today={TODAY} tenant={TENANT} />);
    await userEvent.click(screen.getByRole('button', { name: 'Editar Raspadinha da Sorte' }));
    await userEvent.upload(imageInput(), png('novo.png'));
    expect(within(sheet()).getByTestId('mural-preview-image')).toHaveAttribute('src', 'blob:mural-local');
    await userEvent.click(within(sheet()).getByRole('button', { name: 'Manter a imagem atual' }));
    expect(within(sheet()).getByTestId('mural-preview-image')).toHaveAttribute(
      'src',
      `/configuracoes/mural/${LIVE.id}/imagem?v=v1`,
    );
    const file = png('novo.png');
    await userEvent.upload(imageInput(), file);
    await userEvent.click(within(sheet()).getByRole('button', { name: 'Salvar alterações' }));
    expect(sentForm().get('image')).toBe(file);
  });

  it('sessão encerrada ao salvar volta para o login', async () => {
    actions.saveMuralAction.mockResolvedValue({ ok: false, code: 'SESSION_INVALID', message: 'Sessão encerrada.' });
    render(<Murals murals={MURALS} canManage today={TODAY} tenant={TENANT} />);
    await userEvent.click(screen.getByRole('button', { name: 'Editar Copa' }));
    await userEvent.click(within(sheet()).getByRole('button', { name: 'Salvar alterações' }));
    expect(router.replace).toHaveBeenCalledWith('/login');
  });
});

describe('Mural: exclusão', () => {
  it('pede confirmação; erro fica no diálogo; confirmar exclui', async () => {
    actions.deleteMuralAction
      .mockResolvedValueOnce({ ok: false, code: 'NOT_FOUND', message: 'Mural não encontrado. Atualize a página.' })
      .mockResolvedValueOnce({ ok: true, data: [LIVE, SCHEDULED] });
    render(<Murals murals={MURALS} canManage today={TODAY} tenant={TENANT} />);
    await userEvent.click(screen.getByRole('button', { name: 'Excluir Copa' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Excluir Copa?');
    expect(dialog).toHaveTextContent('registro de quem já viu é apagado');
    expect(actions.deleteMuralAction).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(actions.deleteMuralAction).toHaveBeenCalledWith(ENDED.id);
    expect(await within(dialog).findByText('Mural não encontrado. Atualize a página.')).toBeInTheDocument();

    await userEvent.click(await within(dialog).findByRole('button', { name: 'Excluir' }));
    expect(toast.success).toHaveBeenCalledWith('Mural excluído.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('row', { name: /Copa/ })).toBeNull();
    expect(router.refresh).toHaveBeenCalled();
  });
});

describe('Mural: permissões e página', () => {
  it('só consulta sem murals.manage: sem Novo mural, Editar nem Excluir (Visualizar continua)', () => {
    render(<Murals murals={MURALS} canManage={false} today={TODAY} tenant={TENANT} />);
    expect(screen.getByText(/Somente consulta/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Novo mural|Editar|Excluir/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Visualizar/ })).toHaveLength(3);
  });

  it('página: sem murals.read, acesso negado (sem chamar a API)', async () => {
    gate.session.operator.permissions = ['murals.manage'];
    render(await MuralsPage());
    expect(screen.getByText(/acesso|permiss/i)).toBeInTheDocument();
    expect(api.listMurals).not.toHaveBeenCalled();
  });

  it('página: carrega a lista e passa a permissão de gerenciar', async () => {
    api.listMurals.mockResolvedValue({ ok: true, status: 200, data: MURALS });
    gate.session.operator.permissions = ['murals.read'];
    const { unmount } = render(await MuralsPage());
    expect(screen.getByRole('heading', { name: 'Mural', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Novo mural' })).toBeNull();
    unmount();

    gate.session.operator.permissions = ['murals.read', 'murals.manage'];
    render(await MuralsPage());
    expect(screen.getByRole('button', { name: 'Novo mural' })).toBeInTheDocument();
  });

  it('página: falha da API vira aviso; 403 vira acesso negado', async () => {
    gate.session.operator.permissions = ['murals.read'];
    api.listMurals.mockResolvedValue({
      ok: false,
      status: 500,
      error: { statusCode: 500, code: 'INTERNAL_ERROR', message: 'x' },
    });
    const { unmount } = render(await MuralsPage());
    expect(screen.getByText('Não foi possível carregar o mural')).toBeInTheDocument();
    unmount();

    api.listMurals.mockResolvedValue({
      ok: false,
      status: 403,
      error: { statusCode: 403, code: 'FORBIDDEN', message: 'x' },
    });
    render(await MuralsPage());
    expect(screen.getByText(/acesso|permiss/i)).toBeInTheDocument();
  });
});
