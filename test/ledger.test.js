import { test } from 'node:test';
import assert from 'node:assert/strict';
import { club, balanceOf } from './helpers.js';
import { buildEntry, post, reverse } from '../src/ledger/posting.js';
import { balanceSheet, trialBalance } from '../src/ledger/reports.js';
import { chartFor } from '../src/ledger/accounts.js';

test('un asiento desbalanceado no llega a la base', () => {
  const { chart } = club('ES');
  assert.throws(
    () => buildEntry('booking.consumed', { advance: 1000, net: 900, tax: 50 }, chart),
    /desbalanceado/,
  );
});

test('el mismo evento nunca escribe dos asientos', () => {
  const { db, chart, tenantId, venueId } = club('ES');
  const args = {
    tenantId, venueId, chart, currency: 'EUR', occurredAt: Date.now(), timezone: 'Europe/Madrid',
    eventType: 'booking.deposit_paid', eventKey: 'reserva-7:sena',
    payload: { payment_account: 'CASH', amount: 5000 },
  };
  assert.equal(post(db, args).status, 'posted');
  assert.equal(post(db, args).status, 'duplicate');
  assert.equal(post(db, args).status, 'duplicate');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM journal_entries').get().n, 1);
});

test('las correcciones son contra-asientos, no ediciones', () => {
  const { db, chart, tenantId, venueId } = club('ES');
  const at = Date.now();
  const { entryId } = post(db, {
    tenantId, venueId, chart, currency: 'EUR', occurredAt: at, timezone: 'Europe/Madrid',
    eventType: 'booking.deposit_paid', eventKey: 'x:1', payload: { payment_account: 'CASH', amount: 5000 },
  });
  reverse(db, entryId, { reason: 'cobro mal imputado', occurredAt: at + 1000 });
  const caja = balanceOf(db, tenantId, 'CASH');
  assert.equal(caja.debit - caja.credit, 0, 'el efecto neto es cero');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM journal_entries').get().n, 2, 'quedan los dos asientos');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM journal_entries WHERE reverses IS NOT NULL').get().n, 1);
});

test('el mismo concepto escribe el codigo local de cada pais', () => {
  const codigos = ['generic', 'ar', 'es', 'us'].map((p) => chartFor(p).CUSTOMER_ADVANCES.code);
  assert.deepEqual(codigos, ['2010', '2.1.2', '438', '2010']);
  assert.equal(chartFor('es').RENTAL_REVENUE.code, '705');
  assert.equal(chartFor('ar').RENTAL_REVENUE.code, '4.1.1');
  assert.equal(new Set(['generic', 'ar', 'es', 'us'].map((p) => chartFor(p).ACCUM_DEPRECIATION.code)).size, 3);
});

test('la misma regla funciona en un pais sin impuesto sobre ventas', () => {
  const chart = chartFor('generic');
  const conIva = buildEntry('booking.consumed', { advance: 12100, net: 10000, tax: 2100 }, chart);
  const sinIva = buildEntry('booking.consumed', { advance: 10000, net: 10000, tax: 0 }, chart);
  assert.equal(conIva.lines.length, 3);
  assert.equal(sinIva.lines.length, 2, 'la pata de impuesto vale cero y desaparece');
  assert.equal(sinIva.debit, sinIva.credit);
});

test('el balance cuadra en cero tras una operacion completa', () => {
  const { db, chart, tenantId, venueId } = club('AR');
  const at = Date.now();
  const p = (type, key, payload, offset = 0) => post(db, {
    tenantId, venueId, chart, currency: 'ARS', occurredAt: at + offset,
    timezone: 'America/Argentina/Buenos_Aires', eventType: type, eventKey: key, payload,
  });
  p('owner.contribution', 'k1', { amount: 1000000 });
  p('loan.drawn', 'k2', { amount: 500000 }, 1);
  p('asset.acquired', 'k3', { asset_account: 'LIGHTING', payment_account: 'BANK', net: 400000, tax: 84000, gross: 484000 }, 2);
  p('booking.deposit_paid', 'k4', { payment_account: 'CASH', amount: 12100 }, 3);
  p('booking.consumed', 'k5', { advance: 12100, net: 10000, tax: 2100 }, 4);
  p('shop.sale', 'k6', { payment_account: 'CASH', gross: 6050, net: 5000, tax: 1050, cost: 2750 }, 5);
  p('payroll.accrued', 'k7', { wages: 300000, employer_tax: 69000, net_pay: 249000, tax_payable: 120000 }, 6);
  p('asset.depreciated', 'k8', { amount: 3333 }, 7);

  const bs = balanceSheet(db, tenantId, { currency: 'ARS' });
  assert.equal(bs.difference.amount, 0, 'Activo - (Pasivo + Patrimonio) debe ser exactamente cero');
  assert.ok(bs.balanced);

  const tb = trialBalance(db, tenantId);
  const debe = tb.reduce((a, r) => a + r.debit, 0);
  const haber = tb.reduce((a, r) => a + r.credit, 0);
  assert.equal(debe, haber, 'el libro diario esta balanceado en conjunto');
});
