import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { withOrg, disconnect } from '@canchaos/db';
import { wallToUtc, exponentOf } from '@canchaos/core';
import { balanceSheet, trialBalance, capacity } from '@canchaos/services';
import { seed, type SeedResult } from '../scripts/seed.ts';

/**
 * La prueba de fuego: cuatro paises operando a la vez sobre el mismo codigo.
 * Si algo de la adaptabilidad fuera decorativo, aqui se rompe.
 */
let countries: SeedResult[];

// 30 dias, no 14: la ventana tiene que contener un cierre mensual completo.
// El seed no devenga sueldos ni depreciacion de un mes a medio andar -- y hace
// bien -- asi que una ventana mas corta no tendria nada que verificar.
before(async () => { countries = await seed({ days: 30, endDate: { y: 2026, m: 8, d: 25 }, quiet: true }); });
after(disconnect);

test('operan cuatro paises con cuatro monedas y cuatro planes de cuentas', () => {
  assert.equal(countries.length, 4);
  assert.deepEqual(countries.map((c) => c.country).sort(), ['AR', 'ES', 'JP', 'US']);
  assert.equal(new Set(countries.map((c) => c.currency)).size, 4);
  for (const c of countries) assert.ok(c.booked > 50, `${c.country} genero pocas reservas`);
});

test('el balance de cada pais cuadra exactamente en cero', async () => {
  for (const c of countries) {
    const bs = await balanceSheet(c.ctx);
    assert.equal(bs.difference.amount, 0,
      `${c.country}: activo ${bs.assets.total.amount} != pasivo ${bs.liabilities.total.amount} + patrimonio ${bs.equity.total.amount}`);
  }
});

test('cuadra tambien en cada cierre mensual, no solo al final', async () => {
  for (const c of countries) {
    for (const [y, m] of [[2026, 7], [2026, 8]] as const) {
      const asOf = wallToUtc({ y, m, d: 28, h: 23, mi: 59 }, c.ctx.venue.timezone);
      const bs = await balanceSheet(c.ctx, { asOf });
      assert.equal(bs.difference.amount, 0, `${c.country} al cierre de ${y}-${m}`);
    }
  }
});

test('el libro diario esta balanceado pata por pata', async () => {
  for (const c of countries) {
    const tb = await trialBalance(c.ctx);
    assert.equal(
      tb.reduce((a, r) => a + r.debit, 0),
      tb.reduce((a, r) => a + r.credit, 0),
      c.country,
    );
  }
});

test('ninguna seña de un turno no jugado esta contada como ingreso', async () => {
  for (const c of countries) {
    const { pendiente, anticipos } = await withOrg(c.orgId, async (tx) => {
      const p = await tx.$queryRaw<{ s: bigint | null }[]>`
        SELECT COALESCE(SUM(paid_minor), 0) AS s FROM bookings
         WHERE status IN ('PENDING','DEPOSIT','PAID')`;
      const a = await tx.$queryRaw<{ s: bigint | null }[]>`
        SELECT COALESCE(SUM(CASE WHEN side='credit' THEN amount_minor ELSE -amount_minor END), 0) AS s
          FROM journal_lines WHERE account_key = 'CUSTOMER_ADVANCES'`;
      return { pendiente: Number(p[0]?.s ?? 0), anticipos: Number(a[0]?.s ?? 0) };
    });
    assert.equal(anticipos, pendiente,
      `${c.country}: el pasivo por anticipos debe ser exactamente lo cobrado y no devengado`);
  }
});

test('el ingreso por alquiler es exactamente el de los turnos jugados', async () => {
  for (const c of countries) {
    const { jugados, ingreso } = await withOrg(c.orgId, async (tx) => {
      const j = await tx.$queryRaw<{ s: bigint | null }[]>`
        SELECT COALESCE(SUM(net_minor), 0) AS s FROM bookings WHERE status = 'PLAYED'`;
      const i = await tx.$queryRaw<{ s: bigint | null }[]>`
        SELECT COALESCE(SUM(CASE WHEN side='credit' THEN amount_minor ELSE -amount_minor END), 0) AS s
          FROM journal_lines WHERE account_key = 'RENTAL_REVENUE'`;
      return { jugados: Number(j[0]?.s ?? 0), ingreso: Number(i[0]?.s ?? 0) };
    });
    assert.equal(ingreso, jugados, c.country);
  }
});

test('cada pais escribe en su propio plan de cuentas', async () => {
  const codigos: Record<string, string | undefined> = {};
  for (const c of countries) {
    const r = await withOrg(c.orgId, (tx) => tx.$queryRaw<{ account_code: string }[]>`
      SELECT account_code FROM journal_lines WHERE account_key = 'RENTAL_REVENUE' LIMIT 1`);
    codigos[c.country] = r[0]?.account_code;
  }
  assert.equal(codigos.AR, '4.1.1');
  assert.equal(codigos.ES, '705');
  assert.equal(codigos.US, '4000');
  assert.equal(codigos.JP, '4000');
  assert.notEqual(codigos.AR, codigos.ES);
});

test('los importes respetan las unidades minimas de cada moneda', async () => {
  for (const c of countries) {
    assert.equal(exponentOf(c.currency), c.currency === 'JPY' ? 0 : 2);
    const rows = await withOrg(c.orgId, (tx) => tx.journalLine.findMany({ take: 500, select: { amountMinor: true } }));
    for (const r of rows) assert.equal(typeof r.amountMinor, 'bigint', `${c.country}: importe no entero`);
  }
});

test('no se vende mercaderia que nunca se compro', async () => {
  for (const c of countries) {
    const stock = await withOrg(c.orgId, (tx) => tx.$queryRaw<{ s: bigint | null }[]>`
      SELECT COALESCE(SUM(CASE WHEN side='debit' THEN amount_minor ELSE -amount_minor END), 0) AS s
        FROM journal_lines WHERE account_key = 'INVENTORY'`);
    assert.ok(Number(stock[0]?.s ?? 0) >= 0, `${c.country}: inventario negativo`);
  }
});

test('la depreciacion carga contra el centro de costo de la cancha', async () => {
  for (const c of countries) {
    const rows = await withOrg(c.orgId, (tx) => tx.$queryRaw<{ n: bigint; con: bigint }[]>`
      SELECT COUNT(*) AS n, COUNT(cost_center_id) AS con
        FROM journal_lines WHERE account_key = 'DEPRECIATION_EXPENSE'`);
    assert.ok(Number(rows[0].n) > 0, `${c.country} no deprecio nada`);
    assert.equal(Number(rows[0].con), Number(rows[0].n), `${c.country}: hay depreciacion sin centro de costo`);
  }
});

test('la ocupacion se mide contra la capacidad instalada, no contra lo vendido', async () => {
  for (const c of countries) {
    const cap = await capacity(c.ctx, { fromDate: '2026-08-12', toDate: '2026-08-25' });
    assert.ok(cap.availableHours > 0);
    assert.ok(cap.soldHours <= cap.availableHours, `${c.country}: vendio mas horas de las que tenia`);
    assert.ok(cap.occupancy > 0 && cap.occupancy < 1);
    assert.equal(Math.round(cap.idleHours), Math.round(cap.availableHours - cap.soldHours));
  }
});
