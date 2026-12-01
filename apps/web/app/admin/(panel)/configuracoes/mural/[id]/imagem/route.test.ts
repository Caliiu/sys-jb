import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const headerValues: Record<string, string | null> = { host: 'admin.localhost:3000' };
const readOperatorToken = vi.fn();
const muralImage = vi.fn();

vi.mock('next/headers', () => ({ headers: async () => ({ get: (name: string) => headerValues[name] ?? null }) }));
vi.mock('@/lib/admin/admin-session', () => ({ readOperatorToken: () => readOperatorToken() }));
vi.mock('@/lib/admin/admin-api', () => ({ adminApi: { muralImage: (...args: unknown[]) => muralImage(...args) } }));
vi.mock('@/lib/server-env', () => ({
  hostnameOnly: (host: string | null) => (host ? host.replace(/:\d+$/, '') : null),
  isAdminHost: (hostname: string | null) => hostname === 'admin.localhost',
  serviceKeyFor: (hostname: string) => (['admin.localhost', 'trevo.localhost'].includes(hostname) ? 'chave' : null),
}));

const { GET } = await import('./route');

const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'a'.repeat(43);
const get = () =>
  GET(new Request(`http://admin.localhost/configuracoes/mural/${ID}/imagem?v=1`), {
    params: Promise.resolve({ id: ID }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  headerValues.host = 'admin.localhost:3000';
  readOperatorToken.mockResolvedValue(TOKEN);
});

describe('imagem do mural no painel', () => {
  it('repassa a imagem da API com a sessão do operador, sem cache compartilhado', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    muralImage.mockResolvedValue({ ok: true, data: bytes, contentType: 'image/png' });
    const res = await get();
    expect(muralImage).toHaveBeenCalledExactlyOnceWith({ hostname: 'admin.localhost', token: TOKEN }, ID);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(bytes));
  });

  it('fora do host do painel ou sem sessão: 404 sem chamar a API', async () => {
    headerValues.host = 'trevo.localhost';
    expect((await get()).status).toBe(404);
    headerValues.host = null;
    expect((await get()).status).toBe(404);
    headerValues.host = 'admin.localhost';
    readOperatorToken.mockResolvedValueOnce(null);
    expect((await get()).status).toBe(404);
    expect(muralImage).not.toHaveBeenCalled();
  });

  it('sem permissão (403) continua 403; qualquer outra falha vira 404', async () => {
    muralImage.mockResolvedValueOnce({ ok: false, status: 403 });
    expect((await get()).status).toBe(403);
    muralImage.mockResolvedValueOnce({ ok: false, status: 401 });
    expect((await get()).status).toBe(404);
    muralImage.mockResolvedValueOnce({ ok: false, status: 502 });
    const res = await get();
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('');
  });
});
