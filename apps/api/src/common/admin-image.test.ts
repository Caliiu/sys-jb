import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { normalizeAdminImage } from './admin-image.js';

const limit = 3 * 1024 * 1024;
const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#fff' } }).png().toBuffer();

describe('normalizeAdminImage', () => {
  it('aceita o limite e descarta dados anexados', async () => {
    const input = Buffer.alloc(limit, 0x41);
    png.copy(input);
    const output = await normalizeAdminImage(input.toString('base64'), limit, 'logo');
    expect(output.type).toBe('image/png');
    expect(output.data.byteLength).toBeLessThan(limit);
  });

  it('rejeita entrada acima do limite ou com assinatura forjada', async () => {
    await expect(normalizeAdminImage(Buffer.alloc(limit + 1).toString('base64'), limit, 'logo')).rejects.toThrow();
    await expect(normalizeAdminImage(png.subarray(0, 8).toString('base64'), limit, 'image')).rejects.toThrow();
  });

  it('rejeita imagens muito grandes depois de descomprimidas', async () => {
    const input = await sharp({ create: { width: 4001, height: 4000, channels: 3, background: '#fff' } }).png().toBuffer();
    await expect(normalizeAdminImage(input.toString('base64'), limit, 'image')).rejects.toThrow();
  });
});
