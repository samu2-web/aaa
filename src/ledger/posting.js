// @ts-check
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { id } from '../db/db.js';
import { fiscalYearOf, wallOf } from '../core/time.js';
import { ACCOUNT_KEYS } from './accounts.js';

const RULES = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'posting-rules.json'), 'utf8'),
);

export const ruleTypes = () => Object.keys(RULES).sort();
export const rule = (type) => RULES[type];

/**
 * Resuelve una pata: "@algo" viene del evento, un nombre suelto es un concepto
 * contable fijo. Asi la misma regla sirve para un cobro en efectivo, por
 * transferencia o por pasarela sin duplicar la regla.
 */
function resolveAccount(spec, payload) {
  const key = spec.startsWith('@') ? payload[spec.slice(1)] : spec;
  if (!key) throw new Error(`La regla necesita ${spec} en el evento`);
  if (!Object.hasOwn(ACCOUNT_KEYS, key)) throw new Error(`Concepto contable desconocido: ${key}`);
  return key;
}

function resolveAmount(spec, payload) {
  const v = payload[spec];
  if (v === undefined || v === null) return 0;
  if (!Number.isInteger(v)) throw new TypeError(`El importe ${spec} debe ser entero, es ${v}`);
  if (v < 0) throw new RangeError(`El importe ${spec} no puede ser negativo (usa la pata contraria)`);
  return v;
}

/**
 * Construye el asiento a partir de la regla, sin tocar la base.
 *
 * Las patas de importe cero se descartan. Ese detalle es lo que permite que la
 * MISMA regla funcione en un pais con IVA y en uno sin impuesto sobre ventas:
 * alli la pata de impuesto vale cero y simplemente no existe.
 *
 * @param {string} eventType
 * @param {Record<string, any>} payload
 * @param {Record<string, {code:string,name:string,type:string}>} chart
 */
export function buildEntry(eventType, payload, chart) {
  const r = RULES[eventType];
  if (!r) throw new Error(`No hay regla de asiento para el evento ${eventType}`);

  const lines = [];
  for (const leg of r.legs) {
    const amount = resolveAmount(leg.amount, payload);
    if (amount === 0) continue;
    const key = resolveAccount(leg.account, payload);
    const acct = chart[key];
    if (!acct) throw new Error(`El plan de cuentas no tiene el concepto ${key}`);
    lines.push({
      accountKey: key,
      accountCode: acct.code,
      accountName: acct.name,
      side: leg.side,
      amount,
      costCenter: payload.cost_center ?? null,
    });
  }

  if (lines.length === 0) throw new Error(`El evento ${eventType} no genera ninguna pata con importe`);

  const debit = lines.filter((l) => l.side === 'debit').reduce((a, l) => a + l.amount, 0);
  const credit = lines.filter((l) => l.side === 'credit').reduce((a, l) => a + l.amount, 0);
  if (debit !== credit) {
    throw new Error(
      `Asiento desbalanceado en ${eventType}: debe ${debit} distinto de haber ${credit}. No se persiste.`,
    );
  }

  return { eventType, memo: r.memo, lines, debit, credit };
}

/**
 * Persiste el asiento. Idempotente: el mismo event_key nunca escribe dos veces,
 * asi un reintento de red no duplica la contabilidad.
 *
 * @returns {{status:'posted'|'duplicate', entryId:string|null}}
 */
export function post(db, { tenantId, venueId, eventType, eventKey, payload, chart, occurredAt, currency, fiscalStartMonth = 1, timezone = 'UTC', sourceType = null, sourceId = null }) {
  const existing = db.prepare('SELECT id FROM journal_entries WHERE tenant_id = ? AND event_key = ?')
    .get(tenantId, eventKey);
  if (existing) return { status: 'duplicate', entryId: String(existing.id) };

  const entry = buildEntry(eventType, payload, chart);
  const entryId = id('je');
  const fy = fiscalYearOf(wallOf(occurredAt, timezone), fiscalStartMonth).label;

  db.prepare(`INSERT INTO journal_entries
      (id, tenant_id, venue_id, occurred_at, fiscal_year, currency, event_type, event_key, source_type, source_id, memo)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(entryId, tenantId, venueId ?? null, occurredAt, fy, currency, eventType, eventKey, sourceType, sourceId, entry.memo ?? '');

  const ins = db.prepare(`INSERT INTO journal_lines
      (id, entry_id, tenant_id, account_key, account_code, side, amount_minor, cost_center, occurred_at)
      VALUES (?,?,?,?,?,?,?,?,?)`);
  for (const l of entry.lines) {
    ins.run(id('jl'), entryId, tenantId, l.accountKey, l.accountCode, l.side, l.amount, l.costCenter, occurredAt);
  }
  return { status: 'posted', entryId };
}

/**
 * Correccion: nunca se edita ni se borra un asiento, se escribe el inverso.
 * Es la unica forma de que la historia contable siga siendo auditable.
 */
export function reverse(db, entryId, { reason, occurredAt }) {
  const e = db.prepare('SELECT * FROM journal_entries WHERE id = ?').get(entryId);
  if (!e) throw new Error(`No existe el asiento ${entryId}`);
  const lines = db.prepare('SELECT * FROM journal_lines WHERE entry_id = ?').all(entryId);
  const newId = id('je');
  db.prepare(`INSERT INTO journal_entries
      (id, tenant_id, venue_id, occurred_at, fiscal_year, currency, event_type, event_key, source_type, source_id, memo, reverses)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(newId, e.tenant_id, e.venue_id, occurredAt, e.fiscal_year, e.currency,
      `${e.event_type}.reversal`, `reversal:${entryId}`, e.source_type, e.source_id,
      `Contra-asiento: ${reason}`, entryId);
  const ins = db.prepare(`INSERT INTO journal_lines
      (id, entry_id, tenant_id, account_key, account_code, side, amount_minor, cost_center, occurred_at)
      VALUES (?,?,?,?,?,?,?,?,?)`);
  for (const l of lines) {
    ins.run(id('jl'), newId, l.tenant_id, l.account_key, l.account_code,
      l.side === 'debit' ? 'credit' : 'debit', l.amount_minor, l.cost_center, occurredAt);
  }
  return newId;
}
