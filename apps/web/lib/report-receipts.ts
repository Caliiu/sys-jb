import {
  type BalanceReport,
  GIFT_MILHAR_LABEL,
  type LotteryMovementReport,
  type LotterySplit,
  type PublicLotteryItem,
  type PublicLotteryTicket,
  type PuleDetail,
  caixaContestLabel,
  lotteryTicketGameLabel,
  parseCaixaModality,
} from '@sysjb/contracts';
import { formatBrl, formatCents } from './currency';
import { formatCalendarDate, formatShortCalendarDate, formatShortDateTime } from './datetime';
import { MODE_CODE, palpiteLabel } from './fazendinha';
import type { ReceiptPdfContent, ReceiptSection } from './receipt-pdf';

// Conteúdo dos relatórios (Consultar saldo, Movimento loterias, recibo da pule): as mesmas seções montam a
// tela e o PDF de "Compartilhar", então os dois nunca divergem.

/** "7,00 (+)", "4,00 (-)"; com `currency`, "R$ 7,00 (+)". Zero conta como (+). */
export function signedCents(cents: number, currency = false): string {
  const value = currency ? formatBrl(Math.abs(cents)) : formatCents(Math.abs(cents));
  return `${value} (${cents < 0 ? '-' : '+'})`;
}

/** Relatórios > Consultar saldo. */
export function balanceSections(report: BalanceReport): ReceiptSection[] {
  const sections: ReceiptSection[] = [
    [{ left: 'Consulta saldo', right: formatCalendarDate(report.date) }],
    [
      { left: 'T.vendas:', right: formatCents(report.salesCents) },
      { left: 'Comissão:', right: formatCents(report.commissionCents) },
    ],
  ];
  if (report.prizes.length > 0) {
    sections.push(
      [{ left: 'Prêmios' }],
      report.prizes.map((prize) => ({ left: `P.# ${prize.puleNumber}`, right: formatCents(prize.amountCents) })),
    );
  }
  if (report.entries.length > 0) {
    sections.push(
      [{ left: 'Crédito / débitos' }],
      report.entries.map((entry) => ({ left: entry.label, right: signedCents(entry.amountCents) })),
    );
  }
  sections.push(
    [
      { left: 'Mandou:', right: `${formatCents(report.sentCents)} (+)` },
      { left: 'Recebeu:', right: `${formatCents(report.receivedCents)} (-)` },
      { left: 'Saldo ant.:', right: signedCents(report.previousCents, true) },
    ],
    [{ left: 'Haver:', right: signedCents(report.balanceCents, true) }],
  );
  return sections;
}

/** Relatórios > Movimento loterias. */
export function movementSections(report: LotteryMovementReport): ReceiptSection[] {
  if (report.rows.length === 0) return [[{ left: 'Não há movimento na data' }]];
  return [
    [{ left: 'Movimento loterias', right: formatCalendarDate(report.date) }],
    report.rows.map((row) => ({ left: row.code, right: formatCents(row.totalCents) })),
  ];
}

export const splitLabel = (split: LotterySplit) => (split === 'total' ? 'TODOS' : 'CADA');

/**
 * Item de Loterias no recibo (TicketCard e PDF). Milhar Brinde: "MILHAR BRINDE 1 PRÊMIO", valor do brinde / BRINDE.
 * Jogos da Caixa: "QUININHA 12D CONCURSO", as dezenas do volante e o valor / VOLANTE.
 */
export const lotteryCardItem = (item: PublicLotteryItem): PuleCard['items'][number] => ({
  title: `${item.parentPosition ? 'Valendo · ' : ''}${item.isGift ? GIFT_MILHAR_LABEL : item.modalityLabel} ${item.placementLabel}`,
  guesses: item.parentPosition ? [] : item.guesses,
  amountCents: item.amountCents,
  splitLabel: item.isGift ? 'BRINDE' : parseCaixaModality(item.modality) ? 'VOLANTE' : splitLabel(item.split),
  possiblePrizeCents: item.parentPosition ? undefined : item.possiblePrizeCents,
});

/** Sorteio do pule no recibo: a extração ("LT PT RIO 14HS") ou, nos jogos da Caixa, o jogo e o concurso. */
export const ticketLotteryLabel = (ticket: Pick<PublicLotteryTicket, 'lottery' | 'contest'>) =>
  ticket.contest === null ? ticket.lottery : `${ticket.lottery} · ${caixaContestLabel(ticket.contest)}`;

/**
 * Rótulo da data no recibo: "Vale" (o dia da extração); nos jogos da Caixa, a data é a prevista do concurso (vale o
 * número do concurso, mesmo se a Caixa adiar).
 */
export const ticketDateLabel = (ticket: Pick<PublicLotteryTicket, 'contest'>) =>
  ticket.contest === null ? 'Vale' : 'Previsto';

/** Linha do item no texto de "Compartilhar": "MILHAR 1 PRÊMIO: 1234 (R$ 2,00)"; o brinde sai "(BRINDE)". */
export const lotteryShareLine = (item: PublicLotteryItem) => {
  const card = lotteryCardItem(item);
  const guesses = card.guesses.length ? `${card.guesses.join(' ')} ` : '';
  return `${card.title}: ${guesses}(${item.isGift ? 'BRINDE' : formatBrl(item.totalCents)})`;
};

/** Recibo da pule no formato do comprovante da compra (TicketCard). */
export interface PuleCard {
  sellerId: number;
  /** ISO 8601 da venda. */
  stampIso: string;
  drawDate: string;
  quoteTable: string;
  /** Loterias: "Tradicional 1/7", "Tradicional 1/10", "Quininha"…; ausente na Fazendinha. */
  gameLabel?: string;
  /** Rótulo da data ("Vale"; "Previsto" nos jogos da Caixa). Ausente = "Vale". */
  dateLabel?: string;
  lottery: string;
  puleNumber: number;
  items: Array<{
    title: string;
    guesses: string[];
    amountCents: number;
    splitLabel: string;
    /** Ausente na Fazendinha (o comprovante dela não mostra). */
    possiblePrizeCents?: number;
  }>;
  totalCents: number;
  /** ISO 8601 do cancelamento (só Loterias): o recibo diz que a pule não vale mais. */
  canceledAt?: string;
}

export function lotteryTicketCard(ticket: PublicLotteryTicket): PuleCard {
  return {
    sellerId: ticket.sellerId,
    stampIso: ticket.createdAt,
    drawDate: ticket.drawDate,
    quoteTable: ticket.quoteTable,
    gameLabel: lotteryTicketGameLabel(ticket.game),
    dateLabel: ticketDateLabel(ticket),
    lottery: ticketLotteryLabel(ticket),
    puleNumber: ticket.puleNumber,
    items: ticket.items.map(lotteryCardItem),
    totalCents: ticket.totalCents,
  };
}

export function puleCard(detail: PuleDetail): PuleCard {
  if (detail.game === 'lotteries') {
    return {
      ...lotteryTicketCard(detail.ticket),
      ...(detail.canceledAt ? { canceledAt: detail.canceledAt } : {}),
    };
  }
  const { bet } = detail;
  return {
    sellerId: bet.sellerId,
    stampIso: bet.createdAt,
    drawDate: bet.drawDate,
    quoteTable: bet.quoteTable,
    lottery: bet.lottery,
    puleNumber: bet.puleNumber,
    items: [
      {
        // "FAZENDINHA GP-1": modalidade e valor por número em reais.
        title: `Fazendinha ${MODE_CODE[bet.mode]}-${formatCents(bet.stakeCents).replace(/,00$/, '')}`,
        guesses: bet.numbers.map((n) => palpiteLabel(bet.mode, n)),
        amountCents: bet.stakeCents,
        splitLabel: 'CADA',
      },
    ],
    totalCents: bet.totalCents,
  };
}

/** Aviso do recibo de pule cancelada (tela e PDF): a pule não concorre e o valor voltou. */
export const canceledNotice = (canceledAt: string) =>
  `Pule cancelada em ${formatShortDateTime(canceledAt)}. O valor voltou para o seu saldo.`;

/**
 * PDF do recibo: o mesmo conteúdo do TicketCard, com a data/hora da venda no topo. Pule cancelada sai marcada como
 * cancelada (nunca como um comprovante válido).
 */
export function puleReceipt(card: PuleCard, stamp: string): ReceiptPdfContent {
  return {
    title: card.canceledAt ? `Pule #${card.puleNumber} (cancelada)` : `Pule #${card.puleNumber}`,
    sellerId: card.sellerId,
    consultedAt: stamp,
    sections: [
      [{ left: card.canceledAt ? [{ text: 'PULE CANCELADA', bold: true }] : 'Recibo da aposta' }],
      [
        { left: card.dateLabel ?? 'Vale', right: formatShortCalendarDate(card.drawDate) },
        { left: 'Cotação', right: card.quoteTable },
        ...(card.gameLabel ? [{ left: 'Jogo', right: card.gameLabel }] : []),
      ],
      [{ left: card.lottery, right: `#${card.puleNumber}` }],
      ...card.items.map((item) => [
        { left: [{ text: item.title, bold: true }] },
        ...(item.guesses.length ? [{ left: item.guesses.join('  ') }] : []),
        { left: `> ${formatBrl(item.amountCents)} / ${item.splitLabel}` },
        ...(item.possiblePrizeCents === undefined
          ? []
          : [{ left: `> Possível prêmio: ${formatBrl(item.possiblePrizeCents)}` }]),
      ]),
      [{ left: 'Total jogo:', right: formatBrl(card.totalCents) }],
      [{ left: 'A pagar', right: formatBrl(card.totalCents) }],
      [
        {
          left: [
            { text: card.canceledAt ? canceledNotice(card.canceledAt) : 'Confira sua aposta. Boa sorte!', bold: true },
          ],
        },
      ],
    ],
  };
}
