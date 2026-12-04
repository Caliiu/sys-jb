import { saveBrandingAction } from '@/app/admin/actions';
import { readOperatorToken } from '@/lib/admin/admin-session';
import { hostnameOnly, isAdminHost } from '@/lib/server-env';

const maxBodyBytes = 4 * 1024 * 1024;

export async function POST(request: Request) {
  const host = request.headers.get('host');
  const hostname = hostnameOnly(host);
  const origin = request.headers.get('origin');
  const sameOrigin = origin === `https://${host}` ||
    (process.env.NODE_ENV === 'development' && origin === `http://${host}`);
  if (!hostname || !isAdminHost(hostname) || !sameOrigin) {
    return Response.json({ ok: false, message: 'Origem inválida.' }, { status: 403 });
  }
  if (!(await readOperatorToken())) {
    return Response.json({ ok: false, code: 'SESSION_INVALID', message: 'Sessão encerrada.' }, { status: 401 });
  }

  const contentType = request.headers.get('content-type') ?? '';
  const tooLarge = () => Response.json({ ok: false, message: 'Envio acima do tamanho permitido.' }, { status: 413 });
  if (Number(request.headers.get('content-length')) > maxBodyBytes) return tooLarge();
  if (!request.body || !contentType.toLowerCase().startsWith('multipart/form-data;')) {
    return Response.json({ ok: false, message: 'Envio de imagem inválido.' }, { status: 400 });
  }

  let form: FormData;
  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel();
        return tooLarge();
      }
      chunks.push(value);
    }
    form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': contentType } }).formData();
  } catch {
    return Response.json({ ok: false, message: 'Envio de imagem inválido.' }, { status: 400 });
  }
  const result = await saveBrandingAction(form);
  return Response.json(result);
}
