import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open } from '../src/db/db.js';
import { seed } from '../src/seed.js';
import { balanceSheet, trialBalance, invalidateCache } from '../src/ledger/reports.js';
import { capacity } from '../src/domain/capacity.js';
import { exponentOf } from '../src/core/money.js';
import { wallToUtc } from '../src/core/time.js';

/**
 * La prueba de fuego: cuatro paises operando a la vez sobre el mismo codigo.
 * Si algo de la adaptabilidad fuera decorativo, aqui se rompe.
 */
invalidateCache();
const db = open();
const countries = seed(db, { days: 28, endDate: { y: 2026, m: 8, d: 25 } });

test('operan cuatro paises con cuatro monedas y cuatro planes de cuentas', () => {
  assert.equal(countries.length, 4);
  assert.deepEqual(countries.map((c) => c.country).sort(), ['AR', 'ES', 'JP', 'US']);
  assert.equal(new Set(countries.map((c) => c.currency)).size, 4);
  for (const c of countries) assert.ok(c.booked > 50, `${c.country} genero pocas reservas`);
});

test('el balance de cada pais cuadra exactamente en cero', () => {
  for (const c of countries) {
    const bs = balanceSheet(db, c.tenantId, { currency: c.currency });
    assert.equal(bs.difference.amount, 0,
      `${c.country}: activo ${bs.assets.total.amount} != pasivo ${bs.liabilities.total.amount} + patrimonio ${bs.equity.total.amount}`);
  }
});

test('cuadra tambien en cada cierre mensual, no solo al final', () => {
  for (const c of countries) {
    for (const [y, m] of [[2026, 7], [2026, 8]]) {
      const asOf = wallToUtc({ y, m, d: 28, h: 23, mi: 59 }, c.region.timezone);
      const bs = balanceSheet(db, c.tenantId, { asOf, currency: c.currency });
      assert.equal(bs.difference.amount, 0, `${c.country} al cierre de ${y}-${m}`);
    }
  }
});

test('el libro diario esta balanceado pata por pata', () => {
  for (const c of countries) {
    const tb = trialBalance(db, c.tenantId);
    const debe = tb.reduce((a, r) => a + r.debit, 0);
    const haber = tb.reduce((a, r) => a + r.credit, 0);
    assert.equal(debe, haber, `${c.country}`);
  }
});

test('ninguna sena de un turno no jugado esta contada como ingreso', () => {
  for (const c of countries) {
    const pendiente = db.prepare(`
      SELECT COALESCE(SUM(paid_minor), 0) AS s FROM bookings
       WHERE tenant_id = ? AND status IN ('pending','deposit','paid')`).get(c.tenantId).s;
    const anticipos = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN side='credit' THEN amount_minor ELSE -amount_minor END), 0) AS s
        FROM journal_lines WHERE tenant_id = ? AND account_key = 'CUSTOMER_ADVANCES'`).get(c.tenantId).s;
    assert.equal(Number(anticipos), Number(pendiente),
      `${c.country}: el pasivo por anticipos debe ser exactamente lo cobrado y no devengado`);
  }
});

test('el ingreso por alquiler es exactamente el de los turnos jugados', () => {
  for (const c of countries) {
    const jugados = db.prepare(`
      SELECT COALESCE(SUM(net_minor), 0) AS s FROM bookings
       WHERE tenant_id = ? AND status = 'played'`).get(c.tenantId).s;
    const ingreso = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN side='credit' THEN amount_minor ELSE -amount_minor END), 0) AS s
        FROM journal_lines WHERE tenant_id = ? AND account_key = 'RENTAL_REVENUE'`).get(c.tenantId).s;
    assert.equal(Number(ingreso), Number(jugados), `${c.country}`);
  }
});

test('cada pais escribe en su propio plan de cuentas', () => {
  const codigos = {};
  for (const c of countries) {
    const r = db.prepare(`
      SELECT account_code FROM journal_lines
       WHERE tenant_id = ? AND account_key = 'RENTAL_REVENUE' LIMIT 1`).get(c.tenantId);
    codigos[c.country] = r?.account_code;
  }
  assert.equal(codigos.AR, '4.1.1');
  assert.equal(codigos.ES, '705');
  assert.equal(codigos.US, '4000');
  assert.equal(codigos.JP, '4000');
  assert.notEqual(codigos.AR, codigos.ES);
});

test('los importes respetan las unidades minimas de cada moneda', () => {
  for (const c of countries) {
    const rows = db.prepare('SELECT amount_minor FROM journal_lines WHERE tenant_id = ? LIMIT 500').all(c.tenantId);
    for (const r of rows) {
      assert.ok(Number.isInteger(Number(r.amount_minor)), `${c.country}: importe no entero`);
    }
    assert.equal(exponentOf(c.currency), c.currency === 'JPY' ? 0 : 2);
  }
});

test('la depreciacion carga contra el centro de costo de la cancha', () => {
  for (const c of countries) {
    const dep = db.prepare(`
      SELECT COUNT(*) n, COUNT(cost_center) conCentro FROM journal_lines
       WHERE tenant_id = ? AND account_key = 'DEPRECIATION_EXPENSE'`).get(c.tenantId);
    assert.ok(Number(dep.n) > 0, `${c.country} no deprecio nada`);
    assert.equal(Number(dep.conCentro), Number(dep.n), `${c.country}: hay depreciacion sin centro de costo`);
  }
});

test('no se vende mercaderia que nunca se compro', () => {
  for (const c of countries) {
    const stock = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN side='debit' THEN amount_minor ELSE -amount_minor END), 0) AS s
        FROM journal_lines WHERE tenant_id = ? AND account_key = 'INVENTORY'`).get(c.tenantId).s;
    assert.ok(Number(stock) >= 0, `${c.country}: inventario negativo (${stock})`);
  }
});

test('ninguna cuenta de activo o pasivo queda con saldo invertido', () => {
  for (const c of countries) {
    for (const key of ['CASH', 'BANK', 'CUSTOMER_ADVANCES', 'ACCOUNTS_RECEIVABLE', 'ACCUM_DEPRECIATION']) {
      const r = db.prepare(`
        SELECT COALESCE(SUM(CASE WHEN side='debit' THEN amount_minor ELSE -amount_minor END), 0) AS s
          FROM journal_lines WHERE tenant_id = ? AND account_key = ?`).get(c.tenantId, key).s;
      const natural = key === 'CUSTOMER_ADVANCES' || key === 'ACCUM_DEPRECIATION' ? -1 : 1;
      assert.ok(Number(r) * natural >= 0, `${c.country}: ${key} con saldo del lado contrario (${r})`);
    }
  }
});

test('la ocupacion se mide contra la capacidad instalada, no contra lo vendido', () => {
  for (const c of countries) {
    const cap = capacity(db, c.venueId, { fromDate: '2026-08-01', toDate: '2026-08-25' });
    assert.ok(cap.availableHours > 0);
    assert.ok(cap.soldHours <= cap.availableHours, `${c.country}: vendio mas horas de las que tenia`);
    assert.ok(cap.occupancy > 0 && cap.occupancy < 1);
    assert.equal(Math.round(cap.idleHours), Math.round(cap.availableHours - cap.soldHours));
  }
});
