import {
  type AdminMovementRow,
  type BrazilianUf,
  MOVEMENT_NO_REGION,
  type MovementRegionFilter,
  type MovementReportMode,
  type MovementTotals,
} from '@sysjb/contracts';
import { formatBrl } from '../currency';

/** Nome de cada UF (região da unidade). */
export const UF_NAMES: Record<BrazilianUf, string> = {
  AC: 'Acre',
  AL: 'Alagoas',
  AP: 'Amapá',
  AM: 'Amazonas',
  BA: 'Bahia',
  CE: 'Ceará',
  DF: 'Distrito Federal',
  ES: 'Espírito Santo',
  GO: 'Goiás',
  MA: 'Maranhão',
  MT: 'Mato Grosso',
  MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais',
  PA: 'Pará',
  PB: 'Paraíba',
  PR: 'Paraná',
  PE: 'Pernambuco',
  PI: 'Piauí',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul',
  RO: 'Rondônia',
  RR: 'Roraima',
  SC: 'Santa Catarina',
  SP: 'São Paulo',
  SE: 'Sergipe',
  TO: 'Tocantins',
};

export const NO_REGION_LABEL = 'Sem região';

/** "SP · São Paulo"; null = "Sem região". */
export const regionLabel = (region: string | null) =>
  region ? (Object.hasOwn(UF_NAMES, region) ? `${region} · ${UF_NAMES[region as BrazilianUf]}` : region) : NO_REGION_LABEL;

/** Região do filtro: '' = todas; 'none' = sem região. */
export const movementRegionFilterText = (region: MovementRegionFilter | '') =>
  region === '' ? 'Todas as regiões' : regionLabel(region === MOVEMENT_NO_REGION ? null : region);

export const MOVEMENT_MODE_LABELS: Record<MovementReportMode, string> = {
  synthetic: 'Sintético',
  analytic: 'Analítico',
};

/** Colunas de valor, na ordem da tela (e do PDF). */
export const MOVEMENT_MONEY_COLUMNS: ReadonlyArray<{ key: keyof MovementTotals; label: string; red: boolean }> = [
  { key: 'salesCents', label: 'Vendas', red: false },
  { key: 'commissionCents', label: 'Comissão', red: true },
  { key: 'debitsCents', label: 'Débitos', red: false },
  { key: 'creditsCents', label: 'Créditos', red: true },
  { key: 'prizesCents', label: 'Prêmios', red: true },
  { key: 'totalCents', label: 'Total', red: false },
];

/** Valor com sinal na frente do "R$": "-R$ 12,00" (o Total pode ficar negativo). */
export const movementBrl = (cents: number) => (cents < 0 ? `-${formatBrl(-cents)}` : formatBrl(cents));

/** "1020 | JOSÉ ÁVILA" (como na lista de unidades). */
export const movementUnitText = (unit: NonNullable<AdminMovementRow['unit']>) =>
  `${unit.displayId} | ${unit.name.toUpperCase()}`;

export const MOVEMENT_TOTAL_FORMULA = 'Total = Vendas − Comissão + Débitos − Créditos − Prêmios.';
export const MOVEMENT_DATING_NOTE =
  'Vendas pela data da venda (sem os cancelados), prêmios pela data da apuração e comissões, débitos e créditos pela data do lançamento.';

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Pesquisa na página aberta: região (sigla ou nome), unidade (número ou nome) ou valor ("1.234,56"). */
export function matchesMovementSearch(row: AdminMovementRow, search: string): boolean {
  const term = normalize(search.trim());
  if (!term) return true;
  const parts = [
    regionLabel(row.region),
    row.unit ? `${row.unit.displayId} ${row.unit.name}` : '',
    ...MOVEMENT_MONEY_COLUMNS.map((column) => movementBrl(row[column.key])),
  ];
  return parts.some((part) => normalize(part).includes(term));
}
