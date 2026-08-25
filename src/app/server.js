// @ts-check
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { open } from '../db/db.js';
import { region, listRegions } from '../regions/index.js';
import { chartFor } from '../ledger/accounts.js';
import { balanceSheet, incomeStatement } from '../ledger/reports.js';
import { assetRegister } from '../ledger/depreciation.js';
import { capacity, heatmap } from '../domain/capacity.js';
import { contextOf, createBooking, takePayment, markPlayed, markNoShow, cancelBooking, SlotTakenError } from '../domain/booking.js';
import { quote } from '../domain/pricing.js';
import { slotsOfDay, parseISODate, wallOf, ISO_DATE, formatTime, weekStartFor } from '../core/time.js';
import { format, money } from '../core/money.js';
import { catalog, availableLanguages, direction } from '../core/i18n.js';
import { listMethods, method as payMethod } from '../adapters/payments/index.js';
import { adapterFor } from '../adapters/invoicing/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const DB_FILE = process.env.CANCHAOS_DB ?? 'data/canchaos.db';
if (!existsSync(DB_FILE)) {
  console.error(`No existe ${DB_FILE}. Genera la demo primero:  npm run seed`);
  process.exit(1);
}
const db = open(DB_FILE);

const ctxCache = new Map();
function ctxFor(venueId) {
  if (!ctxCache.has(venueId)) {
    const v = db.prepare('SELECT * FROM venues WHERE id = ?').get(venueId);
    if (!v) throw new Error(`No existe la sede ${venueId}`);
    const t = db.prepare('SELECT * FROM tenants WHERE id = ?').get(v.tenant_id);
    ctxCache.set(venueId, contextOf(db, venueId, { region: region(v.region_code), chart: chartFor(t.coa_pack) }));
  }
  return ctxCache.get(venueId);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve, reject) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 1e6) req.destroy(); });
  req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
});

/** Serializa un importe con su formato local ya resuelto. */
const m = (mo, locale) => ({ minor: mo.amount, currency: mo.currency, text: format(mo, locale) });

const ROUTES = {
  'GET /api/bootstrap'() {
    const venues = db.prepare(`
      SELECT v.*, t.name AS tenant_name, t.coa_pack FROM venues v JOIN tenants t ON t.id = v.tenant_id
      ORDER BY v.name`).all();
    return {
      venues: venues.map((v) => {
        const r = region(v.region_code);
        return {
          id: v.id, name: v.name, tenant: v.tenant_name, regionCode: v.region_code,
          regionName: r.name, timezone: v.timezone, locale: v.locale, currency: v.currency,
          coaPack: v.coa_pack, taxMode: r.tax.mode,
          taxLabel: r.tax.rates.map((x) => `${x.code} ${x.ppm / 10000}%`).join(' + ') || 'sin impuesto',
          fiscalStart: r.fiscalYearStartMonth, weekStart: r.weekStart,
          invoicing: adapterFor(r.invoicing).name,
        };
      }),
      languages: availableLanguages(),
      regions: listRegions().map((r) => ({ code: r.code, name: r.name, currency: r.currency })),
      paymentMethods: listMethods().map((p) => ({ id: p.id, name: p.name, account: p.account })),
    };
  },

  'GET /api/i18n'({ q }) {
    const lang = q.get('lang') ?? 'es';
    return { lang, dir: direction(lang), messages: catalog(lang) };
  },

  'GET /api/agenda'({ q }) {
    const venueId = q.get('venue');
    const date = q.get('date') ?? ISO_DATE(wallOf(Date.now(), 'UTC'));
    const uiLocale = q.get('locale') || undefined;
    const ctx = ctxFor(venueId);
    const { venue, region: reg } = ctx;
    const locale = uiLocale ?? venue.locale;
    const d = parseISODate(date);
    const courts = db.prepare('SELECT * FROM courts WHERE venue_id = ? AND active = 1').all(venueId);
    const bookings = db.prepare(`
      SELECT b.*, c.name AS customer_name FROM bookings b
      LEFT JOIN customers c ON c.id = b.customer_id
      WHERE b.venue_id = ? AND b.local_date = ? AND b.status <> 'cancelled'`).all(venueId, date);
    const bySlot = new Map();
    for (const b of bookings) {
      const court = courts.find((c) => c.id === b.court_id);
      for (let i = 0; i < b.slot_count; i++) {
        bySlot.set(`${b.court_id}:${b.start_utc + i * (court?.slot_minutes ?? 60) * 60000}`, b);
      }
    }
    return {
      date,
      venue: {
        id: venue.id, name: venue.name, timezone: venue.timezone, currency: venue.currency,
        locale, regionCode: venue.region_code, taxMode: reg.tax.mode,
        weekStart: reg.weekStart ?? weekStartFor(locale),
      },
      courts: courts.map((court) => ({
        id: court.id, name: court.name, sport: court.sport, slotMinutes: court.slot_minutes,
        slots: slotsOfDay(d, venue.timezone, { open: venue.open_time, close: venue.close_time, slotMinutes: court.slot_minutes })
          .map((s) => {
            const b = bySlot.get(`${court.id}:${s.startUtc}`);
            const label = formatTime(s.startUtc, venue.timezone, locale);
            if (b) {
              return {
                startUtc: s.startUtc, label, status: b.status, bookingId: b.id,
                customer: b.customer_name, gross: m(money(b.gross_minor, b.currency), locale),
                paid: m(money(b.paid_minor, b.currency), locale),
              };
            }
            const qt = quote(db, { court, startUtc: s.startUtc, slotCount: 1, venue, region: reg });
            return {
              startUtc: s.startUtc, label, status: 'free',
              display: m(qt.display, locale), net: m(qt.net, locale),
              tax: m(qt.tax, locale), gross: m(qt.gross, locale),
            };
          }),
      })),
    };
  },

  async 'POST /api/bookings'({ body }) {
    const ctx = ctxFor(body.venueId);
    const b = createBooking(db, ctx, {
      courtId: body.courtId, customerId: body.customerId ?? null,
      startUtc: Number(body.startUtc), slotCount: Number(body.slotCount ?? 1),
    });
    if (body.payMinor) {
      takePayment(db, ctx, b.id, {
        amountMinor: Number(body.payMinor),
        account: payMethod(body.paymentMethod ?? 'cash').account,
      });
    }
    return { ok: true, booking: b.id };
  },

  async 'POST /api/bookings/pay'({ body }) {
    const ctx = ctxFor(body.venueId);
    return takePayment(db, ctx, body.bookingId, {
      amountMinor: Number(body.amountMinor),
      account: payMethod(body.paymentMethod ?? 'cash').account,
    });
  },
  async 'POST /api/bookings/play'({ body }) { return markPlayed(db, ctxFor(body.venueId), body.bookingId); },
  async 'POST /api/bookings/noshow'({ body }) { return markNoShow(db, ctxFor(body.venueId), body.bookingId); },
  async 'POST /api/bookings/cancel'({ body }) {
    return cancelBooking(db, ctxFor(body.venueId), body.bookingId, { refund: body.refund !== false });
  },

  'GET /api/finance'({ q }) {
    const ctx = ctxFor(q.get('venue'));
    const locale = q.get('locale') || ctx.venue.locale;
    const tenantId = ctx.venue.tenant_id;
    const cur = ctx.venue.currency;
    const bs = balanceSheet(db, tenantId, { currency: cur });
    const is = incomeStatement(db, tenantId, { currency: cur });
    const fmt = (l) => ({ code: l.code, name: l.name, amount: m(l.amount, locale) });
    return {
      currency: cur, locale, coaPack: db.prepare('SELECT coa_pack FROM tenants WHERE id = ?').get(tenantId).coa_pack,
      balanceSheet: {
        assets: { total: m(bs.assets.total, locale), lines: bs.assets.lines.map(fmt) },
        liabilities: { total: m(bs.liabilities.total, locale), lines: bs.liabilities.lines.map(fmt) },
        equity: { total: m(bs.equity.total, locale), lines: bs.equity.lines.map(fmt) },
        difference: m(bs.difference, locale), balanced: bs.balanced,
      },
      income: {
        revenue: is.revenue.map(fmt), expenses: is.expenses.map(fmt),
        totalRevenue: m(is.totalRevenue, locale), totalExpenses: m(is.totalExpenses, locale),
        result: m(is.result, locale),
      },
      assets: assetRegister(db, tenantId).map((a) => ({
        name: a.name, cost: m(a.cost, locale), accumulated: m(a.accumulated, locale),
        bookValue: m(a.bookValue, locale), elapsed: a.elapsedMonths, life: a.lifeMonths,
      })),
    };
  },

  'GET /api/capacity'({ q }) {
    const venueId = q.get('venue');
    const ctx = ctxFor(venueId);
    const locale = q.get('locale') || ctx.venue.locale;
    const from = q.get('from'), to = q.get('to');
    const cap = capacity(db, venueId, { fromDate: from, toDate: to });
    const hm = heatmap(db, venueId, { fromDate: from, toDate: to });
    return {
      from, to, locale,
      occupancy: cap.occupancy, availableHours: cap.availableHours, soldHours: cap.soldHours,
      idleHours: cap.idleHours,
      revenue: m(cap.revenue, locale), revpach: m(cap.revpach, locale),
      courts: cap.courts.map((c) => ({
        name: c.name, sport: c.sport, occupancy: c.occupancy,
        availableHours: c.availableHours, soldHours: c.soldHours,
        revenue: m(c.revenue, locale), revpach: m(c.revpach, locale),
      })),
      heatmap: hm.cells, weekStart: ctx.region.weekStart,
    };
  },
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const key = `${req.method} ${url.pathname}`;
    const handler = ROUTES[key];
    if (handler) {
      const body = req.method === 'POST' ? await readBody(req) : {};
      return json(res, 200, await handler({ q: url.searchParams, body }));
    }
    // estaticos
    const name = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const file = join(here, 'ui', name);
    if (!file.startsWith(join(here, 'ui')) || !existsSync(file)) {
      return json(res, 404, { error: 'no encontrado' });
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    return res.end(readFileSync(file));
  } catch (e) {
    if (e instanceof SlotTakenError) return json(res, 409, { error: e.message, code: e.code });
    return json(res, 400, { error: String(e?.message ?? e) });
  }
});

const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => {
  console.log(`\n  CanchaOS en http://localhost:${port}`);
  const vs = db.prepare('SELECT name, region_code, currency FROM venues').all();
  console.log(`  Sedes: ${vs.map((v) => `${v.name} (${v.region_code}/${v.currency})`).join(' · ')}\n`);
});
