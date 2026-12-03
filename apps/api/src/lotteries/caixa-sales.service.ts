import { Inject, Injectable } from '@nestjs/common';
import {
  CAIXA_CLOSED_MESSAGES,
  CAIXA_PLACEMENT,
  type PlaceLotteryTicketsResponse,
  type PublicQuotes,
  brasiliaNow,
  caixaModalityId,
  caixaPrizeCents,
  caixaQuoteCents,
  isValidCaixaPick,
} from '@sysjb/contracts';
import type { UserSession } from '../auth/session.types.js';
import { CaixaService } from '../caixa-results/caixa.service.js';
import { AppError } from '../common/app-error.js';
import { hasSqlState, isUniqueViolation } from '../common/prisma-errors.js';
import { DatabaseService, type TenantTx } from '../database/database.service.js';
import { QuotesService } from '../quotes/quotes.service.js';
import type { ResolvedTenant } from '../tenancy/tenant.types.js';
import type { PlaceCaixaTicketInput } from './lotteries.schemas.js';
import { type ItemRow, type TicketWithItems, purchaseResponse } from './lotteries.service.js';
import { lockPurchase } from './purchase-lock.js';

const invalid = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', 'Payload inválido.', [{ field, message }]);
const drawClosed = (message = 'Concurso encerrado para apostas. Confira o próximo concurso.') =>
  new AppError(409, 'DRAW_CLOSED', message);

const toDate = (date: string) => new Date(`${date}T00:00:00Z`);

/** Mesmo volante? (dezenas e valor; a cotação pode ter mudado, o pule guarda a da venda) */
const sameItem = (a: ItemRow, b: PlaceCaixaTicketInput['items'][number]) =>
  a.amountCents === BigInt(b.amountCents) && a.guesses.join(',') === b.numbers.join(',');

/**
 * Venda da Quininha, Seninha e Super15: um pule por concurso selecionado na mesma compra, com um item
 * por volante e a cotação da tabela do comprador gravada em cada um. Débito só do Saldo e dos Prêmios (sem bônus de
 * recarga), fora do limite diário da unidade e sem Milhar Brinde; a comissão (unidade e quem indicou) é como nas
 * Loterias. O banco confere tudo de novo (migration caixa_games).
 */
@Injectable()
export class CaixaSalesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(QuotesService) private readonly quotes: QuotesService,
    @Inject(CaixaService) private readonly caixa: CaixaService,
  ) {}

  async place(
    tenant: ResolvedTenant,
    session: UserSession,
    input: PlaceCaixaTicketInput,
  ): Promise<PlaceLotteryTicketsResponse> {
    // Repetição da mesma tentativa: devolve o pule já criado antes de conferir concurso e cotação (já foi debitado).
    const existing = await this.findByKey(tenant.id, session.userId, input.idempotencyKey);
    if (existing.length > 0) return this.replay(tenant.id, existing, input);

    try {
      return await this.db.withTenant(tenant.id, async (tx) => {
        await lockPurchase(tx, tenant.id, session.userId, input.idempotencyKey);
        const raced = await tx.lotteryTicket.findMany({
          where: { tenantId: tenant.id, userId: session.userId, purchaseKey: input.idempotencyKey },
          include: { items: { orderBy: { position: 'asc' } } },
        });
        if (raced.length > 0) return this.replay(tenant.id, raced, input, tx);
        const now = new Date().toISOString();
        const windows = input.selections
          ? await this.caixa.saleWindows(tx, tenant.id, input.game, now)
          : [await this.caixa.saleWindow(tx, tenant.id, input.game, now)];
        const selected = (input.selections ?? [{ contest: input.contest, drawDate: input.drawDate }]).map(
          ({ contest, drawDate }) => {
            const window = windows.find((candidate) => candidate.open && candidate.contest === contest);
            if (!window?.open) {
              const first = windows[0];
              throw drawClosed(first?.open && !input.selections
                ? `As apostas agora valem para o concurso ${first.contest}. Confira e aposte de novo.`
                : first && !first.open
                  ? CAIXA_CLOSED_MESSAGES[first.reason]
                  : 'Um dos concursos selecionados encerrou. Confira as datas.');
            }
            if (drawDate && window.drawDate !== drawDate) {
              throw drawClosed('A data do sorteio mudou. Confira a nova data antes de apostar.');
            }
            return window;
          },
        ).sort((a, b) => a.contest - b.contest);

        // Tabela do comprador, com a trava da cotação até o fim da compra (como nas Loterias).
        const quotes = await this.quotes.loadForSale(tx, tenant.id, session.userId);
        const items = input.items.map((item, i) => toItemRow(item, i, quotes, input.game));
        const total = items.reduce((sum, item) => sum + item.totalCents, 0n);
        if (total * BigInt(selected.length) > BigInt(Number.MAX_SAFE_INTEGER)) {
          throw invalid('items', 'Valor muito alto.');
        }

        const tickets: TicketWithItems[] = [];
        // O trigger obtém os locks dos concursos em ordem antes que o primeiro débito obtenha o lock da carteira.
        for (const window of selected) {
          const ticket = await tx.lotteryTicket.create({
            data: {
              tenantId: tenant.id,
              userId: session.userId,
              purchaseKey: input.idempotencyKey,
              drawDate: toDate(window.drawDate),
              // Nome e código do pule: o trigger grava os do jogo e do concurso.
              lottery: input.game.toUpperCase(),
              drawHour: brasiliaNow(window.drawAt).hour,
              closesAt: new Date(window.closesAt),
              totalCents: total,
              quoteTable: quotes.tableLabel,
              game: input.game,
              contest: window.contest,
            },
          });
          tickets.push({ ...ticket, items });
        }
        for (const ticket of tickets) {
          await tx.lotteryTicketItem.createMany({
            data: items.map((item) => ({ ...item, tenantId: tenant.id, ticketId: ticket.id })),
          });
          await tx.$executeRaw`SELECT lottery_debit(${ticket.id}::uuid)`;
        }
        return purchaseResponse(tx, tenant.id, session.userId, tickets);
      });
    } catch (error) {
      if (hasSqlState(error, 'SJ001')) throw new AppError(409, 'INSUFFICIENT_FUNDS', 'Saldo insuficiente.');
      // O banco confere o concurso de novo (pode ter fechado, saído o resultado ou sido cancelado no meio).
      if (hasSqlState(error, 'SJ002')) throw drawClosed();
      if (isUniqueViolation(error) && JSON.stringify(error.meta ?? {}).includes('purchase_key')) {
        const raced = await this.findByKey(tenant.id, session.userId, input.idempotencyKey);
        if (raced.length > 0) return this.replay(tenant.id, raced, input);
      }
      throw error;
    }
  }

  private findByKey(tenantId: string, userId: string, purchaseKey: string): Promise<TicketWithItems[]> {
    return this.db.withTenant(tenantId, (tx) =>
      tx.lotteryTicket.findMany({
        where: { tenantId, userId, purchaseKey },
        include: { items: { orderBy: { position: 'asc' } } },
      }),
    );
  }

  /** Mesma chave com outra compra é erro do cliente; com a mesma compra, devolve o pule original. */
  private replay(
    tenantId: string,
    existing: TicketWithItems[],
    input: PlaceCaixaTicketInput,
    tx?: TenantTx,
  ): Promise<PlaceLotteryTicketsResponse> {
    const selected = input.selections ?? [{ contest: input.contest, drawDate: input.drawDate }];
    const tickets = [...existing].sort((a, b) => (a.contest ?? 0) - (b.contest ?? 0));
    const byContest = new Map(selected.map((selection) => [selection.contest, selection]));
    const same =
      tickets.length === selected.length &&
      tickets.every((ticket) => {
        const selection = ticket.contest === null ? undefined : byContest.get(ticket.contest);
        return selection && ticket.game === input.game &&
          (!selection.drawDate || ticket.drawDate.toISOString().slice(0, 10) === selection.drawDate) &&
          ticket.items.length === input.items.length &&
          ticket.items.every((item, i) => sameItem(item, input.items[i]!));
      });
    if (!same) throw new AppError(409, 'CONFLICT', 'Chave de compra já usada em outra aposta.');
    const userId = tickets[0]!.userId;
    return tx
      ? purchaseResponse(tx, tenantId, userId, tickets)
      : this.db.withTenant(tenantId, (tx) => purchaseResponse(tx, tenantId, userId, tickets));
  }
}

/** Confere e monta um volante com a cotação atual da tabela (nunca vende por prêmio diferente do que o jogador viu). */
function toItemRow(
  item: PlaceCaixaTicketInput['items'][number],
  i: number,
  quotes: PublicQuotes,
  game: PlaceCaixaTicketInput['game'],
): ItemRow {
  if (!isValidCaixaPick(game, item.numbers)) {
    throw invalid(`items.${i}.numbers`, 'Volante inválido: confira a quantidade e as dezenas marcadas.');
  }
  const size = item.numbers.length;
  const quoteCents = caixaQuoteCents(quotes, game, size);
  if (quoteCents <= 0) throw invalid(`items.${i}.numbers`, 'Quantidade de dezenas não disponível.');
  if (quoteCents !== item.quoteCents) {
    throw new AppError(409, 'QUOTE_CHANGED', 'A cotação mudou. Confira os prêmios antes de apostar.');
  }
  return {
    position: i + 1,
    parentPosition: null,
    modality: caixaModalityId(game, size),
    placement: CAIXA_PLACEMENT,
    guesses: item.numbers,
    amountCents: BigInt(item.amountCents),
    split: 'total',
    totalCents: BigInt(item.amountCents),
    quoteCents,
    centenaQuoteCents: null,
    possiblePrizeCents: BigInt(caixaPrizeCents(item.amountCents, quoteCents)),
    isGift: false,
  };
}
