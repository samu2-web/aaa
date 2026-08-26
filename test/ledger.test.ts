import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { club, balanceOf } from './helpers.ts';
import { withOrg, disconnect, toBig } from '@canchaos/db';
import { buildEntry, chartFor, defaultRules } from '@canchaos/ledger';
import { post, reverse, balanceSheet, trialBalance } from '@canchaos/services';

const RULES = new Map(defaultRules().map((r) => [r.eventType, r]));
after(disconnect);

test('un asiento desbalanceado no llega a la base', () => {
  assert.throws(
    () => buildEntry(RULES.get('booking.consumed')!, { advance: 1000, net: 900, tax: 50 }, chartFor('es')),
    /desbalanceado/,
  );
});

test('el mismo evento nunca escribe dos asientos', async () => {
  const c = await club('ES');
  const args = {
    eventType: 'booking.deposit_paid', eventKey: 'reserva-7:sena',
    payload: { payment_account: 'CASH', amount: 5000 }, occurredAt: Date.now(),
  };
  const r1 = await withOrg(c.orgId, (tx) => post(tx, c.ctx, args));
  const r2 = await withOrg(c.orgId, (tx) => post(tx, c.ctx, args));
  const r3 = await withOrg(c.orgId, (tx) => post(tx, c.ctx, args));
  assert.equal(r1.status, 'posted');
  assert.equal(r2.status, 'duplicate');
  assert.equal(r3.status, 'duplicate');
  const n = await withOrg(c.orgId, (tx) => tx.journalEntry.count());
  assert.equal(n, 1);
});

test('las correcciones son contra-asientos, no ediciones', async () => {
  const c = await club('ES');
  const at = Date.now();
  const { entryId } = await withOrg(c.orgId, (tx) => post(tx, c.ctx, {
    eventType: 'booking.deposit_paid', eventKey: 'x:1',
    payload: { payment_account: 'CASH', amount: 5000 }, occurredAt: at,
  }));
  await withOrg(c.orgId, (tx) => reverse(tx, c.ctx, entryId, { reason: 'cobro mal imputado', occurredAt: at + 1000 }));

  const caja = await balanceOf(c.orgId, 'CASH');
  assert.equal(caja.debit - caja.credit, 0, 'el efecto neto es cero');
  const total = await withOrg(c.orgId, (tx) => tx.journalEntry.count());
  const reversals = await withOrg(c.orgId, (tx) => tx.journalEntry.count({ where: { reversesId: { not: null } } }));
  assert.equal(total, 2, 'quedan los dos asientos');
  assert.equal(reversals, 1);
});

test('la base impide editar o borrar el mayor', async () => {
  const c = await club('ES');
  const { entryId } = await withOrg(c.orgId, (tx) => post(tx, c.ctx, {
    eventType: 'booking.deposit_paid', eventKey: 'y:1',
    payload: { payment_account: 'CASH', amount: 5000 }, occurredAt: Date.now(),
  }));
  await assert.rejects(
    () => withOrg(c.orgId, (tx) => tx.journalLine.updateMany({ where: { entryId }, data: { amountMinor: toBig(1) } })),
    /append-only/,
    'un UPDATE sobre el mayor tiene que fallar, no pasar en silencio',
  );
  await assert.rejects(
    () => withOrg(c.orgId, (tx) => tx.journalLine.deleteMany({ where: { entryId } })),
    /append-only/,
  );
});

test('el mismo concepto escribe el codigo local de cada pais', () => {
  assert.deepEqual(
    ['generic', 'ar', 'es', 'us'].map((p) => chartFor(p).CUSTOMER_ADVANCES.code),
    ['2010', '2.1.2', '438', '2010'],
  );
  assert.equal(chartFor('es').RENTAL_REVENUE.code, '705');
  assert.equal(chartFor('ar').RENTAL_REVENUE.code, '4.1.1');
  assert.equal(new Set(['generic', 'ar', 'es', 'us'].map((p) => chartFor(p).ACCUM_DEPRECIATION.code)).size, 3);
});

test('la misma regla funciona en un pais sin impuesto sobre ventas', () => {
  const chart = chartFor('generic');
  const conIva = buildEntry(RULES.get('booking.consumed')!, { advance: 12100, net: 10000, tax: 2100 }, chart);
  const sinIva = buildEntry(RULES.get('booking.consumed')!, { advance: 10000, net: 10000, tax: 0 }, chart);
  assert.equal(conIva.lines.length, 3);
  assert.equal(sinIva.lines.length, 2, 'la pata de impuesto vale cero y desaparece');
  assert.equal(sinIva.debit, sinIva.credit);
});

test('el balance cuadra en cero tras una operacion completa', async () => {
  const c = await club('AR');
  const at = Date.now();
  await withOrg(c.orgId, async (tx) => {
    const p = (eventType: string, eventKey: string, payload: Record<string, unknown>, off = 0) =>
      post(tx, c.ctx, { eventType, eventKey, payload, occurredAt: at + off });
    await p('owner.contribution', 'k1', { amount: 1000000 });
    await p('loan.drawn', 'k2', { amount: 500000 }, 1);
    await p('asset.acquired', 'k3', { asset_account: 'LIGHTING', payment_account: 'BANK', net: 400000, tax: 84000, gross: 484000 }, 2);
    await p('booking.deposit_paid', 'k4', { payment_account: 'CASH', amount: 12100 }, 3);
    await p('booking.consumed', 'k5', { advance: 12100, net: 10000, tax: 2100 }, 4);
    await p('shop.sale', 'k6', { payment_account: 'CASH', gross: 6050, net: 5000, tax: 1050, cost: 2750 }, 5);
    await p('payroll.accrued', 'k7', { wages: 300000, employer_tax: 69000, net_pay: 249000, tax_payable: 120000 }, 6);
    await p('asset.depreciated', 'k8', { amount: 3333 }, 7);
  });

  const bs = await balanceSheet(c.ctx);
  assert.equal(bs.difference.amount, 0, 'Activo - (Pasivo + Patrimonio) debe ser exactamente cero');
  assert.ok(bs.balanced);

  const tb = await trialBalance(c.ctx);
  assert.equal(
    tb.reduce((a, r) => a + r.debit, 0),
    tb.reduce((a, r) => a + r.credit, 0),
    'el libro diario esta balanceado en conjunto',
  );
});
