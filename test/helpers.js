import { open, id } from '../src/db/db.js';
import { chartFor } from '../src/ledger/accounts.js';
import { region } from '../src/regions/index.js';
import { invalidateCache } from '../src/ledger/reports.js';
import { contextOf } from '../src/domain/booking.js';
import { fromMajor } from '../src/core/money.js';

/** Club de prueba en el pais que se pida, listo para operar. */
export function club(countryCode, { priceMajor = 100, slotMinutes = 60, courts = 2 } = {}) {
  invalidateCache();
  const db = open();
  const reg = region(countryCode);
  const chart = chartFor(reg.coa);
  const tenantId = id('tn'), venueId = id('vn');
  db.prepare('INSERT INTO tenants VALUES (?,?,?,?,?,?)')
    .run(tenantId, `Club ${countryCode}`, countryCode, reg.coa, reg.currency, Date.now());
  db.prepare('INSERT INTO venues VALUES (?,?,?,?,?,?,?,?,?)')
    .run(venueId, tenantId, `Sede ${countryCode}`, countryCode, reg.timezone, reg.locales[0], reg.currency, '08:00', '23:00');
  const insA = db.prepare('INSERT INTO accounts VALUES (?,?,?,?,?)');
  for (const a of Object.values(chart)) insA.run(tenantId, a.key, a.code, a.name, a.type);

  const courtIds = [];
  for (let i = 0; i < courts; i++) {
    const cid = id('ct');
    courtIds.push(cid);
    db.prepare('INSERT INTO courts VALUES (?,?,?,?,?,?,?)').run(cid, venueId, `Cancha ${i + 1}`, 'padel', slotMinutes, 1, 1);
    db.prepare('INSERT INTO price_rules VALUES (?,?,?,?,?,?,?)')
      .run(id('pr'), cid, 0, 0, 1440, fromMajor(priceMajor, reg.currency).amount, 'unica');
  }
  const customerId = id('cu');
  db.prepare('INSERT INTO customers VALUES (?,?,?,?,?,?,0)').run(customerId, tenantId, 'Cliente Demo', null, null, reg.locales[0]);

  return { db, reg, chart, tenantId, venueId, courtIds, customerId, ctx: contextOf(db, venueId, { region: reg, chart }) };
}

/** Saldo de una cuenta semantica, con su signo natural. */
export function balanceOf(db, tenantId, key) {
  const r = db.prepare(`
    SELECT SUM(CASE WHEN side='debit' THEN amount_minor ELSE 0 END) d,
           SUM(CASE WHEN side='credit' THEN amount_minor ELSE 0 END) c
      FROM journal_lines WHERE tenant_id = ? AND account_key = ?`).get(tenantId, key);
  return { debit: Number(r?.d ?? 0), credit: Number(r?.c ?? 0) };
}
