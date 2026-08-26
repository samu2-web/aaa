import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Cuentas semanticas.
 *
 * El movimiento que hace portable la contabilidad: las reglas de asiento nunca
 * nombran un codigo de cuenta. Nombran un CONCEPTO -- CUSTOMER_ADVANCES,
 * RENTAL_REVENUE -- y cada pais lo traduce a su propio plan. La misma regla
 * "la seña cobrada es un pasivo" escribe 2.1.2 en Argentina, 438 en España y
 * 2010 en Estados Unidos, sin una sola linea de codigo distinta.
 */

export type AccountType =
  | 'asset' | 'contra_asset' | 'liability'
  | 'equity' | 'contra_equity' | 'revenue' | 'expense';

/** Lado normal del saldo de cada tipo de cuenta. */
export const NORMAL_SIDE: Record<AccountType, 'debit' | 'credit'> = Object.freeze({
  asset: 'debit', contra_asset: 'credit', liability: 'credit',
  equity: 'credit', contra_equity: 'debit', revenue: 'credit', expense: 'debit',
});

/** Catalogo cerrado de conceptos que el dominio puede usar. */
export const ACCOUNT_KEYS = Object.freeze({
  CASH: 'asset', BANK: 'asset', PSP_CLEARING: 'asset', ACCOUNTS_RECEIVABLE: 'asset',
  INVENTORY: 'asset', SUPPLIES: 'asset', PREPAID: 'asset', TAX_RECEIVABLE: 'asset',
  LAND: 'asset', BUILDINGS: 'asset', COURT_SURFACE: 'asset', COURT_STRUCTURE: 'asset',
  LIGHTING: 'asset', SPORTS_EQUIPMENT: 'asset', IT_EQUIPMENT: 'asset',
  ACCUM_DEPRECIATION: 'contra_asset',

  ACCOUNTS_PAYABLE: 'liability', CUSTOMER_ADVANCES: 'liability',
  UNEARNED_PACKAGES: 'liability', UNEARNED_MEMBERSHIPS: 'liability',
  WAGES_PAYABLE: 'liability', PAYROLL_TAX_PAYABLE: 'liability',
  TAX_PAYABLE: 'liability', OTHER_TAX_PAYABLE: 'liability',
  LOANS_CURRENT: 'liability', LOANS_NONCURRENT: 'liability',

  CAPITAL: 'equity', RETAINED_EARNINGS: 'equity', OWNER_DRAWINGS: 'contra_equity',

  RENTAL_REVENUE: 'revenue', MEMBERSHIP_REVENUE: 'revenue', SCHOOL_REVENUE: 'revenue',
  TOURNAMENT_REVENUE: 'revenue', SHOP_REVENUE: 'revenue', EQUIPMENT_RENTAL_REVENUE: 'revenue',
  NOSHOW_REVENUE: 'revenue', BREAKAGE_REVENUE: 'revenue',

  COGS: 'expense', WAGES_EXPENSE: 'expense', PAYROLL_TAX_EXPENSE: 'expense',
  UTILITIES: 'expense', MAINTENANCE: 'expense', RENT_EXPENSE: 'expense', INSURANCE: 'expense',
  PSP_FEES: 'expense', MARKETING: 'expense', PROFESSIONAL_FEES: 'expense',
  DEPRECIATION_EXPENSE: 'expense', INTEREST_EXPENSE: 'expense', TAX_EXPENSE: 'expense',
  CASH_OVER_SHORT: 'expense',
}) satisfies Record<string, AccountType>;

export type AccountKey = keyof typeof ACCOUNT_KEYS;
export type AccountDef = { key: string; code: string; name: string; type: AccountType };
export type Chart = Record<string, AccountDef>;
export type ChartPack = { id: string; name: string; standard: string; accounts: Record<string, { code: string; name: string }> };

const here = join(dirname(fileURLToPath(import.meta.url)), 'coa');
const PACKS = new Map<string, ChartPack>();
for (const f of readdirSync(here).filter((f) => f.endsWith('.json'))) {
  const p = JSON.parse(readFileSync(join(here, f), 'utf8')) as ChartPack;
  PACKS.set(p.id, Object.freeze(p));
}

export const chartPackIds = (): string[] => [...PACKS.keys()].sort();
export const chartPack = (id: string): ChartPack => PACKS.get(id) ?? PACKS.get('generic')!;

/**
 * Plan de cuentas concreto: concepto -> {code, name, type}.
 *
 * Lo que un pack no define se hereda del generico, de modo que ningun pais queda
 * a medias por una cuenta que su plantilla todavia no contempla. Mexico puede
 * empezar por las quince cuentas que usa de verdad.
 */
export function chartFor(packId: string): Chart {
  const generic = PACKS.get('generic')!;
  const pack = chartPack(packId);
  const out: Chart = {};
  for (const key of Object.keys(ACCOUNT_KEYS) as AccountKey[]) {
    const src = pack.accounts[key] ?? generic.accounts[key];
    if (!src) throw new Error(`El plan de cuentas no define el concepto ${key}`);
    out[key] = { key, code: src.code, name: src.name, type: ACCOUNT_KEYS[key] };
  }
  return out;
}

/** Verifica que un pack no invente conceptos fuera del catalogo. */
export function validatePack(pack: ChartPack): true {
  const unknown = Object.keys(pack.accounts).filter((k) => !Object.hasOwn(ACCOUNT_KEYS, k));
  if (unknown.length) throw new Error(`Conceptos desconocidos en ${pack.id}: ${unknown.join(', ')}`);
  return true;
}
