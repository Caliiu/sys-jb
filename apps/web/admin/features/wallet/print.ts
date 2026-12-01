import type { AdminPromoterOption } from '@sysjb/contracts';
import type { PlayerOption } from '@/app/admin/actions';
import { walletFilterParts } from '@/lib/admin/wallet-movements-format';
import type { WalletMovementKind, WalletMovementsQuery } from '@/lib/admin/wallet-movements-query';
import { formatDateTime } from '@/lib/datetime';

/** Filtros na impressão (o cartão de filtros não sai no papel) e quando foi gerado. */
export function walletPrintParts(
  kind: WalletMovementKind,
  query: WalletMovementsQuery,
  options: { promoters: AdminPromoterOption[] | null; player: PlayerOption | null; nowIso: string },
): string[] {
  const promoter = options.promoters?.find((p) => p.id === query.promoterId);
  const player = options.player && options.player.id === query.userId ? options.player : null;
  return [
    ...walletFilterParts(kind, query, {
      promoterLabel: promoter ? `${promoter.displayId} · ${promoter.name}` : null,
      playerLabel: player ? `${player.displayId} | ${player.name}` : null,
    }),
    `Gerado em ${formatDateTime(options.nowIso)}`,
  ];
}
