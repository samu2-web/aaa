import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { club, SAT_20H } from './helpers.ts';
import { prisma, withOrg, disconnect, toBig } from '@canchaos/db';
import { createBooking } from '@canchaos/services';

/**
 * Invariante 8: el aislamiento entre organizaciones vive en PostgreSQL, no en un
 * WHERE que alguien puede olvidar.
 *
 * Estas pruebas no existian antes de la migracion. No por falta de ganas: en
 * SQLite no habia Row Level Security, asi que la garantia era un comentario en
 * un archivo .sql que nadie ejecutaba.
 */
after(disconnect);

test('el rol de la aplicacion no es superusuario', async () => {
  // Si lo fuera, se saltearia todas las politicas y el resto de este archivo
  // pasaria sin probar nada.
  const rows = await prisma.$queryRaw<{ rolsuper: boolean; rolname: string }[]>`
    SELECT rolname, rolsuper FROM pg_roles WHERE rolname = current_user`;
  assert.equal(rows[0].rolsuper, false, `${rows[0].rolname} es superusuario: RLS no se aplicaria`);
});

test('sin contexto de organizacion no se ve ni una fila', async () => {
  const c = await club('AR');
  await createBooking(c.ctx, { courtId: c.courtIds[0], startUtc: SAT_20H(c.ctx.venue.timezone), slotCount: 1 });

  // Cliente crudo, sin withOrg: es la consulta que un descuido dejaria pasar.
  assert.equal(await prisma.venue.count(), 0);
  assert.equal(await prisma.booking.count(), 0);
  assert.equal(await prisma.organization.count(), 0);
  assert.equal(await prisma.journalLine.count(), 0);
});

test('una organizacion no ve los datos de otra', async () => {
  const a = await club('AR');
  const b = await club('ES');
  await createBooking(a.ctx, { courtId: a.courtIds[0], startUtc: SAT_20H(a.ctx.venue.timezone), slotCount: 1 });
  await createBooking(b.ctx, { courtId: b.courtIds[0], startUtc: SAT_20H(b.ctx.venue.timezone), slotCount: 1 });

  const desdeA = await withOrg(a.orgId, async (tx) => ({
    venues: await tx.venue.count(),
    bookings: await tx.booking.count(),
    ajena: await tx.venue.findUnique({ where: { id: b.venueId } }),
  }));
  assert.equal(desdeA.venues, 1);
  assert.equal(desdeA.bookings, 1);
  assert.equal(desdeA.ajena, null, 'la sede de la otra organizacion no existe para esta');

  const desdeB = await withOrg(b.orgId, (tx) => tx.booking.count());
  assert.equal(desdeB, 1, 'y cada una ve exactamente la suya');
});

test('tampoco se puede escribir en la organizacion ajena', async () => {
  const a = await club('AR');
  const b = await club('ES');

  await assert.rejects(
    () => withOrg(a.orgId, (tx) => tx.customer.create({
      data: { id: randomUUID(), orgId: b.orgId, name: 'Infiltrado' },
    })),
    /row-level security|violates/i,
    'la clausula WITH CHECK tiene que rechazar la insercion cruzada',
  );

  const enB = await withOrg(b.orgId, (tx) => tx.customer.count({ where: { name: 'Infiltrado' } }));
  assert.equal(enB, 0);
});

test('el aislamiento alcanza tambien al mayor', async () => {
  const a = await club('AR');
  const b = await club('ES');
  await withOrg(a.orgId, (tx) => tx.journalEntry.create({
    data: { id: randomUUID(), orgId: a.orgId, occurredAt: toBig(Date.now()), fiscalYear: '2026',
            currency: 'ARS', eventType: 'test', eventKey: `k-${randomUUID()}` },
  }));
  assert.equal(await withOrg(a.orgId, (tx) => tx.journalEntry.count()), 1);
  assert.equal(await withOrg(b.orgId, (tx) => tx.journalEntry.count()), 0);
});

test('el contexto no se filtra entre operaciones', async () => {
  // set_config(..., true) es SET LOCAL: muere con la transaccion. Si no lo
  // fuera, la organizacion de una consulta se arrastraria a la siguiente por
  // la misma conexion del pool.
  const a = await club('AR');
  await withOrg(a.orgId, (tx) => tx.venue.count());
  assert.equal(await prisma.venue.count(), 0, 'la consulta siguiente no hereda el contexto');
});
