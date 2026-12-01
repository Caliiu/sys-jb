import { describe, expect, it } from 'vitest';
import { type MovementQuery, movementHref, movementSortHref, parseMovementQuery } from './movement-query';

// 07/10/2026 08:00 em Brasília.
const NOW = '2026-10-07T11:00:00.000Z';

const DEFAULTS: MovementQuery = {
  from: '2026-10-07',
  to: '2026-10-07',
  region: '',
  mode: 'synthetic',
  page: 1,
  pageSize: 10,
  sort: '',
  dir: 'desc',
};

describe('filtros do Movimento geral na URL', () => {
  it('sem nada: hoje, sintético, todas as regiões, 10 por página', () => {
    expect(parseMovementQuery({}, NOW)).toEqual(DEFAULTS);
  });

  it('lê período, região, modo, página, tamanho e ordenação', () => {
    expect(
      parseMovementQuery(
        {
          de: '2026-09-01',
          ate: '2026-09-30',
          regiao: 'sp',
          modo: 'analitico',
          page: '3',
          pageSize: '50',
          ordem: 'creditos',
          dir: 'asc',
        },
        NOW,
      ),
    ).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
      region: 'SP',
      mode: 'analytic',
      page: 3,
      pageSize: 50,
      sort: 'credits',
      dir: 'asc',
    });
    expect(parseMovementQuery({ regiao: 'sem' }, NOW).region).toBe('none');
    expect(parseMovementQuery({ regiao: 'Rolândia' }, NOW).region).toBe('Rolândia');
    expect(parseMovementQuery({ regiao: ['RJ', 'SP'] }, NOW).region).toBe('RJ');
  });

  it('valores inválidos viram o padrão', () => {
    const parsed = parseMovementQuery(
      {
        de: '2026-10-08',
        ate: '2026-10-09',
        regiao: 'none',
        modo: 'detalhado',
        page: '0',
        pageSize: '7',
        ordem: 'nome',
        dir: 'up',
      },
      NOW,
    );
    expect(parsed).toEqual(DEFAULTS);
    // Período invertido ou longo demais: hoje.
    expect(parseMovementQuery({ de: '2026-10-05', ate: '2026-10-01' }, NOW).from).toBe('2026-10-07');
    expect(parseMovementQuery({ de: '2025-01-01', ate: '2026-10-07' }, NOW).from).toBe('2026-10-07');
    expect(parseMovementQuery({ regiao: 'x'.repeat(81) }, NOW).region).toBe('');
    expect(parseMovementQuery({ ordem: 'constructor' }, NOW).sort).toBe('');
  });

  it('endereço só com o que não é padrão (o período sempre vai) e volta pela leitura', () => {
    expect(movementHref(DEFAULTS)).toBe('/relatorios/movimento-geral?de=2026-10-07&ate=2026-10-07');
    const query: MovementQuery = {
      from: '2026-09-01',
      to: '2026-09-30',
      region: 'none',
      mode: 'analytic',
      page: 2,
      pageSize: 25,
      sort: 'total',
      dir: 'asc',
    };
    const href = movementHref(query);
    expect(href).toBe(
      '/relatorios/movimento-geral?de=2026-09-01&ate=2026-09-30&regiao=sem&modo=analitico&ordem=total&dir=asc&pageSize=25&page=2',
    );
    const params = Object.fromEntries(new URLSearchParams(href.split('?')[1]));
    expect(parseMovementQuery(params, NOW)).toEqual(query);
    expect(movementHref({ ...DEFAULTS, region: 'MG' })).toContain('regiao=MG');
  });

  it('cabeçalho da coluna: mesma coluna inverte; outra começa decrescente; volta à página 1', () => {
    const sorted = { ...DEFAULTS, page: 4, sort: 'sales' as const, dir: 'desc' as const };
    expect(movementSortHref(sorted, 'sales')).toContain('ordem=vendas&dir=asc');
    expect(movementSortHref({ ...sorted, dir: 'asc' }, 'sales')).toContain('ordem=vendas&dir=desc');
    const other = movementSortHref(sorted, 'debits');
    expect(other).toContain('ordem=debitos&dir=desc');
    expect(other).not.toContain('page=');
  });
});
