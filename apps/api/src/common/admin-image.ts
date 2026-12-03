import { detectMuralImageType } from '@sysjb/contracts';
import sharp from 'sharp';
import { AppError } from './app-error.js';

const MAX_PIXELS = 16_000_000;
const FORMATS = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp' } as const;

export async function normalizeAdminImage(base64: string, limit: number, field: 'logo' | 'image') {
  const invalid = (message: string) =>
    new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [{ field, message }]);
  const original = Buffer.from(base64, 'base64');
  if (!original.length) throw invalid('Envie uma imagem válida.');
  if (original.length > limit) throw invalid('Imagem acima de 3 MB.');
  if (original.toString('base64') !== base64) throw invalid('Imagem inválida.');
  const type = detectMuralImageType(original);
  if (!type) throw invalid('Use uma imagem PNG, JPG ou WebP.');

  let encoded: Buffer;
  try {
    const image = sharp(original, { failOn: 'warning', limitInputPixels: MAX_PIXELS });
    const metadata = await image.metadata();
    if (metadata.format !== FORMATS[type] || (metadata.pages ?? 1) !== 1) {
      throw new Error('Formato ou número de quadros inválido');
    }
    // A nova codificação descarta metadados e bytes anexados ao arquivo original.
    encoded = await image.autoOrient().toFormat(FORMATS[type]).toBuffer();
  } catch {
    throw invalid('Use uma imagem estática válida de até 16 megapixels.');
  }
  if (encoded.length > limit) throw invalid('A imagem processada excede 3 MB.');
  return { data: new Uint8Array(encoded), type };
}
