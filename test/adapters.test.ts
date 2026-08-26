import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapterFor, adapterIds, listAdapters, method, listMethods } from '@canchaos/adapters';
import { listRegions } from '@canchaos/core';

/**
 * Los bordes del sistema: facturacion y cobros.
 *
 * Lo que se prueba aqui no es que emitan facturas -- eso necesita credenciales
 * reales de cada organismo -- sino que el contrato se respete y que el dominio
 * nunca quede acoplado a una API fiscal concreta.
 */

test('todo pais registrado tiene un adaptador de facturacion resoluble', () => {
  for (const r of listRegions()) {
    const a = adapterFor(r.invoicing);
    assert.ok(a, `${r.code} apunta a un adaptador inexistente`);
    assert.equal(typeof a.issue, 'function');
  }
});

test('sin credenciales se devuelve un borrador, nunca un numero fiscal inventado', () => {
  const doc = { reference: '42', totalMinor: 12100, currency: 'ARS', lines: [], issuedAt: Date.now() };
  for (const a of listAdapters().filter((x) => x.requiresCredentials)) {
    const r = a.issue(doc, {});
    assert.equal(r.status, 'pending', `${a.id} deberia devolver borrador`);
    assert.match(r.number, /^BORRADOR-/);
    assert.ok(r.meta?.requirement, `${a.id} deberia declarar que necesita`);
  }
});

test('el adaptador generico si emite, porque no depende de nadie', () => {
  const r = adapterFor('sequential').issue(
    { reference: '1', totalMinor: 100, currency: 'EUR', lines: [], issuedAt: Date.now() },
    { prefix: 'A', nextNumber: 7 },
  );
  assert.equal(r.status, 'issued');
  assert.equal(r.number, 'A-00000007');
});

test('un pais sin adaptador propio cae al generico en vez de romper', () => {
  assert.equal(adapterFor('pais-inexistente').id, 'sequential');
});

test('cada medio de pago declara a que cuenta contable entra el dinero', () => {
  // Es el dato que de verdad importa: un cobro por pasarela no esta en el banco.
  assert.equal(method('cash').accountKey, 'CASH');
  assert.equal(method('transfer').accountKey, 'BANK');
  assert.equal(method('mercadopago').accountKey, 'PSP_CLEARING');
  assert.ok(method('mercadopago').feePpm > 0, 'la pasarela cobra comision');
  assert.equal(method('mercadopago').settlesImmediately, false, 'y acredita con desfase');
});

test('los medios de pago se ofrecen segun el pais', () => {
  const ar = listMethods('AR').map((m) => m.id);
  const es = listMethods('ES').map((m) => m.id);
  assert.ok(ar.includes('mercadopago'), 'Mercado Pago opera en Argentina');
  assert.ok(!es.includes('mercadopago'), 'y no en España');
  assert.ok(es.includes('stripe') && ar.includes('stripe'), 'Stripe no declara restriccion');
});

test('un metodo desconocido cae a efectivo en vez de romper la caja', () => {
  assert.equal(method('inexistente').id, 'cash');
});
