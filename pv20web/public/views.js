// View registry + list/table pages
import { t, tl, getLang } from './i18n.js';
import { S, esc, fmt, fmtTime, fmtDate, ageMin, ageText, bkk, sv, quality, sigLabel, BY_ID, SIGNALS, sevClass, statusColor,
         chart, timeAxis, PALETTE, C, toast, adminCall, requireAdmin, openTrend } from './core.js';
import { sldView } from './sld.js';
import { forecastView, maintView, taskTable } from './fcmaint.js';
import { thermalView, panelMapHtml } from './thermalview.js';
import { DEFAULT_CONFIG } from './signals.js';

const refreshNow = () => document.dispatchEvent(new CustomEvent('pv20-refresh'));
const empty = cols => `<tr><td colspan="${cols}" class="muted center">${t('no_rows')}</td></tr>`;

// =====================================================================
const stringsView = {
  title: 'nav_strings', icon: '▦',
  render(root) {
    root.innerHTML = `<div class="str-cards" id="sc"></div>
      <div class="grid2"><div class="card"><h3>${t('nav_strings')} — I (24 ${t('h')})</h3><div class="chart-box"><canvas id="ci"></canvas></div></div>
      <div class="card"><h3>${t('nav_strings')} — V (24 ${t('h')})</h3><div class="chart-box"><canvas id="cv"></canvas></div></div></div>`;
    this.update(); this.charts(root);
  },
  async charts(root) {
    const to = Date.now(), from = to - 864e5, ids = [1, 2, 3, 4].flatMap(n => [`pv${n}_i`, `pv${n}_v`]);
    const h = await S.src.history(ids, from, to);
    for (const [cid, k] of [['#ci', 'i'], ['#cv', 'v']]) chart(root.querySelector(cid), { type: 'line', data: { datasets: [1, 2, 3, 4].map(n => ({
      label: `PV${n}`, data: (h[`pv${n}_${k}`] || []).map(([x, y]) => ({ x, y })), borderColor: PALETTE[n - 1], pointRadius: 0, borderWidth: 1.4 })) },
      options: { parsing: false, scales: { x: timeAxis(), y: { title: { display: true, text: k === 'i' ? 'A' : 'V' } } } } });
  },
  update() {
    const el = document.getElementById('sc'); if (!el) return;
    const cur = [1, 2, 3, 4].map(n => sv(`pv${n}_i`)), s = [...cur].sort((a, b) => a - b), med = (s[1] + s[2]) / 2;
    const lim = S.data.config.alarms.string_dev_pct, P = S.data.config.plant;
    el.innerHTML = [1, 2, 3, 4].map(n => {
      const v = sv(`pv${n}_v`), i = sv(`pv${n}_i`), dev = med >= S.data.config.alarms.string_min_current_a ? (i - med) / med * 100 : null;
      const ana = S.ana[`mt.str${n}_dev_pct`], cls = dev === null ? '' : Math.abs(dev) > lim ? 'bad' : Math.abs(dev) > 5 ? 'warn' : 'ok';
      return `<div class="card strc ${cls}" data-n="${n}"><h3>PV${n} <small>${P.panels_per_string}×${P.panel_w} W</small></h3>
        <div class="big3"><div><b>${fmt(v, 1)}</b> V</div><div><b>${fmt(i, 2)}</b> A</div><div><b>${v !== null && i !== null ? fmt(v * i / 1000, 2) : '—'}</b> kW</div></div>
        <div class="devbar"><i style="left:50%;width:${Math.min(50, Math.abs(dev || 0) / (lim * 2) * 50)}%;${(dev || 0) < 0 ? 'transform:translateX(-100%)' : ''}"></i>
          <span class="lim l" style="left:25%"></span><span class="lim r" style="left:75%"></span></div>
        <p>${t('deviation')}: <b class="${cls}">${dev === null ? '—' : `${dev >= 0 ? '+' : ''}${fmt(dev, 1)} %`}</b> · analytics 7 d: ${ana === undefined ? '—' : fmt(ana, 1) + ' %'}
        <span class="q-${quality(`pv${n}_i`)}"></span></p></div>`;
    }).join('');
    el.querySelectorAll('.strc').forEach(c => c.onclick = () => openTrend([`pv${c.dataset.n}_v`, `pv${c.dataset.n}_i`]));
  },
};

const panelsView = {
  title: 'nav_panels', icon: '▤',
  render(root) {
    const P = S.data.config.plant, devs = S.data.config.thermal.devices || {};
    root.innerHTML = `<div class="card"><h3>${t('panel_map')}</h3><div id="pm"></div>
      <p class="muted small">${Object.entries(devs).map(([d, c]) => `${esc(d)} → PV${c.string} ${t('panel')} ${c.panel_from}–${c.panel_to}`).join(' · ') || t('unmapped_cam')}</p>
      <p class="muted small">${P.strings} × ${P.panels_per_string} × ${P.panel_w} W = ${P.kwp} kWp · MPPT1 = PV${P.mppt_pairs[0].join('+PV')} · MPPT2 = PV${P.mppt_pairs[1].join('+PV')}</p></div>`;
    this.update();
  },
  update() { const e = document.getElementById('pm'); if (e) e.innerHTML = panelMapHtml(); },
};

// =====================================================================
const alarmsView = {
  title: 'nav_alarms', icon: '⚠', mode: 'active',
  render(root) {
    root.innerHTML = `<div class="toolbar"><div class="seg"><button data-m="active">${t('show_active')}</button><button data-m="all">${t('show_all')}</button></div>
      <button id="ackAll" class="primary">${t('ack_all')}</button></div><div class="card"><div class="tbl-wrap" id="at"></div></div>`;
    root.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { this.mode = b.dataset.m; this.update(); });
    root.querySelector('#ackAll').onclick = () => this.ack({ all: true });
    this.update();
  },
  async ack(p) {
    if (!requireAdmin()) return;
    try { const r = await adminCall('ack', p); toast(`${t('acked')}: ${r.acked ?? ''}`, 'ok'); refreshNow(); } catch (e) { toast(e.message, 'bad'); }
  },
  update() {
    const el = document.getElementById('at'); if (!el) return;
    document.querySelectorAll('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === this.mode));
    const rows = S.data.alarms.filter(a => this.mode === 'all' || a.active);
    el.innerHTML = `<table class="tbl alarms"><thead><tr><th>${t('time')}</th><th>${t('object')}</th><th>${t('text')}</th><th>${t('value')}</th>
      <th>${t('limit')}</th><th>${t('severity')}</th><th>${t('status')}</th><th>${t('ack')}</th></tr></thead><tbody>
      ${rows.map(a => `<tr class="${a.active ? 'sev-' + sevClass(a.severity) : 'cleared'} ${a.active && !a.acked_at ? 'unack' : ''}">
        <td>${fmtTime(a.raised_at)}</td><td>${esc(a.object)}</td><td>${esc(tl(a, 'text'))}</td><td>${a.value ?? ''}</td><td>${esc(a.limit_txt || '')}</td>
        <td><span class="pill ${sevClass(a.severity)}">${t('sev_' + Math.min(2, a.severity))}</span></td>
        <td>${a.active ? t('active') : `${t('cleared')} ${fmtTime(a.cleared_at)}`}</td>
        <td>${a.acked_at ? `<span class="muted small">✔ ${esc(a.acked_by || '')} ${fmtTime(a.acked_at, false)}</span>` : `<button class="ack" data-id="${a.id}">${t('ack')}</button>`}</td></tr>`).join('') || empty(8)}
      </tbody></table>`;
    el.querySelectorAll('button.ack').forEach(b => b.onclick = () => this.ack({ id: +b.dataset.id }));
  },
};

const eventsView = {
  title: 'nav_events', icon: '☰', f: { state: '', q: '' },
  render(root) {
    root.innerHTML = `<div class="toolbar"><select id="es"><option value="">${t('all')}</option>${['ALARM', 'WARNING', 'NORMAL', 'ACK', 'INFO'].map(s =>
      `<option ${this.f.state === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <input id="eq" type="search" placeholder="${t('search')}" value="${esc(this.f.q)}"><span class="muted small" id="en"></span></div>
      <div class="card"><div class="tbl-wrap" id="et"></div></div>`;
    root.querySelector('#es').onchange = e => { this.f.state = e.target.value; this.update(); };
    root.querySelector('#eq').oninput = e => { this.f.q = e.target.value.toLowerCase(); this.update(); };
    this.update();
  },
  update() {
    const el = document.getElementById('et'); if (!el) return;
    const rows = S.data.events.filter(e => (!this.f.state || e.state === this.f.state) &&
      (!this.f.q || `${e.object} ${e.message_th} ${e.message_en} ${e.user_name || ''}`.toLowerCase().includes(this.f.q)));
    document.getElementById('en').textContent = `${rows.length} / ${S.data.events.length}`;
    el.innerHTML = `<table class="tbl"><thead><tr><th>${t('time')}</th><th>${t('object')}</th><th>${t('status')}</th><th>${t('message')}</th><th>${t('user')}</th></tr></thead>
      <tbody>${rows.map(e => `<tr><td>${fmtTime(e.ts)}</td><td>${esc(e.object)}</td><td><span class="st st-${e.state}">${e.state}</span></td>
      <td>${esc(tl(e, 'message'))}</td><td>${esc(e.user_name || '')}</td></tr>`).join('') || empty(5)}</tbody></table>`;
  },
};

// =====================================================================
const historyView = {
  title: 'nav_history', icon: '📈',
  sel: JSON.parse(localStorage.getItem('pv20.hist.sel') || '["ac_kw","exp_kw","plant_day_kwh"]'), hours: 24, last: null,
  render(root) {
    const hs = SIGNALS.filter(s => s.hist), groups = [...new Set(hs.map(s => s.g))];
    const nowL = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 16);
    root.innerHTML = `<div class="hist-grid"><div class="card sigpick"><h3>${t('select_signals')}</h3>
      <div class="row"><button id="hc">${t('clear')}</button></div>
      ${groups.map(g => `<div class="sg"><b>${g.toUpperCase()}</b>${hs.filter(s => s.g === g).map(s => `<label><input type="checkbox" value="${s.id}"
        ${this.sel.includes(s.id) ? 'checked' : ''}> ${esc(tl(s))} <small>${esc(s.unit)}</small></label>`).join('')}</div>`).join('')}</div>
      <div class="card"><div class="toolbar"><div class="seg">${[6, 24, 72, 168, 720].map(h => `<button data-h="${h}" class="${h === this.hours ? 'on' : ''}">${h < 48 ? h + ' ' + t('h') : h / 24 + ' ' + t('d')}</button>`).join('')}</div>
        <label class="inline">${t('from')} <input type="datetime-local" id="hf" value="${new Date(Date.now() + 7 * 36e5 - this.hours * 36e5).toISOString().slice(0, 16)}"></label>
        <label class="inline">${t('to')} <input type="datetime-local" id="ht" value="${nowL}"></label>
        <button id="ha" class="primary">${t('apply')}</button><button id="hx">${t('export_csv')}</button><span id="hn" class="muted small"></span></div>
        <div class="chart-box xtall"><canvas id="hcv"></canvas></div></div></div>`;
    root.querySelectorAll('.sigpick input').forEach(c => c.onchange = () => { this.sel = [...root.querySelectorAll('.sigpick input:checked')].map(x => x.value); this.draw(); });
    root.querySelector('#hc').onclick = () => { root.querySelectorAll('.sigpick input').forEach(c => { c.checked = false; }); this.sel = []; this.draw(); };
    root.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { this.hours = +b.dataset.h; this.range = null; this.render(root); });
    const loc = s => new Date(s + ':00+07:00').getTime();
    root.querySelector('#ha').onclick = () => { this.range = [loc(root.querySelector('#hf').value), loc(root.querySelector('#ht').value)]; this.draw(); };
    root.querySelector('#hx').onclick = () => this.csv();
    this.root = root; this.draw();
  },
  async draw() {
    localStorage.setItem('pv20.hist.sel', JSON.stringify(this.sel));
    const [from, to] = this.range || [Date.now() - this.hours * 36e5, Date.now()];
    const n = this.root.querySelector('#hn'); n.textContent = t('loading');
    const data = await S.src.history(this.sel, from, to); this.last = data;
    const units = [...new Set(this.sel.map(id => BY_ID[id].unit))];
    const scales = { x: timeAxis({ min: from, max: to }) };
    units.forEach((u, i) => { scales[`y${i}`] = { position: i % 2 ? 'right' : 'left', title: { display: true, text: u || '—' }, grid: { display: i === 0 } }; });
    chart(this.root.querySelector('#hcv'), { type: 'line', data: { datasets: this.sel.map((id, i) => ({
      label: `${sigLabel(id)} [${BY_ID[id].unit}]`, data: (data[id] || []).map(([x, y]) => ({ x, y })), yAxisID: `y${units.indexOf(BY_ID[id].unit)}`,
      borderColor: PALETTE[i % PALETTE.length], pointRadius: 0, borderWidth: 1.4, spanGaps: 15 * 60e3 })) },
      options: { parsing: false, scales, plugins: { decimation: { enabled: true, algorithm: 'min-max' } } } });
    n.textContent = `${this.sel.length} ${t('signals')} · ${Object.values(data).reduce((s, a) => s + a.length, 0)} ${t('points')}`;
  },
  csv() {
    if (!this.last) return;
    const ts = [...new Set(Object.values(this.last).flatMap(a => a.map(r => r[0])))].sort((a, b) => a - b);
    const idx = Object.fromEntries(Object.entries(this.last).map(([k, a]) => [k, new Map(a)]));
    const head = ['time_bkk', ...this.sel.map(id => `${id}[${BY_ID[id].unit}]`)];
    const lines = [head.join(','), ...ts.map(x => [new Date(x + 7 * 36e5).toISOString().slice(0, 19).replace('T', ' '), ...this.sel.map(id => idx[id]?.get(x) ?? '')].join(','))];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
    a.download = `pv20_history_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  },
};

// =====================================================================
/** generic one-level summary of a status JSON whose exact format is not fixed */
function summarize(o) {
  const flat = [];
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === 'object') for (const [k2, v2] of Object.entries(v)) { if (typeof v2 !== 'object') flat.push(`${k}.${k2}: ${v2}`); }
    else flat.push(`${k}: ${v}`);
  }
  return esc(flat.slice(0, 8).join(' · '));
}
function lamp(cls, title, body, sub = '') {
  return `<div class="card sys ${cls}"><div class="sys-h"><i></i><b>${esc(title)}</b></div><div class="sys-b">${body}</div>${sub ? `<div class="sys-s">${sub}</div>` : ''}</div>`;
}
const systemView = {
  title: 'nav_system', icon: '⚙',
  render(root) { root.innerHTML = '<div class="sys-grid" id="sg"></div><div class="card" id="sgt"></div>'; this.update(); },
  update() {
    const el = document.getElementById('sg'); if (!el) return;
    const st = S.status, A = S.data.config.alarms;
    const age = c => ageMin(st[c]?.updated_at);
    const up = st.uploader, fa = st['file:all_tags']?.data, fan = st['file:analytics']?.data, hb = st.heartbeat?.data || {};
    const wx = st.wx_status?.data, wd = st.watchdog?.data, mm = st.model_monitor?.data;
    const hbBad = Object.values(hb).some(v => v.fails_in_row > 0 || v.last_rc);
    const hourlyAge = ageMin(bkk(hb.hourly?.last_ok));
    const cams = Object.entries(st).filter(([k]) => k.startsWith('thermal:'));
    const sens = S.sig.sens_status?.value;
    el.innerHTML = [
      lamp(S.demo ? 'warn' : 'ok', t('cloud'), S.demo ? t('demo_note') : `Supabase ✓ · ${fmtTime(S.loadedAt?.toISOString())}`),
      lamp(!up ? 'na' : age('uploader') > A.link_lost_min ? 'bad' : 'ok', t('uploader'), up ? `${t('last_seen')}: ${fmtTime(up.updated_at)} (${ageText(up.updated_at)})<br>
        host: ${esc(up.data.host || '—')} · v${esc(up.data.version || '?')} · errors: ${up.data.errors ?? 0}` : t('link_unknown')),
      lamp(!fa ? 'na' : ageMin(fa.file_ts) > A.stale_min ? 'bad' : sv('data_valid') === 0 ? 'warn' : 'ok', t('collector'),
        fa ? `all_tags.csv: ${fmtTime(fa.file_ts)} (${ageText(fa.file_ts)})<br>${fa.rows} tags · data_valid = ${sv('data_valid') ?? '—'}` : '—'),
      lamp(!hb.hourly ? 'na' : hbBad || hourlyAge > 130 ? 'bad' : 'ok', t('analytics_hb'), hb.hourly ? `hourly: ${fmtTime(bkk(hb.hourly.last_ok))} (${ageText(bkk(hb.hourly.last_ok))})<br>
        analytics_tags.csv: ${fan ? ageText(fan.file_ts) : '—'} · ana.stale = ${S.ana['ana.stale'] ?? '—'}` : '—'),
      lamp(!wd ? 'na' : wd.ok === false || wd.status === 'fail' || wd.alarm ? 'bad' : 'ok', t('watchdog'), wd ? `${summarize(wd)}<br><span class="muted">${t('last_seen')}: ${ageText(st.watchdog.updated_at)}</span>` : '—'),
      lamp(!wx ? 'na' : ageMin(bkk(wx.last_run)) > 180 ? 'warn' : 'ok', t('wx_collector'), wx ? `${esc(wx.provider || '')} · ${t('last_seen')}: ${fmtTime(bkk(wx.last_run))}
        (${ageText(bkk(wx.last_run))})` : '—', wx && ageMin(bkk(wx.last_run)) > 180 ? (getLang() === 'th' ? 'ตรวจ task PV20_Weather_Collector' : 'Check task PV20_Weather_Collector') : ''),
      lamp(!mm ? 'na' : mm.drift ? 'warn' : 'ok', t('model_monitor'), mm ? `${mm.drift ? 'DRIFT' : 'OK'} · MAE ratio ${fmt(mm.mae_ratio, 2)} · bias ${fmt(mm.bias_pct, 1)} %` : '—'),
      lamp(sens === undefined || sens === 3 ? 'na' : sens >= 2 ? 'bad' : sens === 1 ? 'warn' : 'ok', t('esp32_wx'),
        sens === undefined || sens === 3 ? t('not_installed') : `sens.status = ${sens} · ${ageText(S.sig.sens_status?.ts)}`),
      ...(cams.length ? cams.map(([k, v]) => lamp(ageMin(v.data.last_frame) > 26 * 60 ? 'warn' : sevClass(v.data.severity), `${t('cameras')} ${k.slice(8)}`,
        `${t('last_seen')}: ${fmtTime(v.data.last_frame)} (${ageText(v.data.last_frame)})<br>Tmax ${fmt(v.data.tmax, 1)} °C · ΔT ${fmt(v.data.max_dt, 1)} K · ${esc(v.data.via || '')}
        ${v.data.rssi ? ` · RSSI ${v.data.rssi} dBm` : ''}`)) : [lamp('na', t('cameras'), t('no_frames'))]),
    ].join('');
    document.getElementById('sgt').innerHTML = `<h3>${t('tasks')}</h3>${taskTable(hb)}`;
  },
};

// =====================================================================
const signalsView = {
  title: 'nav_signals', icon: '≡', q: '',
  render(root) {
    root.innerHTML = `<div class="toolbar"><input type="search" id="sq" placeholder="${t('search')}" value="${esc(this.q)}"></div>
      <div class="grid2"><div class="card span2"><h3>${t('mapped')}</h3><div class="tbl-wrap" id="s1"></div></div>
      <div class="card"><h3>${t('unmapped')}</h3><div class="tbl-wrap scroll" id="s2"></div></div>
      <div class="card"><h3>${t('analytics_tags')}</h3><div class="tbl-wrap scroll" id="s3"></div></div></div>`;
    root.querySelector('#sq').oninput = e => { this.q = e.target.value.toLowerCase(); this.update(); };
    this.update();
  },
  update() {
    const e1 = document.getElementById('s1'); if (!e1) return;
    const m = x => !this.q || JSON.stringify(x).toLowerCase().includes(this.q);
    e1.innerHTML = `<table class="tbl click"><thead><tr><th>${t('signal')}</th><th>${t('text')}</th><th>${t('value')}</th><th>${t('unit')}</th><th>${t('tag')}</th>
      <th>${t('time')}</th><th>Q</th><th>hist</th></tr></thead><tbody>${SIGNALS.filter(s => m([s.id, s.th, s.en, S.sig[s.id]?.tag])).map(s => { const r = S.sig[s.id], q = quality(s.id);
      return `<tr data-id="${s.id}" class="${r ? '' : 'dim'}"><td><code>${s.id}</code></td><td>${esc(tl(s))}</td><td class="num">${r ? fmt(r.value, s.dp) : '—'}</td>
      <td>${esc(s.unit)}</td><td><code>${r ? esc(r.tag) : `<span class="muted">${t('not_received')}</span>`}</code></td><td>${r ? fmtTime(r.ts) : ''}</td>
      <td><span class="q q-${q}">${q === 'none' ? '' : q}</span></td><td>${s.hist ? '✓' : ''}</td></tr>`; }).join('')}</tbody></table>`;
    e1.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => BY_ID[tr.dataset.id].hist && openTrend([tr.dataset.id]));
    const un = S.data.tags.filter(r => !r.signal && r.src !== 'analytics' && m(r));
    document.getElementById('s2').innerHTML = `<table class="tbl"><thead><tr><th>${t('tag')}</th><th>${t('value')}</th><th>${t('unit')}</th><th>${t('source')}</th></tr></thead>
      <tbody>${un.map(r => `<tr><td><code>${esc(r.tag)}</code></td><td class="num">${r.value ?? '—'}</td><td>${esc(r.unit || '')}</td><td>${esc(r.src)}</td></tr>`).join('') || empty(4)}</tbody></table>`;
    const an = Object.entries(S.ana).filter(([k, v]) => m([k, v])).sort();
    document.getElementById('s3').innerHTML = `<table class="tbl"><thead><tr><th>${t('tag')}</th><th>${t('value')}</th></tr></thead>
      <tbody>${an.map(([k, v]) => `<tr><td><code>${esc(k)}</code></td><td class="num">${v ?? '—'}</td></tr>`).join('') || empty(2)}</tbody></table>`;
  },
};

// =====================================================================
const NUM_FIELDS = [['stale_min', 'min'], ['link_lost_min', 'min'], ['persist_samples', '×5 min'], ['string_dev_pct', '%'], ['string_min_current_a', 'A'],
  ['inv_temp_warn', '°C'], ['inv_temp_alarm', '°C'], ['v_nom', 'V'], ['v_tol_pct', '%'], ['hz_min', 'Hz'], ['hz_max', 'Hz'], ['hotspot_dt_warn', 'K'], ['hotspot_dt_alarm', 'K']];
const settingsView = {
  title: 'nav_settings', icon: '✎',
  render(root) {
    const c = S.data.config, A = c.alarms;
    root.innerHTML = `<div class="grid2"><div class="card"><h3>${t('thresholds')}</h3><form id="fa" class="form grid-form">
      ${NUM_FIELDS.map(([k, u]) => `<label><span>${k}</span><input type="number" step="any" name="${k}" value="${A[k]}"><small>${u}</small></label>`).join('')}
      <label class="chk"><input type="checkbox" name="analytics_status" ${A.analytics_status ? 'checked' : ''}> analytics_status (mt.*_status → alarm)</label></form></div>
      <div class="card"><h3>${t('thermal_cfg')}</h3><form class="form"><label>hotspot_min_dt (K)<input type="number" step="any" id="hmd" value="${c.thermal.hotspot_min_dt}"></label>
      <label>keep_days<input type="number" id="kd" value="${c.thermal.keep_days}"></label>
      <label>devices (JSON)<textarea id="tdev" rows="7" spellcheck="false">${esc(JSON.stringify(c.thermal.devices, null, 2))}</textarea></label></form>
      <h3>${t('json_cfg')}</h3><textarea id="full" rows="10" spellcheck="false" readonly>${esc(JSON.stringify(c, null, 2))}</textarea></div></div>
      <div class="toolbar"><button id="sv" class="primary">${t('save')}</button><button id="rs">Default</button>
      <span class="muted small">${S.admin ? `${t('admin')}: ${esc(S.admin.user)}` : t('need_admin')} ${S.demo ? t('demo_local') : ''}</span></div>`;
    root.querySelector('#rs').onclick = () => this.save(JSON.parse(JSON.stringify(DEFAULT_CONFIG)));
    root.querySelector('#sv').onclick = () => {
      const f = root.querySelector('#fa'), alarms = {};
      for (const [k] of NUM_FIELDS) alarms[k] = Number(f[k].value);
      alarms.analytics_status = f.analytics_status.checked;
      let devices;
      try { devices = JSON.parse(root.querySelector('#tdev').value); } catch (e) { return toast(`devices JSON: ${e.message}`, 'bad'); }
      this.save({ ...S.data.config, alarms, thermal: { hotspot_min_dt: Number(root.querySelector('#hmd').value), keep_days: Number(root.querySelector('#kd').value), devices } });
    };
  },
  async save(value) {
    if (!requireAdmin()) return;
    try { await adminCall('settings', { value }); toast(t('saved'), 'ok'); refreshNow(); } catch (e) { toast(e.message, 'bad'); }
  },
};

export const VIEWS = { sld: sldView, strings: stringsView, panels: panelsView, alarms: alarmsView, events: eventsView, history: historyView,
  forecast: forecastView, maint: maintView, thermal: thermalView, system: systemView, signals: signalsView, settings: settingsView };
export const NAV = [
  { title: 'nav_pictures', items: ['sld', 'strings', 'panels'] },
  { title: 'nav_lists', items: ['alarms', 'events', 'history'] },
  { title: 'nav_analysis', items: ['forecast', 'maint', 'thermal'] },
  { title: 'nav_admin', items: ['system', 'signals', 'settings'] },
];
