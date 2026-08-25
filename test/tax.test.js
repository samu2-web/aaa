import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLine, taxTotal } from '../src/core/tax.js';
import { money } from '../src/core/money.js';
import { listRegions, region } from '../src/regions/index.js';

test('precio con impuesto incluido: se extrae, no se suma', () => {
  const r = computeLine({ amount: money(12100, 'EUR') }, region('ES').tax);
  assert.equal(r.net.amount, 10000);
  assert.equal(taxTotal(r).amount, 2100);
  assert.equal(r.gross.amount, 12100, 'el precio de vidriera no cambia');
});

test('precio sin impuesto incluido: se suma en la caja', () => {
  const r = computeLine({ amount: money(10000, 'USD') }, region('US').tax);
  assert.equal(r.net.amount, 10000);
  assert.equal(taxTotal(r).amount, 888);
  assert.equal(r.gross.amount, 10888);
});

test('varias tasas sobre la misma base reparten sin perder centavos', () => {
  const r = computeLine({ amount: money(11800, 'INR') }, region('IN').tax);
  assert.equal(r.taxes.length, 2, 'CGST y SGST');
  assert.equal(r.net.amount + taxTotal(r).amount, r.gross.amount);
  assert.equal(r.net.amount, 10000);
});

test('pais sin impuesto sobre ventas', () => {
  const r = computeLine({ amount: money(10000, 'USD') }, { mode: 'none', rates: [] });
  assert.equal(taxTotal(r).amount, 0);
  assert.equal(r.net.amount, r.gross.amount);
});

test('neto + impuesto = bruto en todos los paises registrados', () => {
  for (const reg of listRegions()) {
    for (const amount of [1, 7, 99, 100, 12345, 999999]) {
      const r = computeLine({ amount: money(amount, reg.currency) }, reg.tax);
      assert.equal(r.net.amount + taxTotal(r).amount, r.gross.amount,
        `${reg.code} con ${amount}: ${r.net.amount} + ${taxTotal(r).amount} != ${r.gross.amount}`);
    }
  }
});
