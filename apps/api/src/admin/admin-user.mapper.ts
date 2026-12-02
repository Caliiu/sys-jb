import {
  type AdminUnitQuoteTable,
  type AdminUnitSettings,
  type AdminUserDetail,
  type AdminUserListItem,
  UNIT_TYPES,
  type UnitType,
  defaultQuotes,
} from '@sysjb/contracts';
import type { User, Wallet } from '@sysjb/database';
import type { QuoteTableRef } from '../quotes/quotes.service.js';
import { toPublicWallet } from '../users/user.mapper.js';

/** Campos da unidade lidos de users (lista e detail). */
export const UNIT_SELECT = {
  region: true,
  unitCommissionBps: true,
  quoteTableId: true,
  giftMilharEnabled: true,
  retainPrizes: true,
  dailyLimitEnabled: true,
  dailyLimitCents: true,
} as const;

export type UnitSource = Pick<
  User,
  | 'region'
  | 'unitCommissionBps'
  | 'quoteTableId'
  | 'giftMilharEnabled'
  | 'retainPrizes'
  | 'dailyLimitEnabled'
  | 'dailyLimitCents'
>;

/** Tabela que vale para a unidade: a própria, senão a padrão da banca, senão a padrão do código (banca sem tabela). */
export function effectiveQuoteTable(
  quoteTableId: string | null,
  tables: Map<string, QuoteTableRef>,
): AdminUnitQuoteTable {
  const own = quoteTableId ? tables.get(quoteTableId) : undefined;
  if (own) return { ...own, own: true };
  const fallback = [...tables.values()].find((t) => t.isDefault);
  if (fallback) return { ...fallback, own: false };
  const label = defaultQuotes().tableLabel;
  return { id: null, name: label, label, isDefault: true, own: false };
}

export function toUnitSettings(user: UnitSource, tables: Map<string, QuoteTableRef>): AdminUnitSettings {
  return {
    region: user.region,
    unitCommissionBps: user.unitCommissionBps,
    quoteTable: effectiveQuoteTable(user.quoteTableId, tables),
    giftMilharEnabled: user.giftMilharEnabled,
    retainPrizes: user.retainPrizes,
    dailyLimitEnabled: user.dailyLimitEnabled,
    dailyLimitCents: user.dailyLimitCents,
  };
}

const toRef = (user: Pick<User, 'id' | 'displayId' | 'name'>) => ({
  id: user.id,
  displayId: user.displayId,
  name: user.name,
});

/** Campos das listas de usuários (página de usuários, indicados do promotor, busca). */
export const ADMIN_LIST_SELECT = {
  id: true,
  displayId: true,
  name: true,
  document: true,
  phone: true,
  status: true,
  createdAt: true,
  ...UNIT_SELECT,
  collectorCommissionBps: true,
  collector: { select: { id: true, displayId: true, name: true, promoterCommissionBps: true } },
  referredBy: { select: { id: true, displayId: true, name: true, promoterCommissionBps: true } },
} as const;

export type AdminUserListSource = Pick<
  User,
  'id' | 'displayId' | 'name' | 'document' | 'phone' | 'status' | 'createdAt' | 'collectorCommissionBps'
> &
  UnitSource & {
    collector: Pick<User, 'id' | 'displayId' | 'name' | 'promoterCommissionBps'> | null;
    referredBy: Pick<User, 'id' | 'displayId' | 'name' | 'promoterCommissionBps'> | null;
  };

/** Lista: CPF e telefone completos (só dígitos), para o operador identificar o usuário. */
export function toAdminListItem(user: AdminUserListSource, tables: Map<string, QuoteTableRef>): AdminUserListItem {
  const collector = user.collector ?? (user.collectorCommissionBps === null ? user.referredBy : null);
  return {
    ...toUnitSettings(user, tables),
    id: user.id,
    displayId: user.displayId,
    name: user.name,
    document: user.document,
    phone: user.phone,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    referredBy: user.referredBy ? toRef(user.referredBy) : null,
    promoter:
      collector?.promoterCommissionBps != null
        ? { ...toRef(collector), commissionBps: user.collectorCommissionBps ?? collector.promoterCommissionBps }
        : null,
  };
}

type DetailSource = Omit<User, 'passwordHash'> & {
  referredBy: Pick<User, 'id' | 'displayId' | 'name' | 'promoterCommissionBps'> | null;
  collector: Pick<User, 'name'> | null;
};

/** Detalhe: dados completos para o operador conferir e corrigir. Nunca inclui o hash da senha. */
export function toAdminDetail(
  user: DetailSource,
  wallet: Wallet,
  lastLoginAt: Date | null,
  unit: { tables: Map<string, QuoteTableRef>; todaySpentCents: number },
): AdminUserDetail {
  return {
    ...toUnitSettings(user, unit.tables),
    todaySpentCents: unit.todaySpentCents,
    disabledDrawIds: user.disabledDrawIds,
    fazendinhaEnabled: user.fazendinhaEnabled,
    casinoEnabled: user.casinoEnabled,
    collectorId: user.collectorId,
    collectorName: user.collector?.name ?? null,
    unitModalityCommissionBps: user.unitModalityCommissionBps as Record<string, number>,
    collectorCommissionBps: user.collectorCommissionBps,
    collectorCommissionBase: user.collectorCommissionBase === 'net' ? 'net' : 'gross',
    fazendinhaCollectorCommissionBps: user.fazendinhaCollectorCommissionBps,
    id: user.id,
    displayId: user.displayId,
    name: user.name,
    email: user.email ?? null,
    unitNotes: user.unitNotes,
    unitType: UNIT_TYPES.includes(user.unitType as UnitType)
      ? (user.unitType as UnitType)
      : user.promoterCommissionBps === null ? 'UNIT' : 'PROMOTER',
    webAccessEnabled: user.webAccessEnabled,
    phone: user.phone,
    document: user.document,
    birthDate: user.birthDate.toISOString().slice(0, 10),
    inviteCode: user.inviteCode,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: lastLoginAt ? lastLoginAt.toISOString() : null,
    wallet: toPublicWallet(wallet, user.retainPrizes),
    promoterCommissionBps: user.promoterCommissionBps,
    casinoCommissionBps: user.casinoCommissionBps,
    referredBy: user.referredBy,
  };
}
