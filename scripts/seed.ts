/**
 * Demo de cuatro paises operando a la vez.
 *
 * Es la prueba de que la adaptabilidad no es una promesa del README: el mismo
 * codigo opera un futbol 5 en Buenos Aires, un padel en Madrid, un tenis en
 * Nueva York y un futsal en Tokio, cada uno con su moneda, su regimen fiscal,
 * su plan de cuentas, su ejercicio y su primer dia de semana. Al final, los
 * cuatro balances tienen que cuadrar en cero.
 */
import { randomUUID } from 'node:crypto';
import { prisma, withOrg, toBig, toMinor, disconnect, type Tx } from '@canchaos/db';
import {
  region, fromMajor, money, mulRate, divRound, computeLine, taxTotal, format,
  wallToUtc, wallOf, addDays, ISO_DATE, slotsOfDay,
} from '@canchaos/core';
import { chartFor, defaultRules } from '@canchaos/ledger';
import {
  venueContext, clearContextCache, post, createBooking, takePayment,
  markPlayed, markNoShow, SlotTakenError, balanceSheet, incomeStatement, capacity,
  runMonth, type VenueContext,
} from '@canchaos/services';

const id = () => randomUUID();

/** Aleatorio reproducible: el mismo seed da siempre la misma demo. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Country = {
  code: string; tenant: string; venue: string; sport: string; slot: number;
  courts: string[]; peak: number; off: number;
  assets: [string, string, number, number][];
  loan: number; wages: number; utilities: number; maintenance: number; shopDay: number;
};

const COUNTRIES: Country[] = [
  { code: 'AR', tenant: 'Distrito Sur', venue: 'Sede Palermo', sport: 'futbol5', slot: 90,
    courts: ['Cancha 1', 'Cancha 2', 'Cancha 3'], peak: 25000, off: 15000,
    assets: [['COURT_SURFACE', 'Cesped sintetico', 30000000, 96], ['LIGHTING', 'Iluminacion LED', 8000000, 120]],
    loan: 20000000, wages: 1800000, utilities: 900000, maintenance: 250000, shopDay: 45000 },
  { code: 'ES', tenant: 'Club Padel Madrid', venue: 'Sede Chamartin', sport: 'padel', slot: 90,
    courts: ['Pista 1', 'Pista 2', 'Pista 3'], peak: 32, off: 20,
    assets: [['COURT_SURFACE', 'Superficie de padel', 24000, 120], ['LIGHTING', 'Iluminacion LED', 9000, 120]],
    loan: 40000, wages: 3200, utilities: 1100, maintenance: 400, shopDay: 60 },
  { code: 'US', tenant: 'Riverside Courts', venue: 'Brooklyn Club', sport: 'tennis', slot: 60,
    courts: ['Court 1', 'Court 2', 'Court 3'], peak: 45, off: 28,
    assets: [['COURT_SURFACE', 'Hard court surface', 60000, 120], ['LIGHTING', 'Court lighting', 20000, 120]],
    loan: 80000, wages: 9000, utilities: 2200, maintenance: 800, shopDay: 140 },
  { code: 'JP', tenant: 'Tokyo Futsal Park', venue: 'Shibuya Arena', sport: 'futsal', slot: 60,
    courts: ['コート1', 'コート2'], peak: 6000, off: 3500,
    assets: [['COURT_SURFACE', 'Artificial turf', 4500000, 96], ['LIGHTING', 'LED lighting', 1800000, 120]],
    loan: 6000000, wages: 850000, utilities: 260000, maintenance: 90000, shopDay: 14000 },
];

const NAMES = ['Ana', 'Luis', 'Marta', 'Diego', 'Sofia', 'Kenji', 'Yuki', 'Omar', 'Sara', 'Tom',
  'Julia', 'Pablo', 'Nadia', 'Hiro', 'Lucia', 'Marco', 'Elena', 'Ivan', 'Rosa', 'Karim'];

/** Probabilidad de que un turno se venda: tarde-noche y fin de semana llenan. */
function demand(hour: number, weekday: number, r: () => number): boolean {
  let p = 0.12;
  if (hour >= 18 && hour <= 22) p = 0.82;
  else if (hour >= 15 && hour < 18) p = 0.42;
  else if (hour >= 10 && hour < 15) p = 0.20;
  if (weekday >= 6) p = Math.min(0.95, p + 0.18);
  return r() < p;
}

export type SeedResult = {
  country: string; orgId: string; venueId: string; currency: string; coa: string;
  booked: number; played: number; noShows: number; conflicts: number; ctx: VenueContext;
};

export async function seed({ days = 84, endDate = { y: 2026, m: 8, d: 25 }, seedNumber = 7, quiet = false } = {}): Promise<SeedResult[]> {
  const out: SeedResult[] = [];
  clearContextCache();

  for (const c of COUNTRIES) {
    const r = rng(seedNumber);
    const reg = region(c.code);
    const chart = chartFor(reg.coa);
    const cur = reg.currency;
    const orgId = id(), venueId = id();
    const M = (major: number) => fromMajor(major, cur);
    const courtIds: string[] = [];
    const customerIds: string[] = [];

    // ── alta de la organizacion ──────────────────────────────────────────
    // Todo dentro de withOrg: si RLS estuviera mal configurado, esto fallaria
    // aqui mismo en vez de en produccion.
    await withOrg(orgId, async (tx) => {
      await tx.organization.create({
        data: { id: orgId, name: c.tenant, regionCode: c.code, coaPack: reg.coa,
                baseCurrency: cur, fiscalStartMonth: reg.fiscalYearStartMonth },
      });
      await tx.venue.create({
        data: { id: venueId, orgId, name: c.venue, regionCode: c.code, timezone: reg.timezone,
                locale: reg.locales[0], currency: cur, openTime: '08:00', closeTime: '23:00' },
      });
      await tx.account.createMany({
        data: Object.values(chart).map((a) => ({ orgId, key: a.key, code: a.code, name: a.name, type: a.type })),
      });
      await tx.postingRule.createMany({
        data: defaultRules().map((rule) => ({
          id: id(), orgId, eventType: rule.eventType, memo: rule.memo, legs: rule.legs as object,
        })),
      });

      const cc = id();
      await tx.costCenter.create({ data: { id: cc, orgId, venueId, name: c.venue } });

      for (const name of c.courts) {
        const cid = id();
        courtIds.push(cid);
        await tx.court.create({
          data: { id: cid, orgId, venueId, name, sport: c.sport, slotMinutes: c.slot, costCenterId: cc },
        });
        await tx.priceRule.createMany({
          data: [
            { id: id(), orgId, courtId: cid, weekday: 0, startMin: 0, endMin: 18 * 60, priceMinor: toBig(M(c.off).amount), label: 'valle' },
            { id: id(), orgId, courtId: cid, weekday: 0, startMin: 18 * 60, endMin: 24 * 60, priceMinor: toBig(M(c.peak).amount), label: 'pico' },
          ],
        });
      }

      for (let i = 0; i < 24; i++) {
        const cuid = id();
        customerIds.push(cuid);
        await tx.customer.create({
          data: { id: cuid, orgId, name: `${NAMES[i % NAMES.length]} ${String.fromCharCode(65 + (i % 26))}.`,
                  phoneE164: `${reg.phoneCode}9${100000 + i}`, locale: reg.locales[0] },
        });
      }
    });

    const ctx = await venueContext(orgId, venueId, { refresh: true });
    const start = addDays(endDate, -days + 1);
    const startUtc = wallToUtc({ ...start, h: 0 }, reg.timezone);
    const endUtc = wallToUtc({ ...endDate, h: 23 }, reg.timezone);

    const ledger = (tx: Tx, type: string, key: string, payload: Record<string, unknown>, at: number) =>
      post(tx, ctx, { eventType: type, eventKey: key, payload, occurredAt: at });

    // ── capital, prestamo, activos y stock inicial ───────────────────────
    await withOrg(orgId, async (tx) => {
      await ledger(tx, 'owner.contribution', 'seed:capital', { amount: M(c.loan * 1.5).amount }, startUtc - 86400000 * 30);
      await ledger(tx, 'loan.drawn', 'seed:loan', { amount: M(c.loan).amount }, startUtc - 86400000 * 29);

      for (const [key, name, cost, life] of c.assets) {
        const gross = M(cost);
        const dec = computeLine({ amount: gross, category: 'asset' }, reg.tax);
        const assetId = id();
        const inService = startUtc - 86400000 * 28;
        await tx.asset.create({
          data: { id: assetId, orgId, venueId, costCenterId: courtIds[0], accountKey: key, name,
                  currency: cur, costMinor: toBig(dec.net.amount), lifeMonths: life,
                  method: 'straight_line', inServiceUtc: toBig(inService) },
        });
        await ledger(tx, 'asset.acquired', `seed:asset:${assetId}`, {
          asset_account: key, payment_account: 'BANK',
          net: dec.net.amount, tax: taxTotal(dec).amount, gross: dec.gross.amount, cost_center: courtIds[0],
        }, inService);
      }

      // No se puede vender lo que nunca se compro.
      const rn = M(c.shopDay * 25);
      const rd = computeLine({ amount: rn, category: 'goods' }, { ...reg.tax, mode: 'exclusive' });
      await ledger(tx, 'supplier.invoice', 'seed:stock:inicial', {
        expense_account: 'INVENTORY', net: rd.net.amount, tax: taxTotal(rd).amount, gross: rd.gross.amount,
      }, startUtc - 86400000 * 2);
    });

    // ── operacion dia a dia ──────────────────────────────────────────────
    let booked = 0, played = 0, noShows = 0, conflicts = 0;
    let d = start;
    const today = ISO_DATE(endDate);
    // Tambien con contexto: sin el, RLS no devuelve ni una cancha.
    const courts = await withOrg(orgId, (tx) => tx.court.findMany({ where: { id: { in: courtIds } } }));

    while (ISO_DATE(d) <= today) {
      const isPast = ISO_DATE(d) < today;
      const day = d;
      await withOrg(orgId, async (tx) => {
        for (const court of courts) {
          for (const slot of slotsOfDay(day, reg.timezone, { open: '08:00', close: '23:00', slotMinutes: c.slot })) {
            const w = wallOf(slot.startUtc, reg.timezone);
            if (!demand(w.h, w.weekday, r)) continue;
            try {
              const b = await createBooking(ctx, {
                courtId: court.id, customerId: customerIds[Math.floor(r() * customerIds.length)],
                startUtc: slot.startUtc, slotCount: 1,
              }, tx);
              booked++;
              const account = r() < 0.45 ? 'CASH' : r() < 0.7 ? 'PSP_CLEARING' : 'BANK';
              const share = r() < 0.55 ? 1 : 0.5;
              const amount = divRound(b.gross.amount * Math.round(share * 100), 100);
              if (amount > 0) {
                await takePayment(ctx, b.id, { amountMinor: amount, accountKey: account, at: slot.startUtc - 3600000 }, tx);
              }
              if (isPast) {
                if (r() < 0.07) { await markNoShow(ctx, b.id, { at: slot.startUtc + 60000 }, tx); noShows++; }
                else { await markPlayed(ctx, b.id, { at: slot.startUtc + court.slotMinutes * 60000 }, tx); played++; }
              }
            } catch (e) {
              if (e instanceof SlotTakenError) { conflicts++; continue; }
              throw e;
            }
          }
        }
        if (isPast) {
          const gross = M(c.shopDay * (0.6 + r() * 0.9));
          const dec = computeLine({ amount: gross, category: 'shop' }, reg.tax);
          const cost = money(divRound(dec.net.amount * 55, 100), cur);
          await ledger(tx, 'shop.sale', `seed:shop:${ISO_DATE(day)}`, {
            payment_account: 'CASH', gross: dec.gross.amount, net: dec.net.amount,
            tax: taxTotal(dec).amount, cost: cost.amount,
          }, wallToUtc({ ...day, h: 22 }, reg.timezone));
        }
      });
      d = addDays(d, 1);
    }

    // ── cierres mensuales ────────────────────────────────────────────────
    const months = new Set<string>();
    let m = start;
    while (ISO_DATE(m) <= today) { months.add(`${m.y}-${m.m}`); m = addDays(m, 15); }

    for (const ym of months) {
      const [yy, mm] = ym.split('-').map(Number);
      await withOrg(orgId, async (tx) => {
        const firstOfMonth = wallToUtc({ y: yy, m: mm, d: 1, h: 9 }, reg.timezone);
        if (firstOfMonth > startUtc && firstOfMonth <= endUtc) {
          const rn = M(c.shopDay * 20);
          const rd = computeLine({ amount: rn, category: 'goods' }, { ...reg.tax, mode: 'exclusive' });
          await ledger(tx, 'supplier.invoice', `seed:stock:${ym}`, {
            expense_account: 'INVENTORY', net: rd.net.amount, tax: taxTotal(rd).amount, gross: rd.gross.amount,
          }, firstOfMonth);
          await ledger(tx, 'supplier.paid', `seed:stockpaid:${ym}`, {
            payment_account: 'BANK', amount: rd.gross.amount,
          }, firstOfMonth + 86400000);
        }

        const at = wallToUtc({ y: yy, m: mm, d: 28, h: 20 }, reg.timezone);
        if (at > endUtc) return;

        const wages = M(c.wages);
        const employerTax = mulRate(wages, 230000);
        const withheld = mulRate(wages, 170000);
        await ledger(tx, 'payroll.accrued', `seed:payroll:${ym}`, {
          wages: wages.amount, employer_tax: employerTax.amount,
          net_pay: wages.amount - withheld.amount, tax_payable: withheld.amount + employerTax.amount,
        }, at);
        await ledger(tx, 'payroll.paid', `seed:payroll:paid:${ym}`, {
          payment_account: 'BANK', amount: wages.amount - withheld.amount,
        }, at + 86400000);

        for (const [type, amountMajor] of [['utility.invoice', c.utilities], ['maintenance.invoice', c.maintenance]] as const) {
          const gross = M(amountMajor);
          const dec = computeLine({ amount: gross, category: 'services' }, reg.tax);
          await ledger(tx, type, `seed:${type}:${ym}`, {
            net: dec.net.amount, tax: taxTotal(dec).amount, gross: dec.gross.amount, cost_center: courtIds[0],
          }, at);
        }

        const principal = M(c.loan / 36);
        const interest = mulRate(M(c.loan), 12000);
        await ledger(tx, 'loan.installment', `seed:loan:${ym}`, {
          principal: principal.amount, interest: interest.amount,
          amount: principal.amount + interest.amount,
        }, at);

        const pending = await tx.$queryRaw<{ bal: bigint | null }[]>`
          SELECT SUM(CASE WHEN side = 'debit' THEN amount_minor ELSE -amount_minor END) AS bal
            FROM journal_lines WHERE account_key = 'PSP_CLEARING' AND occurred_at <= ${toBig(at)}`;
        const bal = Number(pending[0]?.bal ?? 0);
        if (bal > 0) {
          const feeGross = mulRate(money(bal, cur), 35000);
          const feeDec = computeLine({ amount: feeGross, category: 'services' }, reg.tax);
          await ledger(tx, 'psp.fee', `seed:pspfee:${ym}`, {
            net: feeDec.net.amount, tax: taxTotal(feeDec).amount, gross: feeDec.gross.amount,
          }, at);
          await ledger(tx, 'psp.settled', `seed:pspsettle:${ym}`, { amount: bal - feeDec.gross.amount }, at + 3600000);
        }

        await runMonth(ctx, { year: yy, month: mm }, tx);
      });
    }

    out.push({ country: c.code, orgId, venueId, currency: cur, coa: reg.coa, booked, played, noShows, conflicts, ctx });
    if (!quiet) process.stdout.write(`  ${c.code} listo · ${booked} reservas\n`);
  }
  return out;
}

// ─────────────────────────────── CLI ───────────────────────────────
if (import.meta.filename === process.argv[1]) {
  // El seed agrega, no reemplaza. Si ya hay datos -- de una corrida anterior o
  // de las pruebas, que dejan sus propios clubes -- conviene avisar en vez de
  // dejar ocho sedes en el selector sin explicacion.
  const existing = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM organizations`;
  if (existing[0].n > 0) {
    console.log(`\n  Aviso: ya hay ${existing[0].n} organizaciones en la base.`);
    console.log('  El seed agrega, no reemplaza. Para una demo limpia:  npm run db:reset && npm run seed\n');
  }

  const t0 = Date.now();
  console.log('\nGenerando demo de cuatro paises…\n');
  const rows = await seed();

  const line = (a: string, b: string, c: string, d: string, e: string, f: string, g: string) =>
    `${a.padEnd(6)}${b.padEnd(9)}${c.padStart(9)}${d.padStart(9)}${e.padStart(16)}${f.padStart(20)}${g.padStart(9)}`;
  console.log(`\nDemo generada en ${((Date.now() - t0) / 1000).toFixed(1)} s\n`);
  console.log(line('pais', 'plan', 'reservas', 'ocup.', 'RevPACH', 'resultado', 'cuadra'));
  console.log('-'.repeat(78));

  for (const s of rows) {
    const bs = await balanceSheet(s.ctx);
    const is = await incomeStatement(s.ctx);
    const cap = await capacity(s.ctx, { fromDate: '2026-06-03', toDate: '2026-08-25' });
    const loc = s.ctx.region.locales[0];
    console.log(line(
      s.country, s.coa, String(s.booked),
      `${(cap.occupancy * 100).toFixed(1)}%`,
      format(cap.revpach, loc), format(is.result, loc),
      bs.balanced ? 'si' : 'NO',
    ));
  }
  console.log('\nArranca la interfaz con:  npm run dev\n');
  await disconnect();
}
