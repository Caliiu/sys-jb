import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { Dashboard } from './index';

it('exibe o histórico real de alterações da unidade', async () => {
  render(<Dashboard salesCents={0} puleCount={0} monthlySales={[]} deposits={null} unitChanges={[{
    id: 'log', createdAt: '2026-12-01T12:00:00Z', action: 'user.unit', targetType: 'user',
    target: { id: 'unit', displayId: 42, name: 'Unidade Teste' },
    operator: { id: 'op', name: 'Operador Teste', email: 'teste@example.test' }, operatorTarget: null,
    details: { fields: ['unitCommissionBps'], changes: [{ field: 'unitCommissionBps', from: 0, to: 700 }] },
  }]} />);
  await userEvent.click(screen.getByRole('tab', { name: 'Alterações' }));
  expect(screen.getByRole('heading', { name: 'Registro de Alterações' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /Operador Teste.*Unidade Teste.*0%.*7%/ })).toBeInTheDocument();
});

it('exibe os valores recebidos e diferencia ausência de dados de zero', () => {
  render(<Dashboard salesCents={12345} puleCount={0} newUsers={null} monthlySales={[]} deposits={{
    total: 1,
    items: [{ id: 'pix', user: { displayId: 42, name: 'Unidade Teste' }, amountCents: 2000, paidAt: null }],
  }} />);
  expect(screen.getByText(/R\$\s*123,45/)).toBeInTheDocument();
  expect(screen.getByText('0')).toBeInTheDocument();
  expect(screen.getByText('Indisponível')).toBeInTheDocument();
  expect(screen.getByText('42 | Unidade Teste')).toBeInTheDocument();
  expect(screen.getByText(/R\$\s*20,00/)).toBeInTheDocument();
  expect(screen.queryByText('Dados de exemplo')).not.toBeInTheDocument();
});

it('mostra os números reais de acesso ao abrir a aba', async () => {
  render(<Dashboard
    salesCents={0}
    puleCount={0}
    monthlySales={[]}
    deposits={null}
    access={{ logins: 12, uniquePlayers: 7, days: [{ date: '2026-12-01', logins: 12, uniquePlayers: 7 }] }}
  />);
  await userEvent.click(screen.getByRole('tab', { name: 'Acessos' }));
  const panel = screen.getByRole('tabpanel', { name: 'Acessos' });
  expect(panel).toHaveTextContent('Logins bem-sucedidos12');
  expect(panel).toHaveTextContent('Jogadores únicos7');
  expect(panel).not.toHaveTextContent('Dados de exemplo');
});
