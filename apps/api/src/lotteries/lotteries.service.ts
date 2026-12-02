import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  GIFT_MILHAR_LABEL,
  GIFT_MILHAR_MODALITY,
  giftMilharQuoteCents,
  type GiftMilharSettings,
  LOTTERY_GAME_DRAWS,
  LOTTERY_LIMITS,
  type LotteryGame,
  type LotteryTicketGame,
  type PlaceLotteryTicketsResponse,
  type PublicDraw,
  type PublicLotteryTicket,
  type PublicQuotes,
  dayOffsetOf,
  findLotteryModality,
  findLotteryPlacement,
  isDrawOpenAt,
  isLotteryGame,
  isLotteryTicketGame,
  isValidLotteryGuess,
  lotteryItemModalityLabel,
  lotteryTicketGameLabel,
  lotteryCentenaQuoteCents,
  lotteryItemTotalCents,
  lotteryPossiblePrizeCents,
  lotteryQuoteCents,
  placementsFor,
  valendoGuesses,
} from '@sysjb/contracts';
import type { LotteryTicket } from '@sysjb/database';
import type { UserSession } from '../auth/session.types.js';
import { AppError, Errors } from '../common/app-error.js';
import { hasSqlState, isUniqueViolation } from '../common/prisma-errors.js';
import { DatabaseService, type TenantTx } from '../database/database.service.js';
import { DrawsService } from '../draws/draws.service.js';
import { QuotesService } from '../quotes/quotes.service.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import { DAILY_LIMIT_SQLSTATE, dailyLimitExceeded } from '../units/unit-limits.js';
import { toPublicWallet } from '../users/user.mapper.js';
import type { PlaceLotteryTicketsInput, RepeatLotteryTicketInput } from './lotteries.schemas.js';
import { lockPurchase } from './purchase-lock.js';

const invalid = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [{ field, message }]);
const drawClosed = () => new AppError(409, 'DRAW_CLOSED', 'Extração encerrada. Escolha outra.');
/** Pule inexistente, de outro jogador, de outra banca ou da Fazendinha: mesma resposta (não revela nada). */
const invalidPule = () => new AppError(404, 'NOT_FOUND', 'Pule inválida.');
const modalityUnavailable = () =>
  new AppError(409, 'CONFLICT', 'Esta pule tem uma modalidade que não está mais disponível.');
const otherGame = (game: LotteryTicketGame) =>
  new AppError(409, 'CONFLICT', `Esta pule é da ${lotteryTicketGameLabel(game)}. Escolha esse jogo para repetir.`);
/** Pule dos jogos da Caixa: vale um concurso só, não se repete. */
const caixaPule = () =>
  new AppError(409, 'CONFLICT', 'Pule de concurso da Caixa não pode ser repetida. Faça uma aposta nova.');

/** Jogo gravado no pule (o banco só aceita os da lista; outro valor seria dado corrompido). */
const gameOf = (ticket: Pick<LotteryTicket, 'game'>): LotteryTicketGame => {
  if (!isLotteryTicketGame(ticket.game)) throw Errors.internal();
  return ticket.game;
};

const toDate = (drawDate: string) => new Date(`${drawDate}T00:00:00Z`);
/** Horário limite no dia da extração, em Brasília (sem horário de verão: sempre -03:00). O trigger grava o do cadastro. */
const closesAtOf = (drawDate: string, draw: PublicDraw) => new Date(`${drawDate}T${draw.closesAt}:00-03:00`);

export interface ItemRow {
  position: number;
  parentPosition: number | null;
  modality: string;
  placement: string;
  guesses: string[];
  amountCents: bigint;
  split: string;
  totalCents: bigint;
  quoteCents: number;
  /** Só na MILHAR E CENTENA: a cotação da centena (a apuração paga por ela quem acerta só a centena). */
  centenaQuoteCents: number | null;
  possiblePrizeCents: bigint;
  /** Milhar Brinde: total 0 (não cobrado); amountCents = valor do brinde. */
  isGift: boolean;
}

export type TicketWithItems = LotteryTicket & { items: ItemRow[] };

/** Apostas pagas do pule (sem o Milhar Brinde, que a venda sorteia de novo a cada compra). */
const paidItems = <T extends { isGift: boolean }>(items: readonly T[]) => items.filter((item) => !item.isGift);

/** Mesmo item? (palpites na ordem enviada; valores em centavos) */
const sameItem = (a: ItemRow, b: PlaceLotteryTicketsInput['items'][number]) =>
  a.parentPosition === (b.parentPosition ?? null) &&
  a.modality === b.modality &&
  a.placement === b.placement &&
  a.split === b.split &&
  a.amountCents === BigInt(b.amountCents) &&
  a.guesses.join(',') === b.guesses.join(',');

/**
 * Venda de loterias (Tradicional 1/7 e 1/10): valida contra o cadastro de sorteios (do jogo) e a cotação da banca, grava
 * um pule por extração e debita cada um, tudo numa transação.
 */
@Injectable()
export class LotteriesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(QuotesService) private readonly quotes: QuotesService,
    @Inject(DrawsService) private readonly drawsService: DrawsService,
  ) {}

  async place(
    tenant: ResolvedTenant,
    session: UserSession,
    input: PlaceLotteryTicketsInput,
  ): Promise<PlaceLotteryTicketsResponse> {
    const now = new Date().toISOString();
    const dates = new Set<string>();
    const selections = input.selections.map(({ drawDate, draws }, index) => {
      const prefix = input.usesSelections ? `selections.${index}.` : '';
      const dayOffset = dayOffsetOf(now, drawDate);
      if (dayOffset === null) throw invalid(`${prefix}drawDate`, 'Data inválida.');
      if (dates.has(drawDate)) throw invalid(`${prefix}drawDate`, 'Data repetida.');
      dates.add(drawDate);
      for (const [i, requested] of draws.entries()) {
        if (draws.findIndex((d) => d.name === requested.name) !== i) {
          throw invalid(`${prefix}draws.${i}`, 'Loteria repetida.');
        }
      }
      return { drawDate, draws, prefix, dayOffset };
    });
    for (const [i, item] of input.items.entries()) {
      const parentPosition = item.parentPosition;
      if (parentPosition === undefined) continue;
      const parent = input.items[parentPosition - 1];
      if (parentPosition > i || !parent || parent.parentPosition !== undefined) {
        throw invalid(`items.${i}.parentPosition`, 'Escolha uma aposta principal anterior.');
      }
      const last = input.items[i + 1];
      const isCentena3x =
        i === parentPosition &&
        parent.modality === 'centena' &&
        parent.placement === 'p1' &&
        item.modality === 'centena_invertida' &&
        item.placement === 'p1' &&
        last?.parentPosition === parentPosition &&
        last.modality === 'centena' &&
        last.placement === 'p1_5' &&
        [item, last].every((leg) => leg.amountCents === parent.amountCents && leg.split === parent.split);
      const guesses = isCentena3x ? parent.guesses : valendoGuesses(parent.modality, item.modality, parent.guesses);
      if (!guesses) {
        throw invalid(`items.${i}.modality`, 'Combinação indisponível para Valendo.');
      }
      if (item.guesses.join(',') !== guesses.join(',')) {
        throw invalid(`items.${i}.guesses`, 'Palpites do Valendo incompatíveis com a aposta principal.');
      }
    }

    // Repetição da mesma tentativa (clique duplo, reenvio após falha de rede): devolve os pules já criados ANTES
    // de validar horário e cotação — a compra já foi feita e debitada, mesmo que a extração tenha fechado depois.
    const existing = await this.findByKey(tenant.id, session.userId, input.idempotencyKey);
    if (existing.length > 0) return this.replay(tenant.id, existing, input);

    try {
      // Uma transação para tudo: sorteios, cotação, pules e débitos (poucas idas ao banco, leitura consistente).
      return await this.db.withTenant(tenant.id, async (tx) => {
        await lockPurchase(tx, tenant.id, session.userId, input.idempotencyKey);
        const raced = await tx.lotteryTicket.findMany({
          where: { tenantId: tenant.id, userId: session.userId, purchaseKey: input.idempotencyKey },
          include: { items: { orderBy: { position: 'asc' } } },
        });
        if (raced.length > 0) return this.replay(tenant.id, raced, input, tx);
        if (new Set(selections.flatMap(({ draws }) => draws.map(({ name }) => name))).size > LOTTERY_LIMITS.maxDraws) {
          throw invalid(
            input.usesSelections ? 'selections' : 'draws',
            `No máximo ${LOTTERY_LIMITS.maxDraws} loterias por compra.`,
          );
        }
        const requestedDraws: { drawDate: string; draw: PublicDraw }[] = [];
        for (const { drawDate, draws, prefix, dayOffset } of selections) {
          const found = await this.drawsService.forSale(tx, tenant.id, draws, LOTTERY_GAME_DRAWS[input.game], drawDate);
          const available = found.map((draw, i) => {
            if (!draw) throw invalid(`${prefix}draws.${i}`, 'Loteria inexistente ou sem sorteio nesse dia.');
            return draw;
          });
          if (available.some((draw) => !isDrawOpenAt(now, dayOffset, draw.closesAt))) throw drawClosed();
          requestedDraws.push(...available.map((draw) => ({ drawDate, draw })));
        }

        // Tabela do comprador (a dele ou a padrão da banca): cotações dos itens e rótulo dos valores gravado no pule.
        const quotes = await this.quotes.loadForSale(tx, tenant.id, session.userId);
        const items = input.items.map((item, i) => toItemRow(item, i, quotes, input.game));
        const ticketTotal = items.reduce((sum, item) => sum + item.totalCents, 0n);
        if (ticketTotal * BigInt(requestedDraws.length) > BigInt(Number.MAX_SAFE_INTEGER)) {
          throw invalid('items', 'Valor muito alto.');
        }
        // Milhar Brinde: banca e unidade com a regra ligada e o pule (total de UMA extração) no mínimo da banca. Um por
        // pule, cada um com a sua milhar sorteada; nada é cobrado (o total do pule e o débito são só das apostas).
        const gift = await this.quotes.giftForSale(tx, tenant.id, session.userId);
        // Cotação própria do brinde (MILHAR BRINDE da tabela do comprador), gravada no item: 0 na tabela = sem brinde.
        const giftQuoteCents = giftMilharQuoteCents(quotes);
        const withGift = gift !== null && giftQuoteCents > 0 && ticketTotal >= BigInt(gift.minPuleCents);
        if (typeof input.giftGuess === 'string' && !withGift) {
          throw new AppError(409, 'QUOTE_CHANGED', 'O Milhar Brinde não está mais disponível para esta aposta.');
        }

        // Pules na ordem do id do sorteio: a venda trava cada sorteio (FOR SHARE) e o feriado do painel trava
        // todos nessa mesma ordem, então os dois nunca se esperam em ciclo (deadlock).
        const created = new Map<(typeof requestedDraws)[number], TicketWithItems>();
        for (const request of [...requestedDraws].sort(
          (a, b) => a.draw.id.localeCompare(b.draw.id) || a.drawDate.localeCompare(b.drawDate),
        )) {
          const { drawDate, draw } = request;
          const ticket = await tx.lotteryTicket.create({
            data: {
              tenantId: tenant.id,
              userId: session.userId,
              purchaseKey: input.idempotencyKey,
              drawDate: toDate(drawDate),
              lottery: draw.name,
              drawHour: draw.hour,
              closesAt: closesAtOf(drawDate, draw),
              totalCents: ticketTotal,
              quoteTable: quotes.tableLabel,
              game: input.game,
            },
          });
          const ticketItems =
            withGift && input.giftGuess !== null
              ? [...items, giftItemRow(items.length + 1, gift, giftQuoteCents, input.giftGuess)]
              : items;
          await tx.lotteryTicketItem.createMany({
            data: ticketItems.map((item) => ({ ...item, tenantId: tenant.id, ticketId: ticket.id })),
          });
          await tx.$executeRaw`SELECT lottery_debit(${ticket.id}::uuid)`;
          created.set(request, { ...ticket, items: ticketItems });
        }
        // Resposta na ordem escolhida pelo jogador.
        return this.response(
          tx,
          tenant.id,
          session.userId,
          requestedDraws.map((request) => created.get(request)!),
        );
      });
    } catch (error) {
      if (hasSqlState(error, 'SJ001')) throw new AppError(409, 'INSUFFICIENT_FUNDS', 'Saldo insuficiente.');
      // Limite diário da unidade (o banco confere com a carteira travada, somando todos os pules desta compra).
      if (hasSqlState(error, DAILY_LIMIT_SQLSTATE)) throw await dailyLimitExceeded(this.db, tenant.id, session.userId);
      // O banco confere o fechamento de novo (a extração pode fechar entre a validação e o INSERT).
      if (hasSqlState(error, 'SJ002')) throw drawClosed();
      if (hasSqlState(error, 'SJ028')) {
        throw new AppError(403, 'FORBIDDEN', 'Uma das extrações foi desabilitada para esta unidade.');
      }
      if (isUniqueViolation(error) && JSON.stringify(error.meta ?? {}).includes('purchase_key')) {
        const raced = await this.findByKey(tenant.id, session.userId, input.idempotencyKey);
        if (raced.length > 0) return this.replay(tenant.id, raced, input);
      }
      throw error;
    }
  }

  /**
   * Repetir pule: as apostas (modalidade, colocação, palpites, valor e divisão) vêm de uma pule de Loterias do
   * PRÓPRIO jogador; a compra passa pela mesma venda (sorteios, horário, saldo, débito e idempotência), com a
   * cotação de agora. Pule de outro jogador nunca é lida: o número é sequencial e as apostas não são públicas.
   */
  async repeat(
    tenant: ResolvedTenant,
    session: UserSession,
    input: RepeatLotteryTicketInput,
  ): Promise<PlaceLotteryTicketsResponse> {
    const items = await this.db.withTenant(tenant.id, async (tx) => {
      const original = await tx.lotteryTicket.findFirst({
        where: { tenantId: tenant.id, userId: session.userId, puleNumber: input.puleNumber },
        select: {
          game: true,
          // Só as apostas pagas: o brinde não se repete (a compra nova ganha o dela, se tiver direito).
          items: {
            where: { isGift: false },
            orderBy: { position: 'asc' },
            select: {
              modality: true,
              placement: true,
              guesses: true,
              amountCents: true,
              split: true,
              parentPosition: true,
            },
          },
        },
      });
      if (!original || original.items.length === 0) throw invalidPule();
      // A pule só se repete no jogo dela (as colocações da 1/10 não existem na 1/7); a dos concursos, nunca.
      const originalGame = gameOf(original);
      if (!isLotteryGame(originalGame)) throw caixaPule();
      if (originalGame !== input.game) throw otherGame(originalGame);
      const quotes = await this.quotes.loadForSale(tx, tenant.id, session.userId);
      return original.items.map((item) => {
        const modality = findLotteryModality(item.modality);
        const quoteCents = modality ? lotteryQuoteCents(modality, quotes) : 0;
        if (quoteCents <= 0) throw modalityUnavailable();
        return {
          modality: item.modality,
          // Combos têm colocação fixa: vale a atual da modalidade (pules antigas de Sena 1/5 e Passe 1/2 repetem com
          // a regra de hoje).
          placement: modality?.fixedPlacement ?? item.placement,
          guesses: item.guesses,
          amountCents: Number(item.amountCents),
          split: item.split === 'each' ? ('each' as const) : ('total' as const),
          quoteCents,
          parentPosition: item.parentPosition ?? undefined,
        };
      });
    });
    return this.place(tenant, session, {
      idempotencyKey: input.idempotencyKey,
      game: input.game,
      selections: [{ drawDate: input.drawDate, draws: input.draws }],
      usesSelections: false,
      items,
    });
  }

  private findByKey(tenantId: string, userId: string, purchaseKey: string): Promise<TicketWithItems[]> {
    return this.db.withTenant(tenantId, (tx) =>
      tx.lotteryTicket.findMany({
        where: { tenantId, userId, purchaseKey },
        include: { items: { orderBy: { position: 'asc' } } },
        orderBy: { puleNumber: 'asc' },
      }),
    );
  }

  /**
   * Mesma chave com outra compra (data, loterias ou itens diferentes) é erro do cliente; com a mesma compra,
   * devolve os pules originais, na ordem pedida.
   */
  private replay(
    tenantId: string,
    existing: TicketWithItems[],
    input: PlaceLotteryTicketsInput,
    tx?: TenantTx,
  ): Promise<PlaceLotteryTicketsResponse> {
    const ordered = input.selections.flatMap(({ drawDate, draws }) => {
      const time = toDate(drawDate).getTime();
      return draws.map((draw) =>
        existing.find(
          (ticket) =>
            ticket.drawDate.getTime() === time && ticket.lottery === draw.name && ticket.drawHour === draw.hour,
        ),
      );
    });
    const same =
      existing.length === ordered.length &&
      ordered.every(
        (t) =>
          t !== undefined &&
          t.game === input.game &&
          (input.giftGuess === undefined ||
            (t.items.find((item) => item.isGift)?.guesses[0] ?? null) === input.giftGuess) &&
          paidItems(t.items).length === input.items.length &&
          paidItems(t.items).every((item, i) => sameItem(item, input.items[i]!)),
      );
    if (!same) throw new AppError(409, 'CONFLICT', 'Chave de compra já usada em outra aposta.');
    if (tx) return this.response(tx, tenantId, existing[0]!.userId, ordered as TicketWithItems[]);
    return this.db.withTenant(tenantId, (tx) =>
      this.response(tx, tenantId, existing[0]!.userId, ordered as TicketWithItems[]),
    );
  }

  private response(
    tx: TenantTx,
    tenantId: string,
    userId: string,
    tickets: TicketWithItems[],
  ): Promise<PlaceLotteryTicketsResponse> {
    return purchaseResponse(tx, tenantId, userId, tickets);
  }
}

/** Resposta da compra (Loterias e jogos da Caixa): os comprovantes, o total e a carteira depois do débito. */
export async function purchaseResponse(
  tx: TenantTx,
  tenantId: string,
  userId: string,
  tickets: TicketWithItems[],
): Promise<PlaceLotteryTicketsResponse> {
  const user = await tx.user.findFirst({
    where: { tenantId, id: userId },
    select: { displayId: true, retainPrizes: true, wallet: true },
  });
  if (!user?.wallet) throw Errors.internal();
  const publicTickets = tickets.map((t) => toPublicTicket(t, user.displayId));
  return {
    tickets: publicTickets,
    totalCents: publicTickets.reduce((sum, t) => sum + t.totalCents, 0),
    wallet: toPublicWallet(user.wallet, user.retainPrizes),
  };
}

/** Confere e monta um item com a cotação atual da banca (nunca vende por prêmio diferente do que o jogador viu). */
function toItemRow(
  item: PlaceLotteryTicketsInput['items'][number],
  i: number,
  quotes: PublicQuotes,
  game: LotteryGame,
): ItemRow {
  const modality = findLotteryModality(item.modality);
  if (!modality) throw invalid(`items.${i}.modality`, 'Modalidade inexistente.');
  const placement = findLotteryPlacement(item.placement);
  if (!placement || !placementsFor(modality, game).includes(placement)) {
    throw invalid(`items.${i}.placement`, 'Colocação não aceita para esta modalidade neste jogo.');
  }
  if (new Set(item.guesses).size !== item.guesses.length) throw invalid(`items.${i}.guesses`, 'Palpites repetidos.');
  if (!item.guesses.every((g) => isValidLotteryGuess(modality, g))) {
    throw invalid(`items.${i}.guesses`, 'Palpite inválido para a modalidade.');
  }
  // "Todos": cada palpite recebe pelo menos 1 centavo.
  if (item.split === 'total' && item.amountCents < item.guesses.length) {
    throw invalid(`items.${i}.amountCents`, 'Valor menor que a quantidade de palpites.');
  }
  const quoteCents = lotteryQuoteCents(modality, quotes);
  if (quoteCents <= 0) throw invalid(`items.${i}.modality`, 'Modalidade não disponível.');
  if (quoteCents !== item.quoteCents) {
    throw new AppError(409, 'QUOTE_CHANGED', 'A cotação mudou. Confira os prêmios antes de apostar.');
  }
  return {
    position: i + 1,
    parentPosition: item.parentPosition ?? null,
    modality: modality.id,
    placement: placement.id,
    guesses: item.guesses,
    amountCents: BigInt(item.amountCents),
    split: item.split,
    totalCents: BigInt(lotteryItemTotalCents(item.amountCents, item.split, item.guesses.length)),
    quoteCents,
    centenaQuoteCents: lotteryCentenaQuoteCents(modality, quotes),
    possiblePrizeCents: BigInt(
      lotteryPossiblePrizeCents(modality, placement, item.guesses, item.amountCents, item.split, quoteCents),
    ),
    isGift: false,
  };
}

/**
 * Milhar Brinde do pule: milhar de 4 dígitos sorteada com gerador criptográfico (ninguém prevê nem escolhe), um palpite
 * "TODOS" com o valor do brinde, na colocação da banca, pela cotação MILHAR BRINDE da tabela do comprador (gravada no
 * item: a apuração paga por ela). Total 0: não é cobrado. Vai depois das apostas.
 */
function giftItemRow(position: number, gift: GiftMilharSettings, quoteCents: number, guess?: string): ItemRow {
  const modality = findLotteryModality(GIFT_MILHAR_MODALITY)!;
  const placement = findLotteryPlacement(gift.placement);
  if (!placement) throw Errors.internal();
  const guesses = [guess ?? String(randomInt(0, 10_000)).padStart(4, '0')];
  return {
    position,
    parentPosition: null,
    modality: modality.id,
    placement: placement.id,
    guesses,
    amountCents: BigInt(gift.stakeCents),
    split: 'total',
    totalCents: 0n,
    quoteCents,
    centenaQuoteCents: null,
    possiblePrizeCents: BigInt(
      lotteryPossiblePrizeCents(modality, placement, guesses, gift.stakeCents, 'total', quoteCents),
    ),
    isGift: true,
  };
}

/** Pule de Loterias ou dos jogos da Caixa (com os itens) -> comprovante público (compra e Consultar pule). */
export function toPublicTicket(ticket: TicketWithItems, sellerId: number): PublicLotteryTicket {
  return {
    puleNumber: ticket.puleNumber,
    game: gameOf(ticket),
    contest: ticket.contest,
    drawDate: ticket.drawDate.toISOString().slice(0, 10),
    lottery: ticket.lottery,
    hour: ticket.drawHour,
    items: ticket.items.map((item) => ({
      modality: item.modality,
      modalityLabel: item.isGift
        ? GIFT_MILHAR_LABEL
        : (lotteryItemModalityLabel(item.modality) ?? item.modality.toUpperCase()),
      placement: item.placement,
      placementLabel: findLotteryPlacement(item.placement)?.label ?? item.placement,
      guesses: item.guesses,
      amountCents: Number(item.amountCents),
      split: item.split === 'each' ? 'each' : 'total',
      totalCents: Number(item.totalCents),
      quoteCents: item.quoteCents,
      possiblePrizeCents: Number(item.possiblePrizeCents),
      isGift: item.isGift,
      ...(item.parentPosition === null ? {} : { parentPosition: item.parentPosition }),
    })),
    totalCents: Number(ticket.totalCents),
    quoteTable: ticket.quoteTable,
    createdAt: ticket.createdAt.toISOString(),
    sellerId,
  };
}
