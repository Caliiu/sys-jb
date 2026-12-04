// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { save, token } = vi.hoisted(() => ({ save: vi.fn(), token: vi.fn() }));
vi.mock('@/app/admin/actions', () => ({ saveBrandingAction: save }));
vi.mock('@/lib/admin/admin-session', () => ({ readOperatorToken: token }));
vi.mock('@/lib/server-env', () => ({
  hostnameOnly: (host: string) => host,
  isAdminHost: (host: string) => host === 'admin.example.test',
}));

import { POST } from './route';

const host = 'admin.example.test';
const upload = (origin = `https://${host}`, bytes = 8) => {
  const form = new FormData();
  form.set('logo', new File([new Uint8Array(bytes)], 'logo.png', { type: 'image/png' }));
  return new Request(`https://${host}/configuracoes/personalizacao/logo`, {
    method: 'POST',
    headers: { host, origin },
    body: form,
  });
};

beforeEach(() => {
  vi.resetAllMocks();
  token.mockResolvedValue('operator-session');
});

describe('upload da logo', () => {
  it('entrega o formulário à validação de Personalização', async () => {
    save.mockResolvedValue({ ok: true });
    expect(await (await POST(upload())).json()).toEqual({ ok: true });
    expect(save.mock.calls[0]?.[0].get('logo')).toMatchObject({ name: 'logo.png', size: 8 });
  });

  it('bloqueia origem externa e sessão ausente', async () => {
    expect((await POST(upload('https://outro.example.test'))).status).toBe(403);
    token.mockResolvedValue(null);
    expect((await POST(upload())).status).toBe(401);
    expect(save).not.toHaveBeenCalled();
  });

  it('limita o corpo recebido mesmo sem Content-Length', async () => {
    expect((await POST(upload(undefined, 4 * 1024 * 1024))).status).toBe(413);
    expect(save).not.toHaveBeenCalled();
  });
});
