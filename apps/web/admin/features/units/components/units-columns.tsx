'use client';

import type { AdminUserListItem } from '@sysjb/contracts';
import Link from 'next/link';
import { type ReportColumn } from '@/admin/components/report-table';
import { Badge } from '@/admin/components/ui/badge';
import { formatCommission } from '@/lib/admin/commission';
import { dailyLimitText } from '@/lib/admin/units';

const GREEN = 'border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300';
const RED = 'border-transparent bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300';

const onOff = (on: boolean, labels: [string, string] = ['Ligado', 'Desligado']) => (
  <Badge variant={on ? 'default' : 'outline'}>{on ? labels[0] : labels[1]}</Badge>
);

/** Colunas da lista de unidades. O nome abre a gaveta com as configurações da unidade. */
export function unitsColumns(
  /** Endereço da tela com a unidade aberta. */
  detailHref: (id: string) => string,
  /** Abre a gaveta já (antes de a navegação terminar). */
  onOpen: (id: string) => void,
): ReportColumn<AdminUserListItem>[] {
  return [
    {
      id: 'unit',
      header: 'Unidade',
      cell: (unit) => (
        <Link
          href={detailHref(unit.id)}
          scroll={false}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
            onOpen(unit.id);
          }}
          aria-label={`Configurar a unidade ${unit.displayId} ${unit.name}`}
          className="hover:underline"
        >
          <span className="text-muted-foreground tabular-nums">{unit.displayId}</span> |{' '}
          <span className="font-medium text-primary uppercase">{unit.name}</span>
        </Link>
      ),
    },
    {
      id: 'status',
      header: 'Situação',
      cell: (unit) =>
        unit.status === 'BLOCKED' ? (
          <Badge variant="outline" className={RED}>
            Bloqueada
          </Badge>
        ) : (
          <Badge variant="outline" className={GREEN}>
            Ativa
          </Badge>
        ),
    },
    { id: 'region', header: 'Região', cell: (unit) => unit.region ?? '—' },
    {
      id: 'commission',
      header: 'Comissão',
      // Cotação em uso e a % da unidade (ex.: "800/1/8000, 0%"); o nome da tabela fica na dica.
      cell: (unit) => (
        <span
          className="whitespace-nowrap tabular-nums"
          title={`${unit.quoteTable.own ? 'Tabela' : 'Padrão da banca'}: ${unit.quoteTable.name}`}
        >
          <span className="font-medium">{unit.quoteTable.label}</span>, {formatCommission(unit.unitCommissionBps)}
        </span>
      ),
    },
    {
      id: 'promoter',
      header: 'Promotor',
      // Promotor que indicou a unidade e a % dele (o "Cobrador" do sistema antigo).
      cell: (unit) =>
        unit.promoter ? (
          <div className="flex flex-col">
            <span className="uppercase">{unit.promoter.name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatCommission(unit.promoter.commissionBps)}
            </span>
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { id: 'gift', header: 'Milhar Brinde', cell: (unit) => onOff(unit.giftMilharEnabled) },
    { id: 'retain', header: 'Reter prêmios', cell: (unit) => onOff(unit.retainPrizes, ['Sim', 'Não']) },
    {
      id: 'dailyLimit',
      header: <div className="text-end">Limite diário</div>,
      cell: (unit) => <div className="text-end tabular-nums">{dailyLimitText(unit)}</div>,
    },
  ];
}
