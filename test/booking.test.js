import { test } from 'node:test';
import assert from 'node:assert/strict';
import { club, balanceOf } from './helpers.js';
import { createBooking, takePayment, markPlayed, markNoShow, cancelBooking, SlotTakenError } from '../src/domain/booking.js';
import { wallToUtc } from '../src/core/time.js';

const SAT_20H = (reg) => wallToUtc({ y: 2026, m: 5, d: 16, h: 20, mi: 0 }, reg.timezone);

test('la base impide la doble reserva, no la aplicacion', () => {
  const { db, ctx, reg, courtIds } = club('ES');
  const at = SAT_20H(reg);
  createBooking(db, ctx, { courtId: courtIds[0], startUtc: at, slotCount: 1 });
  assert.throws(
    () => createBooking(db, ctx, { courtId: courtIds[0], startUtc: at, slotCount: 1 }),
    (e) => e instanceof SlotTakenError && e.code === 'SLOT_TAKEN',
  );
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bookings').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM booking_slots').get().n, 1);
});

test('el rechazo no deja nada a medias', () => {
  const { db, ctx, reg, courtIds } = club('ES', { slotMinutes: 60 });
  const at = SAT_20H(reg);
  createBooking(db, ctx, { courtId: courtIds[0], startUtc: at + 3600000, slotCount: 1 });
  // una reserva de dos horas que pisa la segunda hora debe fallar entera
  assert.throws(() => createBooking(db, ctx, { courtId: courtIds[0], startUtc: at, slotCount: 2 }), SlotTakenError);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bookings').get().n, 1, 'no quedo una reserva huerfana');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM booking_slots').get().n, 1, 'no quedo un turno tomado de mas');
});

test('otra cancha a la misma hora si se puede', () => {
  const { db, ctx, reg, courtIds } = club('ES');
  const at = SAT_20H(reg);
  createBooking(db, ctx, { courtId: courtIds[0], startUtc: at, slotCount: 1 });
  const b = createBooking(db, ctx, { courtId: courtIds[1], startUtc: at, slotCount: 1 });
  assert.ok(b.id);
});

test('la sena cobrada es pasivo, no ingreso', () => {
  const { db, ctx, reg, courtIds, tenantId } = club('ES', { priceMajor: 121 });
  const b = createBooking(db, ctx, { courtId: courtIds[0], startUtc: SAT_20H(reg), slotCount: 1 });
  takePayment(db, ctx, b.id, { amountMinor: 6050, account: 'CASH' });

  const anticipos = balanceOf(db, tenantId, 'CUSTOMER_ADVANCES');
  const ingresos = balanceOf(db, tenantId, 'RENTAL_REVENUE');
  assert.equal(anticipos.credit - anticipos.debit, 6050, 'la sena esta en el pasivo');
  assert.equal(ingresos.credit, 0, 'todavia no hay ni un centimo de ingreso');
});

test('el turno jugado devenga el ingreso y separa el impuesto', () => {
  const { db, ctx, reg, courtIds, tenantId } = club('ES', { priceMajor: 121 });
  const b = createBooking(db, ctx, { courtId: courtIds[0], startUtc: SAT_20H(reg), slotCount: 1 });
  assert.equal(b.net.amount, 10000);
  assert.equal(b.tax.amount, 2100);
  takePayment(db, ctx, b.id, { amountMinor: 12100, account: 'CASH' });
  markPlayed(db, ctx, b.id);

  const anticipos = balanceOf(db, tenantId, 'CUSTOMER_ADVANCES');
  assert.equal(anticipos.credit - anticipos.debit, 0, 'el anticipo se consumio');
  assert.equal(balanceOf(db, tenantId, 'RENTAL_REVENUE').credit, 10000);
  assert.equal(balanceOf(db, tenantId, 'TAX_PAYABLE').credit, 2100);
});

test('lo que no se cobro queda en cuenta corriente del cliente', () => {
  const { db, ctx, reg, courtIds, tenantId } = club('ES', { priceMajor: 121 });
  const b = createBooking(db, ctx, { courtId: courtIds[0], startUtc: SAT_20H(reg), slotCount: 1 });
  takePayment(db, ctx, b.id, { amountMinor: 5000, account: 'CASH' });
  markPlayed(db, ctx, b.id);
  const deudores = balanceOf(db, tenantId, 'ACCOUNTS_RECEIVABLE');
  assert.equal(deudores.debit - deudores.credit, 7100, '12100 menos los 5000 cobrados');
});

test('el no-show convierte la sena en penalidad, no la devuelve', () => {
  const { db, ctx, reg, courtIds, tenantId, customerId } = club('ES', { priceMajor: 121 });
  const b = createBooking(db, ctx, { courtId: courtIds[0], customerId, startUtc: SAT_20H(reg), slotCount: 1 });
  takePayment(db, ctx, b.id, { amountMinor: 6050, account: 'CASH' });
  markNoShow(db, ctx, b.id);
  assert.equal(balanceOf(db, tenantId, 'NOSHOW_REVENUE').credit, 5000, 'neto de la penalidad');
  assert.equal(balanceOf(db, tenantId, 'RENTAL_REVENUE').credit, 0, 'no es alquiler: el turno no se jugo');
  assert.equal(db.prepare('SELECT no_shows FROM customers WHERE id = ?').get(customerId).no_shows, 1);
});

test('cancelar libera el turno y reintegra', () => {
  const { db, ctx, reg, courtIds, tenantId } = club('ES', { priceMajor: 121 });
  const at = SAT_20H(reg);
  const b = createBooking(db, ctx, { courtId: courtIds[0], startUtc: at, slotCount: 1 });
  takePayment(db, ctx, b.id, { amountMinor: 12100, account: 'CASH' });
  cancelBooking(db, ctx, b.id, { refund: true });
  const caja = balanceOf(db, tenantId, 'CASH');
  assert.equal(caja.debit - caja.credit, 0, 'la plata salio');
  const b2 = createBooking(db, ctx, { courtId: courtIds[0], startUtc: at, slotCount: 1 });
  assert.ok(b2.id, 'el turno volvio a estar disponible');
});

test('el mismo precio de vidriera se descompone distinto en cada pais', () => {
  const es = club('ES', { priceMajor: 100 });
  const b1 = createBooking(es.db, es.ctx, { courtId: es.courtIds[0], startUtc: SAT_20H(es.reg), slotCount: 1 });
  assert.equal(b1.display.amount, 10000);
  assert.equal(b1.gross.amount, 10000, 'Espana: el precio publicado ya incluye el IVA');
  assert.equal(b1.net.amount, 8264);

  const us = club('US', { priceMajor: 100 });
  const b2 = createBooking(us.db, us.ctx, { courtId: us.courtIds[0], startUtc: SAT_20H(us.reg), slotCount: 1 });
  assert.equal(b2.display.amount, 10000);
  assert.equal(b2.net.amount, 10000, 'EEUU: el precio publicado es el neto');
  assert.equal(b2.gross.amount, 10888, 'el impuesto se suma en la caja');

  const jp = club('JP', { priceMajor: 6000 });
  const b3 = createBooking(jp.db, jp.ctx, { courtId: jp.courtIds[0], startUtc: SAT_20H(jp.reg), slotCount: 1 });
  assert.equal(b3.gross.amount, 6000, 'yenes enteros, sin centavos');
  assert.equal(b3.net.amount + b3.tax.amount, 6000);
});
