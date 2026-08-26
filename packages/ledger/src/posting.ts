import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ACCOUNT_KEYS } from './accounts.ts';
import type { Chart } from './accounts.ts';

/**
 * El motor de asientos, sin base de datos.
 *
 * Construye el asiento y lo valida; persistirlo es problema de otro. Asi la
 * regla mas delicada del sistema -- que el debe iguale al haber -- se prueba sin
 * levantar PostgreSQL.
 *
 * Cambio respecto de la version anterior: las reglas ENTRAN por parametro en vez
 * de leerse de un archivo. Ahora viven en la tabla posting_rules, que es lo que
 * permite cambiar como se contabiliza un evento sin un despliegue.
 */

export type Leg = { side: 'debit' | 'credit'; account: string; amount: string };
export type PostingRule = { eventType: string; memo: string; legs: Leg[] };
export type EntryLine = {
  accountKey: string; accountCode: string; accountName: string;
  side: 'debit' | 'credit'; amount: number; costCenterId: string | null;
};
export type BuiltEntry = { eventType: string; memo: string; lines: EntryLine[]; debit: number; credit: number };
export type Payload = Record<string, unknown>;

/**
 * Resuelve una pata: "@algo" viene del evento, un nombre suelto es un concepto
 * fijo. Asi la misma regla sirve para un cobro en efectivo, por transferencia o
 * por pasarela sin duplicarla.
 */
function resolveAccount(spec: string, payload: Payload): string {
  const key = spec.startsWith('@') ? payload[spec.slice(1)] : spec;
  if (typeof key !== 'string' || !key) throw new Error(`La regla necesita ${spec} en el evento`);
  if (!Object.hasOwn(ACCOUNT_KEYS, key)) throw new Error(`Concepto contable desconocido: ${key}`);
  return key;
}

function resolveAmount(spec: string, payload: Payload): number {
  const v = payload[spec];
  if (v === undefined || v === null) return 0;
  if (typeof v !== 'number' || !Number.isInteger(v)) {
    throw new TypeError(`El importe ${spec} debe ser entero, es ${String(v)}`);
  }
  if (v < 0) throw new RangeError(`El importe ${spec} no puede ser negativo (usa la pata contraria)`);
  return v;
}

/**
 * Construye y valida el asiento.
 *
 * Las patas de importe cero se descartan. Ese detalle es lo que permite que la
 * MISMA regla funcione en un pais con IVA y en uno sin impuesto sobre ventas:
 * alli la pata de impuesto vale cero y simplemente no existe.
 */
export function buildEntry(rule: PostingRule, payload: Payload, chart: Chart): BuiltEntry {
  const lines: EntryLine[] = [];
  for (const leg of rule.legs) {
    const amount = resolveAmount(leg.amount, payload);
    if (amount === 0) continue;
    const key = resolveAccount(leg.account, payload);
    const acct = chart[key];
    if (!acct) throw new Error(`El plan de cuentas no tiene el concepto ${key}`);
    lines.push({
      accountKey: key, accountCode: acct.code, accountName: acct.name,
      side: leg.side, amount,
      costCenterId: (payload.cost_center as string | undefined) ?? null,
    });
  }

  if (lines.length === 0) throw new Error(`El evento ${rule.eventType} no genera ninguna pata con importe`);

  const debit = lines.filter((l) => l.side === 'debit').reduce((a, l) => a + l.amount, 0);
  const credit = lines.filter((l) => l.side === 'credit').reduce((a, l) => a + l.amount, 0);
  if (debit !== credit) {
    throw new Error(
      `Asiento desbalanceado en ${rule.eventType}: debe ${debit} distinto de haber ${credit}. No se persiste.`,
    );
  }
  return { eventType: rule.eventType, memo: rule.memo, lines, debit, credit };
}

/** Las reglas de fabrica, para sembrar la tabla posting_rules de un tenant nuevo. */
export function defaultRules(): PostingRule[] {
  const raw = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'posting-rules.json'), 'utf8'),
  ) as Record<string, { memo: string; legs: Leg[] }>;
  return Object.entries(raw).map(([eventType, r]) => ({ eventType, memo: r.memo, legs: r.legs }));
}
