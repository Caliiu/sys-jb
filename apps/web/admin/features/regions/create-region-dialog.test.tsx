import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { CreateRegionDialog } from './create-region-dialog';

const { create, refresh } = vi.hoisted(() => ({ create: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/app/admin/actions', () => ({ createRegionAction: create }));

it('mantém o formulário aberto na duplicata e atualiza a lista após salvar', async () => {
  create.mockResolvedValueOnce({ ok: false, code: 'CONFLICT', message: 'Região já cadastrada.' });
  create.mockResolvedValueOnce({ ok: true, data: { name: 'Rolândia' } });
  render(<CreateRegionDialog />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Criar região' }));
  const input = screen.getByRole('textbox', { name: 'Nome da região' });
  const save = screen.getByRole('button', { name: 'Salvar região' });
  expect(save).toBeDisabled();
  await user.type(input, 'Rolândia');
  await user.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('Região já cadastrada.');
  expect(input).toHaveValue('Rolândia');
  await user.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(create).toHaveBeenLastCalledWith('Rolândia');
  expect(refresh).toHaveBeenCalledOnce();
});
