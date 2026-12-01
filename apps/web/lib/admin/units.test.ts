import { describe, expect, it } from 'vitest';
import { parseUnitsQuery, unitsApiQuery, unitsHref } from './units';

const PROMOTER = '5b0f3c3e-4d1c-4b63-9a3a-0c1f2e3d4a5b';
const UNIT = '11111111-1111-4111-8111-111111111111';

describe('parseUnitsQuery', () => {
  it('sem parâmetros: página 1, 25 por página, só as ativas, todos os promotores', () => {
    expect(parseUnitsQuery({})).toEqual({ page: 1, pageSize: 25, search: '', situation: 'ativas', promoterId: '' });
  });

  it('lê situação e promotor válidos; inválido vira o padrão', () => {
    expect(parseUnitsQuery({ situacao: 'bloqueadas', promotor: PROMOTER.toUpperCase() })).toMatchObject({
      situation: 'bloqueadas',
      promoterId: PROMOTER,
    });
    expect(parseUnitsQuery({ situacao: 'todas' }).situation).toBe('todas');
    expect(parseUnitsQuery({ situacao: 'BLOCKED', promotor: 'nao-e-uuid' })).toMatchObject({
      situation: 'ativas',
      promoterId: '',
    });
  });
});

describe('unitsHref', () => {
  it('omite o padrão (ativas) e a ida e volta preserva os filtros', () => {
    expect(unitsHref({ situation: 'ativas', page: 1, pageSize: 25 })).toBe('/unidades');
    const query = parseUnitsQuery({ search: 'ana', situacao: 'todas', promotor: PROMOTER, pageSize: '50', page: '3' });
    const href = unitsHref(query, UNIT);
    expect(href).toBe(`/unidades?search=ana&situacao=todas&promotor=${PROMOTER}&pageSize=50&page=3&unidade=${UNIT}`);
    const params = Object.fromEntries(new URL(href, 'http://localhost').searchParams);
    expect(parseUnitsQuery(params)).toEqual(query);
  });
});

describe('unitsApiQuery', () => {
  it('a situação vira o status da API; promotor e busca seguem', () => {
    const base = { page: 2, pageSize: 50, search: 'jo', promoterId: PROMOTER };
    expect(unitsApiQuery({ ...base, situation: 'ativas' })).toEqual({ ...base, status: 'ACTIVE' });
    expect(unitsApiQuery({ ...base, situation: 'bloqueadas' })).toEqual({ ...base, status: 'BLOCKED' });
    expect(unitsApiQuery({ ...base, situation: 'todas' })).toEqual({ ...base, status: '' });
  });
});
