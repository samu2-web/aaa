// @ts-check
/**
 * Datos de demostracion en cuatro paises a la vez.
 *
 * Es la prueba de que la adaptabilidad no es una promesa del README: el mismo
 * codigo opera un futbol 5 en Buenos Aires, un padel en Madrid, un tenis en
 * Nueva York y un futsal en Tokio, cada uno con su moneda, su regimen fiscal,
 * su plan de cuentas, su ejercicio y su primer dia de semana. Al final, los
 * cuatro balances tienen que cuadrar en cero.
 */
import { open, tx, id } from './db/db.js';
import { chartFor } from './ledger/accounts.js';
import { region } from './regions/index.js';
import { post } from './ledger/posting.js';
import { runMonth } from './ledger/depreciation.js';
import { fromMajor, money, mulRate, divRound } from './core/money.js';
import { computeLine, taxTotal } from './core/tax.js';
import { wallToUtc, wallOf, addDays, ISO_DATE, parseISODate, slotsOfDay } from './core/time.js';
import { contextOf, createBooking, takePayment, markPlayed, markNoShow, SlotTakenError } from './domain/booking.js';
import { method as payMethod } from './adapters/payments/index.js';

/** Aleatorio reproducible: el mismo seed da siempre la misma demo. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COUNTRIES = [
  { code: 'AR', tenant: 'Distrito Sur',      venue: 'Sede Palermo',    sport: 'futbol5', slot: 90,
    courts: ['Cancha 1', 'Cancha 2', 'Cancha 3'], peak: 25000, off: 15000,
    assets: [['COURT_SURFACE', 'Cesped sintetico', 30000000, 96], ['LIGHTING', 'Iluminacion LED', 8000000, 120]],
    loan: 20000000, wages: 1800000, utilities: 900000, maintenance: 250000, shopDay: 45000 },
  { code: 'ES', tenant: 'Club Padel Madrid', venue: 'Sede Chamartin', sport: 'padel', slot: 90,
    courts: ['Pista 1', 'Pista 2', 'Pista 3'], peak: 32, off: 20,
    assets: [['COURT_SURFACE', 'Superficie de padel', 24000, 120], ['LIGHTING', 'Iluminacion LED', 9000, 120]],
    loan: 40000, wages: 3200, utilities: 1100, maintenance: 400, shopDay: 60 },
  { code: 'US', tenant: 'Riverside Courts',  venue: 'Brooklyn Club',   sport: 'tennis', slot: 60,
    courts: ['Court 1', 'Court 2', 'Court 3'], peak: 45, off: 28,
    assets: [['COURT_SURFACE', 'Hard court surface', 60000, 120], ['LIGHTING', 'Court lighting', 20000, 120]],
    loan: 80000, wages: 9000, utilities: 2200, maintenance: 800, shopDay: 140 },
  { code: 'JP', tenant: 'Tokyo Futsal Park', venue: 'Shibuya Arena',   sport: 'futsal', slot: 60,
    courts: ['コート1', 'コート2'], peak: 6000, off: 3500,
    assets: [['COURT_SURFACE', 'Artificial turf', 4500000, 96], ['LIGHTING', 'LED lighting', 1800000, 120]],
    loan: 6000000, wages: 850000, utilities: 260000, maintenance: 90000, shopDay: 14000 },
];

const NAMES = ['Ana', 'Luis', 'Marta', 'Diego', 'Sofia', 'Kenji', 'Yuki', 'Omar', 'Sara', 'Tom',
  'Julia', 'Pablo', 'Nadia', 'Hiro', 'Lucia', 'Marco', 'Elena', 'Ivan', 'Rosa', 'Karim'];

/** Probabilidad de que un turno se venda: tarde-noche y fin de semana llenan. */
function demand(hour, weekday, r) {
  let p = 0.12;
  if (hour >= 18 && hour <= 22) p = 0.82;
  else if (hour >= 15 && hour < 18) p = 0.42;
  else if (hour >= 10 && hour < 15) p = 0.20;
  if (weekday >= 6) p = Math.min(0.95, p + 0.18);
  return r() < p;
}

export function seed(db, { days = 84, endDate = { y: 2026, m: 8, d: 25 }, seedNumber = 7 } = {}) {
  const r = rng(seedNumber);
  const summary = [];

  for (const c of COUNTRIES) {
    const reg = region(c.code);
    const chart = chartFor(reg.coa);
    const tenantId = id('tn');
    const venueId = id('vn');
    const cur = reg.currency;
    const M = (major) => fromMajor(major, cur);

    tx(db, () => {
      db.prepare('INSERT INTO tenants VALUES (?,?,?,?,?,?)')
        .run(tenantId, c.tenant, c.code, reg.coa, cur, Date.now());
      db.prepare('INSERT INTO venues VALUES (?,?,?,?,?,?,?,?,?)')
        .run(venueId, tenantId, c.venue, c.code, reg.timezone, reg.locales[0], cur, '08:00', '23:00');
      const insA = db.prepare('INSERT INTO accounts VALUES (?,?,?,?,?)');
      for (const a of Object.values(chart)) insA.run(tenantId, a.key, a.code, a.name, a.type);
    });

    const courtIds = [];
    tx(db, () => {
      for (const name of c.courts) {
        const cid = id('ct');
        courtIds.push(cid);
        db.prepare('INSERT INTO courts VALUES (?,?,?,?,?,?,?)').run(cid, venueId, name, c.sport, c.slot, 1, 1);
        // valle hasta las 18, pico de 18 a 23
        db.prepare('INSERT INTO price_rules VALUES (?,?,?,?,?,?,?)')
          .run(id('pr'), cid, 0, 0, 18 * 60, M(c.off).amount, 'valle');
        db.prepare('INSERT INTO price_rules VALUES (?,?,?,?,?,?,?)')
          .run(id('pr'), cid, 0, 18 * 60, 24 * 60, M(c.peak).amount, 'pico');
      }
    });

    const customerIds = [];
    tx(db, () => {
      for (let i = 0; i < 24; i++) {
        const cid = id('cu');
        customerIds.push(cid);
        db.prepare('INSERT INTO customers VALUES (?,?,?,?,?,?,0)')
          .run(cid, tenantId, `${NAMES[i % NAMES.length]} ${String.fromCharCode(65 + (i % 26))}.`,
            null, `${reg.phoneCode}9${100000 + i}`, reg.locales[0]);
      }
    });

    const ctx = contextOf(db, venueId, { region: reg, chart });
    const start = addDays(endDate, -days + 1);
    const startUtc = wallToUtc({ ...start, h: 0 }, reg.timezone);
    const ledger = (type, key, payload, at) => post(db, {
      tenantId, venueId, chart, currency: cur, occurredAt: at, timezone: reg.timezone,
      fiscalStartMonth: reg.fiscalYearStartMonth, eventType: type, eventKey: key, payload,
    });

    // --- capital, activos y prestamo ---
    const capital = M(c.loan * 1.5);
    ledger('owner.contribution', 'seed:capital', { amount: capital.amount }, startUtc - 86400000 * 30);
    ledger('loan.drawn', 'seed:loan', { amount: M(c.loan).amount }, startUtc - 86400000 * 29);

    for (const [key, name, cost, life] of c.assets) {
      const gross = M(cost);
      const dec = computeLine({ amount: gross, category: 'asset' }, reg.tax);
      const assetId = id('as');
      const inService = startUtc - 86400000 * 28;
      db.prepare(`INSERT INTO assets
          (id, tenant_id, venue_id, cost_center, account_key, name, currency,
           cost_minor, residual_minor, life_months, method, in_service_utc, depreciated_months)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(assetId, tenantId, venueId, courtIds[0], key, name, cur, dec.net.amount, 0, life, 'straight_line', inService, 0);
      ledger('asset.acquired', `seed:asset:${assetId}`, {
        asset_account: key, payment_account: 'BANK',
        net: dec.net.amount, tax: taxTotal(dec).amount, gross: dec.gross.amount, cost_center: courtIds[0],
      }, inService);
    }

    // stock inicial del kiosco: no se puede vender lo que nunca se compro
    const restockNet = M(c.shopDay * 25);
    const restockDec = computeLine({ amount: restockNet, category: 'goods' }, { ...reg.tax, mode: 'exclusive' });
    ledger('supplier.invoice', 'seed:stock:inicial', {
      expense_account: 'INVENTORY', net: restockDec.net.amount,
      tax: taxTotal(restockDec).amount, gross: restockDec.gross.amount,
    }, startUtc - 86400000 * 2);

    // --- operacion dia a dia ---
    let booked = 0, played = 0, noShows = 0, conflicts = 0;
    let d = start;
    const today = ISO_DATE(endDate);
    while (ISO_DATE(d) <= today) {
      const isPast = ISO_DATE(d) < today;
      for (const cid of courtIds) {
        const court = db.prepare('SELECT * FROM courts WHERE id = ?').get(cid);
        for (const slot of slotsOfDay(d, reg.timezone, { open: '08:00', close: '23:00', slotMinutes: c.slot })) {
          const w = wallOf(slot.startUtc, reg.timezone);
          if (!demand(w.h, w.weekday, r)) continue;
          try {
            const b = createBooking(db, ctx, {
              courtId: cid, customerId: customerIds[Math.floor(r() * customerIds.length)],
              startUtc: slot.startUtc, slotCount: 1,
            });
            booked++;
            const pm = payMethod(r() < 0.45 ? 'cash' : r() < 0.7 ? 'gateway' : 'transfer');
            const share = r() < 0.55 ? 1 : 0.5; // mitad sena, mitad pago completo
            const amount = divRound(b.gross.amount * Math.round(share * 100), 100);
            if (amount > 0) {
              takePayment(db, ctx, b.id, { amountMinor: amount, account: pm.account, at: slot.startUtc - 3600000 });
            }
            if (isPast) {
              if (r() < 0.07) { markNoShow(db, ctx, b.id, { at: slot.startUtc + 60000 }); noShows++; }
              else { markPlayed(db, ctx, b.id, { at: slot.startUtc + court.slot_minutes * 60000 }); played++; }
            }
          } catch (e) {
            if (e instanceof SlotTakenError) { conflicts++; continue; }
            throw e;
          }
        }
      }
      // kiosco diario
      if (isPast) {
        const gross = M(c.shopDay * (0.6 + r() * 0.9));
        const dec = computeLine({ amount: gross, category: 'shop' }, reg.tax);
        const cost = money(divRound(dec.net.amount * 55, 100), cur);
        ledger('shop.sale', `seed:shop:${ISO_DATE(d)}`, {
          payment_account: 'CASH', gross: dec.gross.amount, net: dec.net.amount,
          tax: taxTotal(dec).amount, cost: cost.amount,
        }, wallToUtc({ ...d, h: 22 }, reg.timezone));
      }
      d = addDays(d, 1);
    }

    // --- cierres mensuales: sueldos, servicios, mantenimiento, cuota, depreciacion ---
    const months = new Set();
    let m = start;
    while (ISO_DATE(m) <= today) { months.add(`${m.y}-${m.m}`); m = addDays(m, 15); }
    for (const ym of months) {
      const [yy, mm] = ym.split('-').map(Number);
      const endUtc = wallToUtc({ ...endDate, h: 23 }, reg.timezone);

      // La reposicion del kiosco va el dia 1: es compra, no cierre de mes.
      // Atarla al cierre dejaba el ultimo mes sin stock y el inventario negativo.
      const firstOfMonth = wallToUtc({ y: yy, m: mm, d: 1, h: 9 }, reg.timezone);
      if (firstOfMonth > startUtc && firstOfMonth <= endUtc) {
        const rn = M(c.shopDay * 20);
        const rd = computeLine({ amount: rn, category: 'goods' }, { ...reg.tax, mode: 'exclusive' });
        ledger('supplier.invoice', `seed:stock:${ym}`, {
          expense_account: 'INVENTORY', net: rd.net.amount,
          tax: taxTotal(rd).amount, gross: rd.gross.amount,
        }, firstOfMonth);
        ledger('supplier.paid', `seed:stockpaid:${ym}`, {
          payment_account: 'BANK', amount: rd.gross.amount,
        }, firstOfMonth + 86400000);
      }

      const at = wallToUtc({ y: yy, m: mm, d: 28, h: 20 }, reg.timezone);
      if (at > endUtc) continue;

      const wages = M(c.wages);
      const employerTax = mulRate(wages, 230000);
      const withheld = mulRate(wages, 170000);
      ledger('payroll.accrued', `seed:payroll:${ym}`, {
        wages: wages.amount, employer_tax: employerTax.amount,
        net_pay: wages.amount - withheld.amount, tax_payable: withheld.amount + employerTax.amount,
      }, at);
      ledger('payroll.paid', `seed:payroll:paid:${ym}`, {
        payment_account: 'BANK', amount: wages.amount - withheld.amount,
      }, at + 86400000);

      for (const [type, amountMajor] of [['utility.invoice', c.utilities], ['maintenance.invoice', c.maintenance]]) {
        const gross = M(amountMajor);
        const dec = computeLine({ amount: gross, category: 'services' }, reg.tax);
        ledger(type, `seed:${type}:${ym}`, {
          net: dec.net.amount, tax: taxTotal(dec).amount, gross: dec.gross.amount, cost_center: courtIds[0],
        }, at);
      }

      const principal = M(c.loan / 36);
      const interest = mulRate(M(c.loan), 12000);
      ledger('loan.installment', `seed:loan:${ym}`, {
        principal: principal.amount, interest: interest.amount,
        amount: principal.amount + interest.amount,
      }, at);

      // pasarela: comision del periodo y acreditacion de lo pendiente
      const pending = db.prepare(`
        SELECT SUM(CASE WHEN side='debit' THEN amount_minor ELSE -amount_minor END) AS bal
          FROM journal_lines WHERE tenant_id = ? AND account_key = 'PSP_CLEARING' AND occurred_at <= ?`)
        .get(tenantId, at);
      const bal = Number(pending?.bal ?? 0);
      if (bal > 0) {
        const feeGross = mulRate(money(bal, cur), 35000);
        const feeDec = computeLine({ amount: feeGross, category: 'services' }, reg.tax);
        ledger('psp.fee', `seed:pspfee:${ym}`, {
          net: feeDec.net.amount, tax: taxTotal(feeDec).amount, gross: feeDec.gross.amount,
        }, at);
        ledger('psp.settled', `seed:pspsettle:${ym}`, { amount: bal - feeDec.gross.amount }, at + 3600000);
      }

      runMonth(db, ctx, { year: yy, month: mm });
    }

    summary.push({ country: c.code, tenantId, venueId, currency: cur, courts: courtIds.length,
      booked, played, noShows, conflicts, chart: reg.coa, region: reg });
  }
  return summary;
}

// --- CLI ---
if (import.meta.url === `file://${process.argv[1]}`) {
  const { mkdirSync, rmSync } = await import('node:fs');
  const { balanceSheet, incomeStatement } = await import('./ledger/reports.js');
  const { capacity } = await import('./domain/capacity.js');
  const { format } = await import('./core/money.js');
  const file = process.env.CANCHAOS_DB ?? 'data/canchaos.db';
  mkdirSync('data', { recursive: true });
  try { rmSync(file, { force: true }); rmSync(`${file}-wal`, { force: true }); rmSync(`${file}-shm`, { force: true }); } catch {}

  const t0 = Date.now();
  const db = open(file);
  const rows = seed(db);
  console.log(`\nDemo generada en ${Date.now() - t0} ms -> ${file}\n`);

  const line = (a, b, c2, d2, e, f, g) =>
    `${String(a).padEnd(6)}${String(b).padEnd(9)}${String(c2).padStart(9)}${String(d2).padStart(9)}`
    + `${String(e).padStart(16)}${String(f).padStart(20)}${String(g).padStart(9)}`;
  console.log(line('pais', 'plan', 'reservas', 'ocup.', 'RevPACH', 'resultado', 'cuadra'));
  console.log('-'.repeat(78));

  for (const s of rows) {
    const bs = balanceSheet(db, s.tenantId, { currency: s.currency });
    const is = incomeStatement(db, s.tenantId, { currency: s.currency });
    const cap = capacity(db, s.venueId, { fromDate: '2026-06-03', toDate: '2026-08-25' });
    console.log(line(
      s.country, s.chart, s.booked,
      (cap.occupancy * 100).toFixed(1) + '%',
      format(cap.revpach, s.region.locales[0]),
      format(is.result, s.region.locales[0]),
      bs.balanced ? 'si' : 'NO',
    ));
  }
  console.log('\nArranca la interfaz con:  npm start\n');
  db.close();
}
