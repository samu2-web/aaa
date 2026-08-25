// @ts-check
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Registro de paises. Cada pais es un archivo JSON: moneda, zona horaria por
 * defecto, regimen de impuesto sobre ventas, mes de inicio del ejercicio, primer
 * dia de la semana, redondeo de efectivo, plan de cuentas y adaptador de
 * facturacion. Sumar un pais es agregar un archivo, no tocar el codigo.
 */
const here = dirname(fileURLToPath(import.meta.url));

/** @type {Map<string, any>} */
const REGIONS = new Map();
for (const f of readdirSync(here).filter((f) => f.endsWith('.json'))) {
  const r = JSON.parse(readFileSync(join(here, f), 'utf8'));
  REGIONS.set(r.code, Object.freeze(r));
}

export const regionCodes = () => [...REGIONS.keys()].sort();
export const listRegions = () => regionCodes().map((c) => REGIONS.get(c));

/** Perfil por defecto para un pais no registrado: sin impuesto, ano calendario. */
export const FALLBACK = Object.freeze({
  code: 'XX', name: 'Generic', locales: ['en'], currency: 'USD', timezone: 'UTC',
  tax: { mode: 'none', rounding: 'half-up', rates: [] },
  fiscalYearStartMonth: 1, weekStart: 1, cashRoundingStep: 0,
  coa: 'generic', invoicing: 'sequential', phoneCode: '',
});

/** @param {string} code ISO 3166-1 alfa-2 */
export function region(code) {
  return REGIONS.get(String(code).toUpperCase()) ?? FALLBACK;
}

export function hasRegion(code) {
  return REGIONS.has(String(code).toUpperCase());
}
