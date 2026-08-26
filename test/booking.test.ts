import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { club, balanceOf, SAT_20H } from './helpers.ts';
import { withOrg, disconnect } from '@canchaos/db';
import {
  createBooking, takePayment, markPlayed, markNoShow, cancelBooking, SlotTakenError,
} from '@canchaos/services';

after(disconnect);

test('la base impide la doble reserva, no la aplicacion', async () => {
  const c = await club('ES');
  const at = SAT_20H(c.ctx.venue.timezone);
  await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 1 });

  await assert.rejects(
    () => createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 1 }),
    (e: unknown) => e instanceof SlotTakenError && e.code === 'SLOT_TAKEN',
  );
  const n = await withOrg(c.orgId, (tx) => tx.booking.count());
  const s = await withOrg(c.orgId, (tx) => tx.bookingSlot.count());
  assert.equal(n, 1);
  assert.equal(s, 1);
});

test('el solape parcial lo atrapa la restriccion por rango, no la grilla', async () => {
  const c = await club('ES', { slotMinutes: 60 });
  const at = SAT_20H(c.ctx.venue.timezone);
  await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 1 });

  // Media hora corrida: no comparte ningun inicio de turno, asi que la clave
  // primaria de booking_slots la dejaria pasar. La que la rechaza es la
  // restriccion de exclusion por rango de PostgreSQL.
  const err = await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at + 30 * 60_000, slotCount: 1 })
    .then(() => null, (e: unknown) => e);
  assert.ok(err instanceof SlotTakenError, 'tiene que rechazarse');
  assert.equal(err.guard, 'range', 'y tiene que rechazarlo el guardian por rango');
});

test('el rechazo no deja nada a medias', async () => {
  const c = await club('ES', { slotMinutes: 60 });
  const at = SAT_20H(c.ctx.venue.timezone);
  await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at + 3600_000, slotCount: 1 });
  await assert.rejects(
    () => createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 2 }),
    SlotTakenError,
  );
  assert.equal(await withOrg(c.orgId, (tx) => tx.booking.count()), 1, 'no quedo una reserva huerfana');
  assert.equal(await withOrg(c.orgId, (tx) => tx.bookingSlot.count()), 1, 'no quedo un turno tomado de mas');
});

test('otra cancha a la misma hora si se puede', async () => {
  const c = await club('ES');
  const at = SAT_20H(c.ctx.venue.timezone);
  await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 1 });
  const b = await createBooking(c.ctx, { courtId: c.courtIds[1], startUtc: at, slotCount: 1 });
  assert.ok(b.id);
});

test('reservar la cancha de futbol 11 bloquea las dos de futbol 5', async () => {
  const c = await club('ES', { withChildren: true });
  const at = SAT_20H(c.ctx.venue.timezone);
  const big = c.courtIds[2];

  await createBooking(c.ctx, { courtId: big, startUtc: at, slotCount: 1 });
  await assert.rejects(
    () => createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 1 }),
    SlotTakenError,
    'la cancha chica quedo dentro de la grande',
  );
  await assert.rejects(
    () => createBooking(c.ctx, { courtId: c.courtIds[1], startUtc: at, slotCount: 1 }),
    SlotTakenError,
  );
});

test('y reservar una de futbol 5 bloquea la grande y a su hermana', async () => {
  const c = await club('ES', { withChildren: true });
  const at = SAT_20H(c.ctx.venue.timezone);

  await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 1 });
  await assert.rejects(
    () => createBooking(c.ctx, { courtId: c.courtIds[2], startUtc: at, slotCount: 1 }),
    SlotTakenError,
    'la grande contiene a la que ya se alquilo',
  );
  await assert.rejects(
    () => createBooking(c.ctx, { courtId: c.courtIds[1], startUtc: at, slotCount: 1 }),
    SlotTakenError,
    'la hermana comparte la superficie de la grande',
  );
});

test('la seña cobrada es pasivo, no ingreso', async () => {
  const c = await club('ES', { priceMajor: 121 });
  const b = await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: SAT_20H(c.ctx.venue.timezone), slotCount: 1 });
  await takePayment(c.ctx, b.id, { amountMinor: 6050, accountKey: 'CASH' });

  const anticipos = await balanceOf(c.orgId, 'CUSTOMER_ADVANCES');
  const ingresos = await balanceOf(c.orgId, 'RENTAL_REVENUE');
  assert.equal(anticipos.credit - anticipos.debit, 6050, 'la seña esta en el pasivo');
  assert.equal(ingresos.credit, 0, 'todavia no hay ni un centimo de ingreso');
});

test('el turno jugado devenga el ingreso y separa el impuesto', async () => {
  const c = await club('ES', { priceMajor: 121 });
  const b = await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: SAT_20H(c.ctx.venue.timezone), slotCount: 1 });
  assert.equal(b.net.amount, 10000);
  assert.equal(b.tax.amount, 2100);
  await takePayment(c.ctx, b.id, { amountMinor: 12100, accountKey: 'CASH' });
  await markPlayed(c.ctx, b.id);

  const anticipos = await balanceOf(c.orgId, 'CUSTOMER_ADVANCES');
  assert.equal(anticipos.credit - anticipos.debit, 0, 'el anticipo se consumio');
  assert.equal((await balanceOf(c.orgId, 'RENTAL_REVENUE')).credit, 10000);
  assert.equal((await balanceOf(c.orgId, 'TAX_PAYABLE')).credit, 2100);
});

test('lo que no se cobro queda en cuenta corriente del cliente', async () => {
  const c = await club('ES', { priceMajor: 121 });
  const b = await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: SAT_20H(c.ctx.venue.timezone), slotCount: 1 });
  await takePayment(c.ctx, b.id, { amountMinor: 5000, accountKey: 'CASH' });
  await markPlayed(c.ctx, b.id);
  const deudores = await balanceOf(c.orgId, 'ACCOUNTS_RECEIVABLE');
  assert.equal(deudores.debit - deudores.credit, 7100, '12100 menos los 5000 cobrados');
});

test('el no-show convierte la seña en penalidad, no la devuelve', async () => {
  const c = await club('ES', { priceMajor: 121 });
  const b = await createBooking(c.ctx, {
    courtId: c.courtIds[0], customerId: c.customerId, startUtc: SAT_20H(c.ctx.venue.timezone), slotCount: 1,
  });
  await takePayment(c.ctx, b.id, { amountMinor: 6050, accountKey: 'CASH' });
  await markNoShow(c.ctx, b.id);

  assert.equal((await balanceOf(c.orgId, 'NOSHOW_REVENUE')).credit, 5000, 'neto de la penalidad');
  assert.equal((await balanceOf(c.orgId, 'RENTAL_REVENUE')).credit, 0, 'no es alquiler: el turno no se jugo');
  const cust = await withOrg(c.orgId, (tx) => tx.customer.findUnique({ where: { id: c.customerId } }));
  assert.equal(cust?.noShowCount, 1);
});

test('cancelar libera el turno y reintegra', async () => {
  const c = await club('ES', { priceMajor: 121 });
  const at = SAT_20H(c.ctx.venue.timezone);
  const b = await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 1 });
  await takePayment(c.ctx, b.id, { amountMinor: 12100, accountKey: 'CASH' });
  await cancelBooking(c.ctx, b.id, { refund: true });

  const caja = await balanceOf(c.orgId, 'CASH');
  assert.equal(caja.debit - caja.credit, 0, 'la plata salio');
  const again = await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: at, slotCount: 1 });
  assert.ok(again.id, 'el turno volvio a estar disponible');
});

test('el mismo precio de vidriera se descompone distinto en cada pais', async () => {
  const es = await club('ES', { priceMajor: 100 });
  const b1 = await createBooking(es.ctx, { courtId: es.courtIds[0], startUtc: SAT_20H(es.ctx.venue.timezone), slotCount: 1 });
  assert.equal(b1.display.amount, 10000);
  assert.equal(b1.gross.amount, 10000, 'España: el precio publicado ya incluye el IVA');
  assert.equal(b1.net.amount, 8264);

  const us = await club('US', { priceMajor: 100 });
  const b2 = await createBooking(us.ctx, { courtId: us.courtIds[0], startUtc: SAT_20H(us.ctx.venue.timezone), slotCount: 1 });
  assert.equal(b2.net.amount, 10000, 'EEUU: el precio publicado es el neto');
  assert.equal(b2.gross.amount, 10888, 'el impuesto se suma en la caja');

  const jp = await club('JP', { priceMajor: 6000 });
  const b3 = await createBooking(jp.ctx, { courtId: jp.courtIds[0], startUtc: SAT_20H(jp.ctx.venue.timezone), slotCount: 1 });
  assert.equal(b3.gross.amount, 6000, 'yenes enteros, sin centavos');
  assert.equal(b3.net.amount + b3.tax.amount, 6000);
});
