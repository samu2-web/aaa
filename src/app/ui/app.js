// Interfaz de recepcion. La regla de oro: cargar una reserva en 3 clics.
const $ = (s) => document.querySelector(s);
const api = async (path, opts) => {
  const r = await fetch(path, opts);
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? 'error');
  return body;
};
const post = (path, body) =>
  api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const params = new URLSearchParams(location.search);
const state = {
  boot: null, venue: null, messages: {},
  lang: params.get('lang') ?? 'es',
  date: params.get('date') ?? '2026-08-25',
  view: ['agenda', 'finance', 'capacity'].includes(params.get('view')) ? params.get('view') : 'agenda',
};

/** La URL refleja lo que se esta viendo, para poder compartir un enlace directo. */
function syncUrl() {
  const q = new URLSearchParams({ view: state.view, lang: state.lang, date: state.date });
  if (state.venue) q.set('venue', state.venue.id);
  history.replaceState(null, '', `?${q}`);
}

function toast(msg, isError) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `show${isError ? ' err' : ''}`;
  setTimeout(() => { t.className = ''; }, 2600);
}
const t = (k, fallback) => state.messages[k] ?? fallback ?? k;

function applyLanguage() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.dir ?? 'ltr';
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n, el.textContent);
  }
}

async function boot() {
  state.boot = await api('/api/bootstrap');
  $('#venue').innerHTML = state.boot.venues
    .map((v) => `<option value="${v.id}">${v.name} — ${v.regionName} (${v.currency})</option>`).join('');
  $('#lang').innerHTML = state.boot.languages.map((l) => `<option value="${l}">${l}</option>`).join('');
  $('#lang').value = state.lang;
  state.venue = state.boot.venues.find((v) => v.id === params.get('venue')) ?? state.boot.venues[0];
  $('#venue').value = state.venue.id;
  $('#date').value = state.date;
  await setLanguage(state.lang);
  for (const tab of document.querySelectorAll('.tab')) {
    tab.setAttribute('aria-selected', String(tab.dataset.view === state.view));
  }
  for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== state.view;

  $('#venue').onchange = (e) => {
    state.venue = state.boot.venues.find((v) => v.id === e.target.value);
    render();
  };
  $('#date').onchange = (e) => { state.date = e.target.value; render(); };
  $('#lang').onchange = (e) => setLanguage(e.target.value).then(render);
  for (const tab of document.querySelectorAll('.tab')) {
    tab.onclick = () => {
      state.view = tab.dataset.view;
      for (const x of document.querySelectorAll('.tab')) x.setAttribute('aria-selected', String(x === tab));
      for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== state.view;
      render();
    };
  }
  render();
}

async function setLanguage(lang) {
  const r = await api(`/api/i18n?lang=${lang}`);
  state.lang = lang; state.messages = r.messages; state.dir = r.dir;
  applyLanguage();
}

function renderContext() {
  const v = state.venue;
  $('#ctx').innerHTML = [
    `${v.regionCode} · ${v.currency}`,
    v.taxLabel,
    v.taxMode === 'inclusive' ? t('msg.taxIncluded') : v.taxMode === 'exclusive' ? t('msg.taxAdded') : '—',
    v.timezone,
    `plan ${v.coaPack}`,
    `ejercicio: mes ${v.fiscalStart}`,
  ].map((x) => `<b>${x}</b>`).join('');
}

async function render() {
  renderContext();
  syncUrl();
  if (state.view === 'agenda') return renderAgenda();
  if (state.view === 'finance') return renderFinance();
  return renderCapacity();
}

// ---------- agenda ----------
async function renderAgenda() {
  const a = await api(`/api/agenda?venue=${state.venue.id}&date=${state.date}&locale=${state.lang}`);
  $('#agenda').innerHTML = `
    <div class="grid"><table><tbody>${a.courts.map((c) => `
      <tr>
        <td class="courtname">${c.name}<br><span class="muted">${c.sport} · ${c.slotMinutes}′</span></td>
        <td><div class="slotrow">${c.slots.map((s) => slotButton(c, s)).join('')}</div></td>
      </tr>`).join('')}</tbody></table></div>`;
  for (const el of document.querySelectorAll('#agenda .slot')) {
    el.onclick = () => (el.dataset.booking ? bookingDialog(el.dataset) : bookDialog(el.dataset));
  }
}

function slotButton(court, s) {
  const label = s.status === 'free' ? s.display.text : t(`booking.${s.status}`, s.status);
  return `<button class="slot ${s.status}" data-court="${court.id}" data-start="${s.startUtc}"
     data-booking="${s.bookingId ?? ''}" data-label="${s.label}" data-name="${court.name}"
     data-gross="${(s.gross ?? s.display).minor}" data-grosstext="${(s.gross ?? s.display).text}"
     data-net="${s.net?.text ?? ''}" data-tax="${s.tax?.text ?? ''}"
     data-paid="${s.paid?.text ?? ''}" data-customer="${s.customer ?? ''}">
     <span class="t">${s.label}</span><br><span class="p">${label}</span></button>`;
}

function dialog(title, bodyHtml, actions) {
  $('#dlgTitle').textContent = title;
  $('#dlgBody').innerHTML = bodyHtml;
  $('#dlgActions').innerHTML = actions.map((a, i) =>
    `<button class="act ${a.kind ?? ''}" value="${i}">${a.label}</button>`).join('');
  const dlg = $('#dlg');
  dlg.onclose = async () => {
    const chosen = actions[Number(dlg.returnValue)];
    if (!chosen?.run) return;
    try { await chosen.run(); toast(chosen.done ?? 'Listo'); await render(); }
    catch (e) { toast(e.message, true); }
  };
  dlg.showModal();
}

function bookDialog(d) {
  const methods = state.boot.paymentMethods
    .map((p) => `<option value="${p.id}">${p.name}</option>`).join('');
  dialog(`${t('booking.new')} — ${d.name} ${d.label}`, `
    <div class="row"><span>${t('label.price')}</span><b>${d.grosstext}</b></div>
    ${d.net ? `<div class="row"><span>${t('money.net')}</span><b>${d.net}</b></div>
    <div class="row"><span>${t('money.tax')}</span><b>${d.tax}</b></div>` : ''}
    <label>${t('action.pay')}
      <select id="payShare">
        <option value="0">—</option>
        <option value="50">50 %</option>
        <option value="100" selected>100 %</option>
      </select></label>
    <label>${t('label.customer')}<select id="method">${methods}</select></label>`,
    [{ label: t('action.cancel'), kind: 'ghost' },
     { label: t('booking.new'), done: 'Reserva creada', run: async () => {
        const share = Number($('#payShare').value);
        await post('/api/bookings', {
          venueId: state.venue.id, courtId: d.court, startUtc: Number(d.start),
          payMinor: Math.round((Number(d.gross) * share) / 100),
          paymentMethod: $('#method').value,
        });
      } }]);
}

function bookingDialog(d) {
  dialog(`${d.name} ${d.label}`, `
    <div class="row"><span>${t('label.customer')}</span><b>${d.customer || '—'}</b></div>
    <div class="row"><span>${t('money.gross')}</span><b>${d.grosstext}</b></div>
    <div class="row"><span>${t('action.pay')}</span><b>${d.paid}</b></div>`,
    [{ label: t('action.cancel'), kind: 'ghost' },
     { label: t('booking.noshow'), kind: 'warn', done: 'Marcada como no-show', run: () =>
        post('/api/bookings/noshow', { venueId: state.venue.id, bookingId: d.booking }) },
     { label: t('action.play'), done: 'Turno jugado: ingreso devengado', run: () =>
        post('/api/bookings/play', { venueId: state.venue.id, bookingId: d.booking }) }]);
}

// ---------- finanzas ----------
async function renderFinance() {
  const f = await api(`/api/finance?venue=${state.venue.id}&locale=${state.lang}`);
  const bs = f.balanceSheet;
  const rows = (lines) => lines.map((l) =>
    `<tr><td><span class="code">${l.code}</span> ${l.name}</td><td class="num">${l.amount.text}</td></tr>`).join('');
  $('#finance').innerHTML = `
    <div class="cards">
      <div class="card"><div class="k">${t('report.assets')}</div><div class="v">${bs.assets.total.text}</div></div>
      <div class="card"><div class="k">${t('report.liabilities')}</div><div class="v">${bs.liabilities.total.text}</div></div>
      <div class="card"><div class="k">${t('report.equity')}</div><div class="v">${bs.equity.total.text}</div></div>
      <div class="card ${bs.balanced ? 'ok' : 'bad'}">
        <div class="k">${bs.balanced ? t('msg.balanced') : t('msg.unbalanced')}</div>
        <div class="v">${bs.difference.text}</div>
        <div class="s">Activo − (Pasivo + Patrimonio) · plan ${f.coaPack}</div></div>
    </div>
    <div class="cols">
      <div class="panel"><h3>${t('report.assets')}</h3><table><tbody>${rows(bs.assets.lines)}
        <tr class="total"><td>${t('report.assets')}</td><td class="num">${bs.assets.total.text}</td></tr></tbody></table></div>
      <div class="panel"><h3>${t('report.liabilities')} + ${t('report.equity')}</h3><table><tbody>
        ${rows(bs.liabilities.lines)}${rows(bs.equity.lines)}
        <tr class="total"><td>${t('report.liabilities')} + ${t('report.equity')}</td>
          <td class="num">${bs.liabilities.total.text} + ${bs.equity.total.text}</td></tr></tbody></table></div>
      <div class="panel"><h3>${t('report.income')}</h3><table><tbody>
        ${rows(f.income.revenue)}
        <tr class="total"><td>${t('report.revenue')}</td><td class="num">${f.income.totalRevenue.text}</td></tr>
        ${rows(f.income.expenses)}
        <tr class="total"><td>${t('report.expenses')}</td><td class="num">${f.income.totalExpenses.text}</td></tr>
        <tr class="total"><td>${t('report.result')}</td><td class="num">${f.income.result.text}</td></tr>
      </tbody></table></div>
      <div class="panel"><h3>Activos fijos y depreciacion</h3><table>
        <thead><tr><th>Activo</th><th class="num">Costo</th><th class="num">Acumulada</th><th class="num">Valor libro</th></tr></thead>
        <tbody>${f.assets.map((a) => `<tr><td>${a.name}<br><span class="muted">${a.elapsed}/${a.life} meses</span></td>
          <td class="num">${a.cost.text}</td><td class="num">${a.accumulated.text}</td>
          <td class="num">${a.bookValue.text}</td></tr>`).join('')}</tbody></table></div>
    </div>`;
}

// ---------- capacidad ----------
async function renderCapacity() {
  const to = state.date;
  const from = new Date(new Date(to).getTime() - 83 * 86400000).toISOString().slice(0, 10);
  const c = await api(`/api/capacity?venue=${state.venue.id}&from=${from}&to=${to}&locale=${state.lang}`);
  const pct = (x) => `${(x * 100).toFixed(1)} %`;
  const max = Math.max(1, ...Object.values(c.heatmap).map((x) => x.bookings));
  const days = [1, 2, 3, 4, 5, 6, 7];
  const dayName = (d) => new Intl.DateTimeFormat(state.lang, { weekday: 'short' })
    .format(new Date(Date.UTC(2024, 0, 1 + ((d - 1) % 7))));
  const hours = Array.from({ length: 16 }, (_, i) => i + 8);
  $('#capacity').innerHTML = `
    <div class="cards">
      <div class="card"><div class="k">${t('kpi.occupancy')}</div><div class="v">${pct(c.occupancy)}</div>
        <div class="s">${c.soldHours.toFixed(0)} / ${c.availableHours.toFixed(0)} h</div></div>
      <div class="card"><div class="k">${t('kpi.revpach')}</div><div class="v">${c.revpach.text}</div>
        <div class="s">por hora-cancha disponible</div></div>
      <div class="card"><div class="k">${t('report.revenue')}</div><div class="v">${c.revenue.text}</div>
        <div class="s">${from} → ${to}</div></div>
      <div class="card bad"><div class="k">Horas ociosas</div><div class="v">${c.idleHours.toFixed(0)} h</div>
        <div class="s">capacidad que se perdio</div></div>
    </div>
    <div class="cols">
      <div class="panel"><h3>Por cancha</h3><table>
        <thead><tr><th>${t('label.court')}</th><th class="num">${t('kpi.occupancy')}</th>
          <th class="num">${t('kpi.sold')}</th><th class="num">RevPACH</th></tr></thead>
        <tbody>${c.courts.map((x) => `<tr><td>${x.name}</td><td class="num">${pct(x.occupancy)}</td>
          <td class="num">${x.soldHours.toFixed(0)} h</td><td class="num">${x.revpach.text}</td></tr>`).join('')}
        </tbody></table></div>
      <div class="panel"><h3>Mapa de calor — donde esta el hueco</h3>
        <div style="padding:12px">
          <div class="heat">
            <div class="lbl"></div>${hours.map((h) => `<div class="lbl" style="text-align:center">${h}</div>`).join('')}
            ${days.map((d) => `<div class="lbl">${dayName(d)}</div>` + hours.map((h) => {
              const cell = c.heatmap[`${d}:${h}`];
              const v = cell ? cell.bookings / max : 0;
              return `<div title="${cell?.bookings ?? 0}" style="background:color-mix(in srgb, var(--accent) ${Math.round(v * 85)}%, var(--surface2))"></div>`;
            }).join('')).join('')}
          </div>
        </div></div>
    </div>`;
}

boot().catch((e) => toast(e.message, true));
