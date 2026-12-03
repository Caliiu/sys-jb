import 'reflect-metadata';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { RateLimitInterceptor } from './rate-limit.interceptor.js';
import type { RateLimitService } from './rate-limit.service.js';

vi.mock('./rate-limit.service.js', () => ({ RateLimitService: class {} }));

describe('limite sem IP confiável', () => {
  const invoke = async (ip?: string, path = '/v1/auth/login') => {
    const hit = vi.fn().mockResolvedValue(undefined);
    const limits = { enabled: true, hit } as unknown as RateLimitService;
    const reflector = new Reflector();
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue('login_ip');
    const request = { path, method: 'POST', headers: ip ? { 'x-client-ip': ip } : {} };
    const context = {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => invoke,
      getClass: () => RateLimitInterceptor,
    } as unknown as ExecutionContext;
    const next: CallHandler = { handle: () => of('ok') };
    await lastValueFrom(new RateLimitInterceptor(limits, reflector).intercept(context, next));
    return hit.mock.calls[0]![0];
  };

  it('ausente e inválido usam o mesmo bucket para limite geral e login', async () => {
    const expected = [
      { rule: 'requests_ip', subject: { kind: 'fallback', scope: 'requests' } },
      { rule: 'login_ip', subject: { kind: 'fallback', scope: 'requests' } },
    ];
    expect(await invoke()).toEqual(expected);
    expect(await invoke('invalid')).toEqual(expected);
  });

  it('webhooks têm escopos fixos separados; caminhos arbitrários usam o geral', async () => {
    for (const [path, scope] of [
      ['/v1/integrations/casino', 'casino'],
      ['/v1/integrations/payments/misticpay', 'payments'],
      ['/v1/integrations/payments/outro', 'payments'],
      ['/v1/integrations/results', 'results'],
      ['/v1/arbitrary/id', 'requests'],
    ]) {
      expect((await invoke(undefined, path))[0]).toEqual({
        rule: 'requests_ip',
        subject: { kind: 'fallback', scope },
      });
    }
  });

  it('um IP válido continua com seu próprio bucket', async () => {
    expect(await invoke('203.0.113.7')).toEqual([
      { rule: 'requests_ip', subject: { kind: 'ip', ip: '203.0.113.7' } },
      { rule: 'login_ip', subject: { kind: 'ip', ip: '203.0.113.7' } },
    ]);
  });
});
