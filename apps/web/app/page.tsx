import Link from 'next/link';
import { listVenues } from '../lib/directory.ts';
import { venueContext, capacity, heatmap, balanceSheet, incomeStatement, assetRegister } from '@canchaos/services';
import { withOrg } from '@canchaos/db';
import {
  catalog, direction, availableLanguages, format, money, quote, region,
  slotsOfDay, parseISODate, wallOf, ISO_DATE, formatTime, addDays,
  type PriceRuleLike,
} from '@canchaos/core';
import Agenda, { type CourtView, type SlotView } from './components/Agenda.tsx';

export const dynamic = 'force-dynamic';

type Search = { venue?: string; date?: string; lang?: string; view?: string };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const venues = await listVenues();
  if (venues.length === 0) {
    return <main style={{ padding: 40 }}><h1>CanchaOS</h1><p>No hay datos. Corré <code>npm run seed</code>.</p></main>;
  }

  const current = venues.find((v) => v.venueId === sp.venue) ?? venues[0];
  const lang = sp.lang ?? 'es';
  const date = sp.date ?? '2026-08-25';
  const view = ['agenda', 'finance', 'capacity'].includes(sp.view ?? '') ? sp.view! : 'agenda';
  const t = catalog(lang);
  const ctx = await venueContext(current.orgId, current.venueId);
  const reg = ctx.region;

  const href = (patch: Partial<Search>) => {
    const q = new URLSearchParams({ venue: current.venueId, date, lang, view, ...patch } as Record<string, string>);
    return `/?${q}`;
  };

  return (
    <div dir={direction(lang)}>
      <header>
        <div className="brand">Cancha<span>OS</span></div>

        <label className="field"><span>{t['label.venue']}</span>
          <select defaultValue={current.venueId} name="venue">
            {venues.map((v) => <option key={v.venueId} value={v.venueId}>{v.name} — {v.org} ({v.currency})</option>)}
          </select>
        </label>

        <label className="field"><span>{t['label.date']}</span>
          <input type="date" defaultValue={date} name="date" />
        </label>

        <label className="field"><span>{t['label.language']}</span>
          <select defaultValue={lang} name="lang">
            {availableLanguages().map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>

        <div className="ctx">
          <b>{current.regionCode} · {current.currency}</b>
          <b>{reg.tax.rates?.map((r) => `${r.code} ${r.ppm / 10000}%`).join(' + ') || t['ctx.noTax']}</b>
          <b>{reg.tax.mode === 'inclusive' ? t['msg.taxIncluded'] : reg.tax.mode === 'exclusive' ? t['msg.taxAdded'] : '—'}</b>
          <b>{current.timezone}</b>
          <b>{t['ctx.chart'].replace('{p}', current.coaPack)}</b>
          <b>{t['ctx.fiscal'].replace('{m}', String(reg.fiscalYearStartMonth))}</b>
        </div>
      </header>

      <nav className="tabs">
        {(['agenda', 'finance', 'capacity'] as const).map((v) => (
          <Link key={v} className="tab" href={href({ view: v })} aria-selected={view === v}>
            {t[v === 'agenda' ? 'nav.calendar' : v === 'finance' ? 'nav.finance' : 'nav.capacity']}
          </Link>
        ))}
      </nav>

      <main>
        {view === 'agenda' && <AgendaView ctx={ctx} date={date} lang={lang} t={t} orgId={current.orgId} />}
        {view === 'finance' && <FinanceView ctx={ctx} lang={lang} t={t} />}
        {view === 'capacity' && <CapacityView ctx={ctx} lang={lang} t={t} date={date} />}
      </main>

      <VenueSwitcher venues={venues} current={current.venueId} date={date} lang={lang} view={view} />
    </div>
  );
}

/** Los selectores del encabezado navegan; sin JavaScript propio, con enlaces. */
function VenueSwitcher(props: { venues: Awaited<ReturnType<typeof listVenues>>; current: string; date: string; lang: string; view: string }) {
  return (
    <script dangerouslySetInnerHTML={{ __html: `
      document.querySelectorAll('header select, header input').forEach((el) => {
        el.addEventListener('change', () => {
          const q = new URLSearchParams(location.search);
          q.set(el.name, el.value);
          location.search = q.toString();
        });
      });` }} />
  );
}

// ─────────────────────────────── agenda ───────────────────────────────

async function AgendaView({ ctx, date, lang, t, orgId }: { ctx: Awaited<ReturnType<typeof venueContext>>; date: string; lang: string; t: Record<string, string>; orgId: string }) {
  const d = parseISODate(date);
  const { courts, rules, bookings } = await withOrg(ctx.orgId, async (tx) => ({
    courts: await tx.court.findMany({ where: { venueId: ctx.venueId, active: true }, orderBy: { name: 'asc' } }),
    rules: await tx.priceRule.findMany({ where: { court: { venueId: ctx.venueId } } }),
    bookings: await tx.booking.findMany({
      where: { venueId: ctx.venueId, localDate: date, status: { not: 'CANCELLED' } },
      include: { customer: true, court: true },
    }),
  }));

  const bySlot = new Map<string, (typeof bookings)[number]>();
  for (const b of bookings) {
    for (let i = 0; i < b.slotCount; i++) {
      bySlot.set(`${b.courtId}:${Number(b.startUtc) + i * b.court.slotMinutes * 60_000}`, b);
    }
  }

  const views: CourtView[] = courts.map((court) => {
    const courtRules: PriceRuleLike[] = rules.filter((r) => r.courtId === court.id).map((r) => ({
      id: r.id, weekday: r.weekday, startMin: r.startMin, endMin: r.endMin,
      priceMinor: Number(r.priceMinor), label: r.label, priority: r.priority,
    }));
    const slots: SlotView[] = slotsOfDay(d, ctx.venue.timezone, {
      open: ctx.venue.openTime, close: ctx.venue.closeTime, slotMinutes: court.slotMinutes,
    }).map((s) => {
      const label = formatTime(s.startUtc, ctx.venue.timezone, lang);
      const b = bySlot.get(`${court.id}:${s.startUtc}`);
      if (b) {
        return {
          startUtc: s.startUtc, label, status: b.status.toLowerCase(), bookingId: b.id,
          customer: b.customer?.name ?? null,
          price: format(money(Number(b.grossMinor), b.currency), lang),
          paid: format(money(Number(b.paidMinor), b.currency), lang),
        };
      }
      const q = quote({
        rules: courtRules, startUtc: s.startUtc, slotCount: 1, slotMinutes: court.slotMinutes,
        timezone: ctx.venue.timezone, currency: ctx.venue.currency, region: ctx.region, courtName: court.name,
      });
      return {
        startUtc: s.startUtc, label, status: 'free',
        price: format(q.display, lang), net: format(q.net, lang), tax: format(q.tax, lang),
      };
    });
    return { id: court.id, name: court.name, sport: court.sport, slotMinutes: court.slotMinutes, slots };
  });

  return <Agenda courts={views} orgId={orgId} venueId={ctx.venueId} t={t} />;
}

// ────────────────────────────── finanzas ──────────────────────────────

async function FinanceView({ ctx, lang, t }: { ctx: Awaited<ReturnType<typeof venueContext>>; lang: string; t: Record<string, string> }) {
  const [bs, is, assets] = await Promise.all([
    balanceSheet(ctx), incomeStatement(ctx), assetRegister(ctx),
  ]);
  const f = (m: { amount: number; currency: string }) => format(m, lang);
  const rows = (lines: { code: string; name: string; amount: { amount: number; currency: string } }[]) =>
    lines.map((l) => (
      <tr key={l.code + l.name}><td><span className="code">{l.code}</span> {l.name}</td>
        <td className="num">{f(l.amount)}</td></tr>
    ));

  return (
    <>
      <div className="cards">
        <div className="card"><div className="k">{t['report.assets']}</div><div className="v">{f(bs.assets.total)}</div></div>
        <div className="card"><div className="k">{t['report.liabilities']}</div><div className="v">{f(bs.liabilities.total)}</div></div>
        <div className="card"><div className="k">{t['report.equity']}</div><div className="v">{f(bs.equity.total)}</div></div>
        <div className={`card ${bs.balanced ? 'ok' : 'bad'}`}>
          <div className="k">{bs.balanced ? t['msg.balanced'] : t['msg.unbalanced']}</div>
          <div className="v">{f(bs.difference)}</div>
          <div className="s">{t['report.check']} · {t['ctx.chart'].replace('{p}', ctx.coaPack)}</div>
        </div>
      </div>
      <div className="cols">
        <div className="panel"><h3>{t['report.assets']}</h3><table><tbody>
          {rows(bs.assets.lines)}
          <tr className="total"><td>{t['report.assets']}</td><td className="num">{f(bs.assets.total)}</td></tr>
        </tbody></table></div>
        <div className="panel"><h3>{t['report.liabilities']} + {t['report.equity']}</h3><table><tbody>
          {rows(bs.liabilities.lines)}{rows(bs.equity.lines)}
          <tr className="total"><td>{t['report.liabilities']} + {t['report.equity']}</td>
            <td className="num">{f(bs.liabilities.total)} + {f(bs.equity.total)}</td></tr>
        </tbody></table></div>
        <div className="panel"><h3>{t['report.income']}</h3><table><tbody>
          {rows(is.revenue)}
          <tr className="total"><td>{t['report.revenue']}</td><td className="num">{f(is.totalRevenue)}</td></tr>
          {rows(is.expenses)}
          <tr className="total"><td>{t['report.expenses']}</td><td className="num">{f(is.totalExpenses)}</td></tr>
          <tr className="total"><td>{t['report.result']}</td><td className="num">{f(is.result)}</td></tr>
        </tbody></table></div>
        <div className="panel"><h3>{t['panel.assets']}</h3><table>
          <thead><tr><th>{t['report.assets']}</th><th className="num">{t['asset.cost']}</th><th className="num">{t['asset.accumulated']}</th><th className="num">{t['asset.bookValue']}</th></tr></thead>
          <tbody>{assets.map((a) => (
            <tr key={a.id}><td>{a.name}<br /><span className="muted">{a.elapsedMonths}/{a.lifeMonths} {t['asset.months']}</span></td>
              <td className="num">{f(a.cost)}</td><td className="num">{f(a.accumulated)}</td><td className="num">{f(a.bookValue)}</td></tr>
          ))}</tbody></table></div>
      </div>
    </>
  );
}

// ────────────────────────────── capacidad ──────────────────────────────

async function CapacityView({ ctx, lang, t, date }: { ctx: Awaited<ReturnType<typeof venueContext>>; lang: string; t: Record<string, string>; date: string }) {
  const to = date;
  const from = ISO_DATE(addDays(parseISODate(to), -83));
  const [cap, hm] = await Promise.all([
    capacity(ctx, { fromDate: from, toDate: to }),
    heatmap(ctx, { fromDate: from, toDate: to }),
  ]);
  const f = (m: { amount: number; currency: string }) => format(m, lang);
  const pct = (x: number) => `${(x * 100).toFixed(1)} %`;
  const max = Math.max(1, ...Object.values(hm.cells).map((c) => c.bookings));
  const hours = Array.from({ length: 16 }, (_, i) => i + 8);
  const dayName = (d: number) =>
    new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date(Date.UTC(2024, 0, 1 + ((d - 1) % 7))));

  return (
    <>
      <div className="cards">
        <div className="card"><div className="k">{t['kpi.occupancy']}</div><div className="v">{pct(cap.occupancy)}</div>
          <div className="s">{cap.soldHours.toFixed(0)} / {cap.availableHours.toFixed(0)} h</div></div>
        <div className="card"><div className="k">{t['kpi.revpach']}</div><div className="v">{f(cap.revpach)}</div>
          <div className="s">{t['kpi.revpachHint']}</div></div>
        <div className="card"><div className="k">{t['report.revenue']}</div><div className="v">{f(cap.revenue)}</div>
          <div className="s">{from} → {to}</div></div>
        <div className="card bad"><div className="k">{t['kpi.idle']}</div><div className="v">{cap.idleHours.toFixed(0)} h</div>
          <div className="s">{t['kpi.idleHint']}</div></div>
      </div>
      <div className="cols">
        <div className="panel"><h3>{t['panel.byCourt']}</h3><table>
          <thead><tr><th>{t['label.court']}</th><th className="num">{t['kpi.occupancy']}</th>
            <th className="num">{t['kpi.sold']}</th><th className="num">RevPACH</th></tr></thead>
          <tbody>{cap.courts.map((c) => (
            <tr key={c.id}><td>{c.name}</td><td className="num">{pct(c.occupancy)}</td>
              <td className="num">{c.soldHours.toFixed(0)} h</td><td className="num">{f(c.revpach)}</td></tr>
          ))}</tbody></table></div>
        <div className="panel"><h3>{t['panel.heatmap']}</h3>
          <div style={{ padding: 12 }}>
            <div className="heat" style={{ gridTemplateColumns: `auto repeat(${hours.length}, 1fr)` }}>
              <div className="lbl" />
              {hours.map((h) => <div key={`h${h}`} className="lbl" style={{ textAlign: 'center' }}>{h}</div>)}
              {[1, 2, 3, 4, 5, 6, 7].map((d) => [
                <div key={`d${d}`} className="lbl">{dayName(d)}</div>,
                ...hours.map((h) => {
                  const cell = hm.cells[`${d}:${h}`];
                  const v = cell ? cell.bookings / max : 0;
                  return <div key={`c${d}-${h}`} title={String(cell?.bookings ?? 0)}
                    style={{ background: `color-mix(in srgb, var(--accent) ${Math.round(v * 85)}%, var(--surface2))` }} />;
                }),
              ])}
            </div>
          </div></div>
      </div>
    </>
  );
}
