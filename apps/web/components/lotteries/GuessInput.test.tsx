import { findLotteryModality } from '@sysjb/contracts';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import GuessInput, { parseGuesses } from './GuessInput';

const modality = (id: string) => findLotteryModality(id)!;

function Harness({ id }: { id: string }) {
  const [guesses, setGuesses] = useState<string[]>([]);
  return (
    <>
      <GuessInput modality={modality(id)} guesses={guesses} onChange={setGuesses} />
      <output aria-label="Palpites">{guesses.join(',')}</output>
    </>
  );
}

describe('Palpites de mais números e ESQ/MEIO', () => {
  it('duque de dezena 5D: 5 dezenas diferentes (10 dígitos), coladas juntas ou separadas', () => {
    const dd5 = modality('duque_dez_5');
    expect(parseGuesses(dd5, '12 34 56 78 90\n1122334455 1212343456')).toEqual(['1234567890', '1122334455']);
  });

  it('centena invertida 6D: 6 algarismos, repetir algarismo é permitido', async () => {
    render(<Harness id="centena_invertida_6" />);
    expect(screen.getByText('Digite os 6 algarismos do palpite (pode repetir)')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '1123456');
    // O 7º dígito é ignorado: o palpite fecha em 6.
    expect(screen.getByLabelText('Palpites')).toHaveTextContent('112345');
  });

  it('terno de grupo ESQ 10D: 10 grupos de 01 a 25, sem repetir', async () => {
    render(<Harness id="terno_gp_esq_10" />);
    expect(screen.getByText('Digite os 10 grupos do palpite (20 dígitos)')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '01020304050607080901');
    expect(screen.getByText('Palpite inválido: grupos de 01 a 25, sem repetir.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Digite seu palpite'));
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '01020304050607080925');
    expect(screen.getByLabelText('Palpites')).toHaveTextContent('01020304050607080925');
  });

  it('duque de dezena com dezena repetida avisa', async () => {
    render(<Harness id="duque_dez_meio_3" />);
    await userEvent.type(screen.getByLabelText('Digite seu palpite'), '121234');
    expect(screen.getByText('Palpite inválido: dezenas sem repetir.')).toBeInTheDocument();
  });
});
