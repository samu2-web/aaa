import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { TaxConfig } from './tax.ts';

/**
 * Registro de paises.
 *
 * Cada pais es un archivo JSON: moneda, zona horaria por defecto, regimen de
 * impuesto sobre ventas, mes de inicio del ejercicio, primer dia de la semana,
 * redondeo de efectivo, plan de cuentas y adaptador de facturacion. Sumar un
 * pais es agregar un archivo, no tocar el codigo.
 */
export type RegionPack = {
  readonly code: string;
  readonly name: string;
  readonly locales: readonly string[];
  readonly currency: string;
  readonly timezone: string;
  readonly tax: TaxConfig;
  readonly fiscalYearStartMonth: number;
  readonly weekStart: number;
  readonly cashRoundingStep: number;
  readonly coa: string;
  readonly invoicing: string;
  readonly phoneCode: string;
};

const here = join(dirname(fileURLToPath(import.meta.url)), 'regions');

const REGIONS = new Map<string, RegionPack>();
for (const f of readdirSync(here).filter((f) => f.endsWith('.json'))) {
  const r = JSON.parse(readFileSync(join(here, f), 'utf8')) as RegionPack;
  REGIONS.set(r.code, Object.freeze(r));
}

export const regionCodes = (): string[] => [...REGIONS.keys()].sort();
export const listRegions = (): RegionPack[] => regionCodes().map((c) => REGIONS.get(c)!);
export const hasRegion = (code: string): boolean => REGIONS.has(String(code).toUpperCase());

/** Perfil por defecto para un pais no registrado: sin impuesto, año calendario. */
export const FALLBACK: RegionPack = Object.freeze({
  code: 'XX', name: 'Generic', locales: ['en'], currency: 'USD', timezone: 'UTC',
  tax: { mode: 'none' as const, rounding: 'half-up' as const, rates: [] },
  fiscalYearStartMonth: 1, weekStart: 1, cashRoundingStep: 0,
  coa: 'generic', invoicing: 'sequential', phoneCode: '',
});

/** @param code ISO 3166-1 alfa-2 */
export function region(code: string): RegionPack {
  return REGIONS.get(String(code).toUpperCase()) ?? FALLBACK;
}
