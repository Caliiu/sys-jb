import { describe, expect, it } from 'vitest';
import {
  WALLET_SEARCH_MAX,
  depositsApiQuery,
  parseWalletMovementsQuery,
  walletMovementsHref,
  withdrawalsApiQuery,
} from './wallet-movements-query';

// 06/10/2026 12:00 em Brasília.
const NOW = '2026-10-06T15:00:00.000Z';

describe('Carteira > Depósitos e Saques: busca', () => {
  it('lê a busca da URL (sem espaços nas pontas, com teto) e leva para a API só quando há busca', () => {
    const query = parseWalletMovementsQuery(
      'deposits',
      { de: '2026-10-06', ate: '2026-10-06', search: '  E2E123 ' },
      NOW,
    );
    expect(query.search).toBe('E2E123');
    expect(depositsApiQuery(query)).toMatchObject({ search: 'E2E123' });
    expect(withdrawalsApiQuery(query)).toMatchObject({ search: 'E2E123' });

    const empty = parseWalletMovementsQuery('withdrawals', { de: '2026-10-06', ate: '2026-10-06' }, NOW);
    expect(empty.search).toBe('');
    expect(depositsApiQuery(empty)).not.toHaveProperty('search');
    expect(withdrawalsApiQuery(empty)).not.toHaveProperty('search');

    const long = parseWalletMovementsQuery('deposits', { search: 'x'.repeat(300) }, NOW);
    expect(long.search).toHaveLength(WALLET_SEARCH_MAX);
  });

  it('o endereço guarda a busca (e omite quando vazia)', () => {
    const base = { from: '2026-10-06', to: '2026-10-06', userId: '', promoterId: '', status: '' };
    expect(walletMovementsHref('deposits', { ...base, search: 'Maria' })).toContain('search=Maria');
    expect(walletMovementsHref('withdrawals', base)).not.toContain('search=');
  });
});
