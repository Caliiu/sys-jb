import { MURAL_IMAGE_TYPES, MURAL_LIMITS, type MuralDisplayMode } from '@sysjb/contracts';

/** Formulário do mural no painel (cadastro ou edição). Na edição, sem arquivo novo a imagem salva continua. */
export interface MuralForm {
  name: string;
  startsOn: string;
  endsOn: string;
  displayMode: MuralDisplayMode;
}

export const MURAL_DISPLAY_HINTS: Record<MuralDisplayMode, string> = {
  ONCE: 'Cada jogador vê uma vez só, em qualquer aparelho.',
  ALWAYS: 'Aparece toda vez que o jogador abre o app.',
};

/** YYYY-MM-DD -> DD/MM/YYYY. */
export const formatMuralDay = (date: string) => date.split('-').reverse().join('/');

export const formatMuralBytes = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.ceil(bytes / 1024)} KB`;

/** Confere o arquivo antes de enviar (a API confere de novo, pelo conteúdo). null = ok. */
export function muralFileProblem(file: Pick<File, 'type' | 'size'>): string | null {
  if (!(MURAL_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Use uma imagem PNG, JPG ou WebP.';
  if (file.size > MURAL_LIMITS.imageMaxBytes) return 'Imagem acima de 3 MB.';
  if (file.size === 0) return 'Imagem vazia.';
  return null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validação da tela (a action e a API conferem de novo). `today` (YYYY-MM-DD, Brasília): a data final não pode ter
 * passado, salvo na edição sem mudar a data final (`savedEndsOn`; dá para renomear um mural encerrado). `hasImage`: no
 * cadastro a imagem é obrigatória. Devolve campo -> mensagem (vazio = ok).
 */
export function muralFormErrors(
  form: MuralForm,
  { today, hasImage, savedEndsOn }: { today: string; hasImage: boolean; savedEndsOn?: string },
): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  if (!name) errors.name = 'Informe o nome.';
  else if (name.length > MURAL_LIMITS.nameMax) errors.name = `No máximo ${MURAL_LIMITS.nameMax} caracteres.`;
  if (!DATE.test(form.startsOn)) errors.startsOn = 'Data inicial inválida.';
  if (!DATE.test(form.endsOn)) errors.endsOn = 'Data final inválida.';
  else if (DATE.test(form.startsOn) && form.endsOn < form.startsOn) {
    errors.endsOn = 'A data final deve ser igual ou depois da inicial.';
  } else if (form.endsOn !== savedEndsOn && form.endsOn < today) errors.endsOn = 'A data final já passou.';
  if (!hasImage) errors.image = 'Envie a imagem do mural.';
  return errors;
}
