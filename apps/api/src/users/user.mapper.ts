import type { Cents, PublicProfile, PublicPromoterFields, PublicUser, PublicWallet } from '@sysjb/contracts';
import type { User, Wallet } from '@sysjb/database';

function toCents(value: bigint): Cents {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('valor monetário fora do intervalo seguro');
  }
  return Number(value);
}

/**
 * `retainPrizes`: a unidade está com os prêmios retidos pela banca (users.retain_prizes): os prêmios das loterias não
 * entram no sacável (o banco confere de novo no pedido de saque).
 */
export function toPublicWallet(wallet: Wallet, retainPrizes = false): PublicWallet {
  const balanceJb = toCents(wallet.balanceJb);
  const bonusJb = toCents(wallet.bonusJb);
  const prizesJb = toCents(wallet.prizesJb);
  const balanceGames = toCents(wallet.balanceGames);
  const bonusGames = toCents(wallet.bonusGames);
  const prizesGames = toCents(wallet.prizesGames);
  return {
    balanceJb,
    bonusJb,
    prizesJb,
    balanceGames,
    bonusGames,
    prizesGames,
    // Sacável: prêmios das loterias + prêmios do cassino (recarga e bônus nunca; saques pendentes já saíram). Prêmios
    // retidos: só os do cassino.
    withdrawable: toCents(retainPrizes ? wallet.prizesGames : wallet.prizesJb + wallet.prizesGames),
    // Totais derivados na leitura (CHECK no banco garante que a soma é um inteiro seguro).
    totalAvailableJb: toCents(wallet.balanceJb + wallet.bonusJb + wallet.prizesJb),
    totalAvailableGames: toCents(wallet.balanceGames + wallet.bonusGames + wallet.prizesGames),
  };
}

/** Ponto único dos campos de promotor: sempre null até existir um modelo definido. */
export function promoterFields(): PublicPromoterFields {
  return { promoter: null, promoterName: null, promoterPhone: null };
}

type PublicUserSource = Pick<
  User,
  'id' | 'name' | 'email' | 'phone' | 'document' | 'avatar' | 'displayId' | 'inviteCode'
> &
  Partial<Pick<User, 'retainPrizes' | 'fazendinhaEnabled' | 'casinoEnabled'>>;

/**
 * Mapeamento explícito entidade -> contrato público. Nunca expõe tenantId, timestamps,
 * data de nascimento nem hash de senha.
 */
export function toPublicUser(user: PublicUserSource, wallet: Wallet): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email ?? null,
    phone: user.phone,
    document: user.document,
    avatar: user.avatar ?? null,
    displayId: user.displayId,
    inviteCode: user.inviteCode,
    ...(user.fazendinhaEnabled === false && { fazendinhaEnabled: false }),
    ...(user.casinoEnabled === false && { casinoEnabled: false }),
    wallet: toPublicWallet(wallet, user.retainPrizes ?? false),
    ...promoterFields(),
  };
}

/** Perfil do próprio usuário: o contrato público + data de nascimento (só o dono da conta a recebe). */
export function toPublicProfile(user: PublicUserSource & Pick<User, 'birthDate'>, wallet: Wallet): PublicProfile {
  return { ...toPublicUser(user, wallet), birthDate: user.birthDate.toISOString().slice(0, 10) };
}
