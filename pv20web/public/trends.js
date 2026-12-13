// History / Trends page — preset list, Day/Week/Month/Year, multi-axis chart, legend, Finder strip,
// live updating + freeze, and an editor to add / save new trend presets.
import { t, tl, getLang } from './i18n.js';
import { S, esc, fmt, chart, PALETTE, C, toast, modal, adminCall, requireAdmin, BY_ID, SIGNALS, timeAxis } from './core.js';
import { BUILTIN_PRESETS, FOLDERS, RANGES, AGGS, RESES, cleanPreset } from './trendspec.js';

const LS_MINE = 'pv20.trends.mine', LS_LAST = 'pv20.trends.last';
const LIVE_MS = 60e3, FINDER_MS = 10 * 60e3;
const AGG_IX = { avg: 1, min: 2, max: 3, sum: 4 };
const GAP = { raw: 20 * 60e3, hour: 3 * 36e5, day: 3 * 864e5 };
const RES_TXT = { raw: 'res_raw', hour: 'res_hour', day: 'res_day' };
const PICKABLE = () => SIGNALS.filter(s => s.hist || s.res);
const GROUP_TXT = { ac: 'AC', dc: 'DC', inv: 'Inverter', plant: 'Plant', wx: 'Weather', aq: 'Air quality', sens: 'Sensors', ana: 'Analytics' };

const loadMine = () => { try { return JSON.parse(localStorage.getItem(LS_MINE) || '[]'); } catch { return []; } };
const saveMine = a => localStorage.setItem(LS_MINE, JSON.stringify(a));
const sigUnit = id => BY_ID[id]?.unit || '';
const seriesLabel = x => `${tl(BY_ID[x.s]) || x.s}${x.agg && x.agg !== 'avg' ? ` (${t('agg_' + x.agg)})` : ''}`;

/** value of one returned point for the wanted aggregate */
function pick(row, res, agg) {
  if (res === 'raw') return row[1];
  const i = AGG_IX[agg || 'avg'];
  return row[i] ?? row[1];
}

export const trendsView = {
  title: 'nav_history', icon: '📈',
  span: null, end: null, follow: true, frozen: false, cur: null, data: null, info: null, finder: null, hidden: new Set(),

  // ------------------------------------------------------------- presets
  presets() {
    const out = BUILTIN_PRESETS.map(p => ({ ...p, kind: 'builtin' }));
    for (const r of this.shared || []) out.push({ id: `s:${r.id}`, dbid: r.id, th: r.name_th, en: r.name_en || r.name_th,
      folder: r.folder, spec: r.spec, kind: 'shared', by: r.created_by });
    for (const m of loadMine()) out.push({ ...m, kind: 'mine' });
    return out;
  },
  find(id) { return this.presets().find(p => p.id === id); },

  // ------------------------------------------------------------- page
  render(root) {
    this.root = root;
    const q = new URLSearchParams((location.hash.split('?')[1]) || '');
    root.innerHTML = `<div class="tr-grid">
      <aside class="card tr-list">
        <div class="tr-list-h"><input id="tq" type="search" placeholder="${esc(t('tr_filter'))}" autocomplete="off">
          <button id="tnew" class="primary">${t('tr_new')}</button></div>
        <div id="tl" class="tr-items"></div>
      </aside>
      <section class="card tr-main" id="tmain">
        <div class="tr-head">
          <h2 id="tt"></h2>
          <div class="tr-tools">
            <div class="seg" id="trng">${Object.keys(RANGES).map(r => `<button data-r="${r}">${t('r_' + r)}</button>`).join('')}</div>
            <div class="seg"><button id="tprev" title="◀">◀</button><button id="tnow">${t('tr_latest')}</button><button id="tnext" title="▶">▶</button></div>
            <button id="tedit">✎ ${t('tr_edit')}</button><button id="tcopy">⧉ ${t('tr_save_as')}</button><button id="tdel">🗑</button>
            <button id="tcsv">⭳ CSV</button><button id="tlink" title="${esc(t('tr_link'))}">🔗</button><button id="tfull" title="${esc(t('tr_full'))}">⛶</button>
            <button id="tfrz"></button><span id="tlive" class="tr-live"></span>
          </div>
        </div>
        <div id="tinfo" class="muted small tr-info"></div>
        <div class="tr-chart"><canvas id="tc"></canvas><div id="tempty" class="tr-empty" hidden>${t('tr_none')}</div></div>
        <details class="tr-sec" open><summary>${t('tr_legend')}</summary><div id="tleg" class="tr-legend"></div></details>
        <details class="tr-sec" open><summary>${t('tr_finder')}</summary><div class="tr-finder"><canvas id="tf"></canvas></div></details>
      </section></div>`;
    const $ = s => root.querySelector(s);
    $('#tq').oninput = () => this.list();
    $('#tnew').onclick = () => this.editor(null);
    $('#trng').onclick = e => { const r = e.target.dataset?.r; if (r) { this.span = RANGES[r]; this.goNow(); } };
    $('#tprev').onclick = () => this.shift(-1);
    $('#tnext').onclick = () => this.shift(1);
    $('#tnow').onclick = () => this.goNow();
    $('#tedit').onclick = () => this.editor(this.cur);
    $('#tcopy').onclick = () => this.editor(this.cur, true);
    $('#tdel').onclick = () => this.remove(this.cur);
    $('#tcsv').onclick = () => this.csv();
    $('#tlink').onclick = () => { navigator.clipboard?.writeText(location.href).then(() => toast(t('tr_copied'), 'ok')); };
    $('#tfull').onclick = () => { $('#tmain').classList.toggle('full'); this.chart?.resize(); this.drawFinder(); };
    $('#tfrz').onclick = () => { this.frozen = !this.frozen; if (!this.frozen && this.follow) this.goNow(); else this.liveBadge(); };
    this.finderEvents($('#tf'));
    this.ro = new ResizeObserver(() => this.drawFinder()); this.ro.observe($('#tf').parentElement);
    this.timer = setInterval(() => this.tick(), LIVE_MS);
    // shared presets (DB) then open the wanted one
    this.list();
    Promise.resolve(S.src.presets ? S.src.presets() : []).catch(() => []).then(rows => {
      this.shared = rows || []; this.list();
      const want = q.get('p') || localStorage.getItem(LS_LAST) || BUILTIN_PRESETS[0].id;
      this.open(this.find(want) || this.presets()[0], { span: q.get('span') ? Number(q.get('span')) : null, end: q.get('end') ? Number(q.get('end')) : null });
    });
  },
  update() { /* this page has its own live timer */ },
  destroy() { clearInterval(this.timer); this.ro?.disconnect(); this.chart?.destroy(); this.chart = null; },

  list() {
    const el = this.root?.querySelector('#tl'); if (!el) return;
    const q = (this.root.querySelector('#tq').value || '').trim().toLowerCase();
    const all = this.presets().filter(p => !q || `${p.th} ${p.en} ${p.spec.series.map(x => `${x.s} ${tl(BY_ID[x.s])}`).join(' ')}`.toLowerCase().includes(q));
    const block = (kind, title) => {
      const ps = all.filter(p => p.kind === kind); if (!ps.length) return '';
      const folders = [...new Set(ps.map(p => p.folder || 'custom'))];
      return `<div class="tr-grp"><b>${esc(title)}</b>${folders.map(f => `<div class="tr-fold">${kind === 'builtin' || folders.length > 1
        ? `<i>${esc((FOLDERS[f] || FOLDERS.custom)[getLang() === 'en' ? 1 : 0])}</i>` : ''}${ps.filter(p => (p.folder || 'custom') === f).map(p =>
        `<a href="#/history?p=${encodeURIComponent(p.id)}" data-id="${esc(p.id)}" class="${p.id === this.cur?.id ? 'on' : ''}">📈 ${esc(tl(p))}</a>`).join('')}</div>`).join('')}</div>`;
    };
    el.innerHTML = block('builtin', t('tr_builtin')) + block('shared', t('tr_shared')) + block('mine', t('tr_mine')) || `<p class="muted">${t('no_rows')}</p>`;
    el.querySelectorAll('a[data-id]').forEach(a => a.onclick = e => { e.preventDefault(); this.open(this.find(a.dataset.id)); });
  },

  open(p, { span = null, end = null } = {}) {
    if (!p) return;
    this.cur = p; this.hidden = new Set(); this.finder = null;
    this.span = span && span > 36e5 ? span : RANGES[p.spec.range] || RANGES.week;
    this.follow = !end; this.end = end || Date.now();
    localStorage.setItem(LS_LAST, p.id);
    const $ = s => this.root.querySelector(s);
    $('#tt').textContent = tl(p);
    $('#tdel').hidden = p.kind === 'builtin'; $('#tedit').hidden = p.kind === 'builtin';
    this.list(); this.load(); this.loadFinder();
  },
  goNow() { this.follow = true; this.end = Date.now(); this.load(); },
  shift(dir) {
    const now = Date.now();
    this.end = Math.min(now, this.end + dir * this.span * 0.5);
    this.follow = now - this.end < 2 * 60e3;
    this.load();
  },
  setUrl() {
    const q = new URLSearchParams({ p: this.cur.id });
    if (!Object.values(RANGES).includes(this.span)) q.set('span', String(Math.round(this.span)));
    if (!this.follow) q.set('end', String(Math.round(this.end)));
    history.replaceState(null, '', `#/history?${q}`);
  },
  tick() {
    if (document.hidden || this.frozen || !this.follow || !this.cur) return;
    this.end = Date.now(); this.load(true);
    if (Date.now() - (this.finderAt || 0) > FINDER_MS) this.loadFinder();
  },
  liveBadge() {
    const b = this.root.querySelector('#tlive'), f = this.root.querySelector('#tfrz');
    const st = this.frozen ? 'frozen' : this.follow ? 'live' : 'past';
    b.className = `tr-live ${st}`; b.innerHTML = `<i></i>${t(st === 'live' ? 'tr_live' : st === 'frozen' ? 'tr_frozen' : 'tr_past')}`;
    f.textContent = this.frozen ? `▶ ${t('tr_resume')}` : `⏸ ${t('tr_freeze')}`;
    this.root.querySelectorAll('#trng button').forEach(x => x.classList.toggle('on', RANGES[x.dataset.r] === this.span));
  },

  // ------------------------------------------------------------- data
  async fetch(series, from, to, forceRes) {
    const groups = {};
    for (const x of series) (groups[forceRes || x.res || 'auto'] ||= new Set()).add(x.s);
    const out = {};
    await Promise.all(Object.entries(groups).map(async ([res, set]) => {
      const r = await S.src.trend([...set], from, to, res);
      for (const [s, v] of Object.entries(r || {})) out[`${s}|${forceRes || res}`] = v;
    }));
    return out;
  },
  async load(quiet = false) {
    const p = this.cur; if (!p) return;
    const seq = (this.seq = (this.seq || 0) + 1);
    const to = this.end, from = to - this.span;
    this.liveBadge(); this.setUrl(); this.drawFinder();
    const info = this.root.querySelector('#tinfo');
    if (!quiet) info.textContent = t('loading');
    let raw;
    try { raw = await this.fetch(p.spec.series, from, to); } catch (e) { info.textContent = `⚠ ${e.message}`; return; }
    if (seq !== this.seq || !this.root.isConnected) return;
    this.data = { from, to, raw };
    this.draw();
  },
  draw() {
    const p = this.cur, { from, to, raw } = this.data;
    const units = [...new Set(p.spec.series.map(x => sigUnit(x.s)))];
    const ds = p.spec.series.map((x, i) => {
      const r = raw[`${x.s}|${x.res || 'auto'}`] || { res: null, data: [] };
      const color = x.color || PALETTE[i % PALETTE.length];
      const pts = (r.data || []).map(row => ({ x: row[0], y: pick(row, r.res, x.agg) })).filter(q => q.y !== null && q.y !== undefined);
      const bar = x.type === 'bar';
      return { label: seriesLabel(x), _s: x, _res: r.res, data: pts, yAxisID: `y${units.indexOf(sigUnit(x.s))}`,
        type: bar ? 'bar' : 'line', borderColor: color, backgroundColor: bar ? color + 'aa' : color,
        borderWidth: bar ? 0 : 1.6, pointRadius: bar ? 0 : pts.length < 150 ? 2.6 : pts.length < 700 ? 1.4 : 0, pointHoverRadius: 4,
        spanGaps: GAP[r.res] || GAP.raw, tension: 0, hidden: this.hidden.has(i), order: bar ? 2 : 1,
        barPercentage: 0.9, categoryPercentage: 0.9, maxBarThickness: 26 };
    });
    const span = to - from, unit = span <= 1.6 * 864e5 ? 'hour' : span <= 70 * 864e5 ? 'day' : 'month';
    const scales = { x: timeAxis({ min: from, max: to }) };
    scales.x.time = { ...scales.x.time, unit, displayFormats: { hour: 'HH:mm', day: 'dd MMM', month: 'MMM yy' },
      tooltipFormat: span > 70 * 864e5 ? 'dd MMM yyyy' : 'dd MMM yyyy HH:mm' };
    units.forEach((u, i) => {
      const first = ds.find(d => sigUnit(d._s.s) === u);
      scales[`y${i}`] = { position: i % 2 ? 'right' : 'left', grid: { display: i === 0 },
        title: { display: true, text: u || '—', color: first?.borderColor }, ticks: { color: first?.borderColor },
        beginAtZero: ds.some(d => sigUnit(d._s.s) === u && d.type === 'bar') };
    });
    const cv = this.root.querySelector('#tc');
    this.chart = chart(cv, { type: 'line', data: { datasets: ds },
      options: { parsing: false, normalized: true, scales, interaction: { mode: 'nearest', axis: 'x', intersect: false },
        plugins: { legend: { display: false }, decimation: { enabled: true, algorithm: 'min-max' },
          tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmt(c.parsed.y, BY_ID[c.dataset._s.s]?.dp ?? 2)} ${sigUnit(c.dataset._s.s)}` } } } } });
    const npts = ds.reduce((s, d) => s + d.data.length, 0);
    this.root.querySelector('#tempty').hidden = npts > 0;
    const resUsed = [...new Set(ds.map(d => d._res).filter(Boolean))].map(r => t(RES_TXT[r])).join(' / ') || '—';
    const f = d => new Date(d).toLocaleString(getLang() === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    this.root.querySelector('#tinfo').textContent = `${f(from)} – ${f(to)} · ${t('tr_res')}: ${resUsed} · ${npts.toLocaleString()} ${t('points')}`;
    this.legend(ds);
  },
  legend(ds) {
    const el = this.root.querySelector('#tleg');
    el.innerHTML = ds.map((d, i) => {
      const last = d.data[d.data.length - 1];
      return `<button class="tr-lg ${this.hidden.has(i) ? 'off' : ''}" data-i="${i}"><i style="background:${d.borderColor}"></i>${esc(d.label)}
        <small>[${esc(sigUnit(d._s.s))}]</small>${last ? `<b>${fmt(last.y, BY_ID[d._s.s]?.dp ?? 2)}</b>` : '<b class="muted">—</b>'}</button>`;
    }).join('');
    el.querySelectorAll('.tr-lg').forEach(b => b.onclick = () => {
      const i = +b.dataset.i; if (this.hidden.has(i)) this.hidden.delete(i); else this.hidden.add(i);
      b.classList.toggle('off'); this.chart.setDatasetVisibility(i, !this.hidden.has(i)); this.chart.update('none');
    });
  },

  // ------------------------------------------------------------- Finder (overview strip with a draggable window)
  async loadFinder() {
    const p = this.cur; if (!p) return;
    this.finderAt = Date.now();
    const series = p.spec.series.slice(0, 6), to = Date.now(), from = to - 4 * 365 * 864e5;
    try {
      const raw = await this.fetch(series, from, to, 'day');
      if (p !== this.cur) return;
      const lines = series.map((x, i) => {
        const r = raw[`${x.s}|day`] || { data: [] };
        return { color: x.color || PALETTE[i % PALETTE.length], pts: r.data.map(row => [row[0], pick(row, 'day', x.agg)]).filter(q => q[1] !== null) };
      }).filter(l => l.pts.length);
      const t0 = Math.min(...lines.map(l => l.pts[0][0]), to - 30 * 864e5);
      this.finder = { lines, t0, t1: to };
    } catch { this.finder = { lines: [], t0: to - 365 * 864e5, t1: to }; }
    this.drawFinder();
  },
  drawFinder() {
    const cv = this.root?.querySelector('#tf'); if (!cv || !this.data && !this.end) return;
    const W = cv.parentElement.clientWidth, H = 64, dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = `${W}px`; cv.style.height = `${H}px`;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const F = this.finder || { lines: [], t0: Date.now() - 365 * 864e5, t1: Date.now() };
    const t0 = Math.min(F.t0, this.end - this.span), t1 = Math.max(F.t1, Date.now());
    const X = v => ((v - t0) / (t1 - t0)) * W;
    this.fx = { t0, t1, W };
    g.fillStyle = 'rgba(255,255,255,.03)'; g.fillRect(0, 0, W, H);
    // year / month ticks
    g.fillStyle = C.grid; g.font = '10px sans-serif'; g.textBaseline = 'top';
    const d = new Date(t0); d.setDate(1); d.setHours(0, 0, 0, 0);
    for (; d.getTime() < t1; d.setMonth(d.getMonth() + 1)) {
      const x = X(d.getTime()); if (x < 0) continue;
      g.fillRect(x, 0, 1, H);
      if (d.getMonth() % 3 === 0) { g.fillStyle = C.grey; g.fillText(d.toLocaleDateString(getLang() === 'th' ? 'th-TH' : 'en-GB', { month: 'short', year: '2-digit' }), x + 3, 2); g.fillStyle = C.grid; }
    }
    for (const l of F.lines) {
      const vs = l.pts.map(q => q[1]); const lo = Math.min(...vs), hi = Math.max(...vs), rg = hi - lo || 1;
      g.strokeStyle = l.color; g.globalAlpha = 0.8; g.lineWidth = 1; g.beginPath();
      l.pts.forEach(([x, y], i) => { const px = X(x), py = H - 6 - ((y - lo) / rg) * (H - 18); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.stroke(); g.globalAlpha = 1;
    }
    const a = X(this.end - this.span), b = X(this.end);
    g.fillStyle = 'rgba(74,168,255,.18)'; g.fillRect(a, 0, Math.max(2, b - a), H);
    g.strokeStyle = C.blue; g.lineWidth = 2; g.strokeRect(a, 1, Math.max(2, b - a), H - 2);
    g.fillStyle = C.blue; g.fillRect(a - 3, H / 2 - 9, 6, 18); g.fillRect(b - 3, H / 2 - 9, 6, 18);
  },
  finderEvents(cv) {
    const T = px => { const f = this.fx; return f.t0 + (px / f.W) * (f.t1 - f.t0); };
    const P = t0 => { const f = this.fx; return ((t0 - f.t0) / (f.t1 - f.t0)) * f.W; };
    let drag = null;
    cv.addEventListener('pointerdown', e => {
      if (!this.fx) return;
      const x = e.offsetX, a = P(this.end - this.span), b = P(this.end);
      const mode = Math.abs(x - a) < 8 ? 'l' : Math.abs(x - b) < 8 ? 'r' : x > a && x < b ? 'm' : 'jump';
      if (mode === 'jump') { this.end = T(x) + this.span / 2; mode2(); }
      drag = { mode: mode === 'jump' ? 'm' : mode, x0: x, end0: this.end, span0: this.span };
      cv.setPointerCapture(e.pointerId);
    });
    const mode2 = () => {
      const now = Date.now();
      if (this.end > now) this.end = now;
      this.span = Math.max(36e5, this.span);
      this.drawFinder();
    };
    cv.addEventListener('pointermove', e => {
      const f = this.fx; if (!f) return;
      if (!drag) { const x = e.offsetX, a = P(this.end - this.span), b = P(this.end);
        cv.style.cursor = Math.abs(x - a) < 8 || Math.abs(x - b) < 8 ? 'ew-resize' : x > a && x < b ? 'grab' : 'pointer'; return; }
      const dt = ((e.offsetX - drag.x0) / f.W) * (f.t1 - f.t0);
      if (drag.mode === 'm') this.end = drag.end0 + dt;
      else if (drag.mode === 'r') { this.end = drag.end0 + dt; this.span = Math.max(36e5, drag.span0 + dt); }
      else this.span = Math.max(36e5, drag.span0 - dt);
      mode2();
    });
    const up = () => {
      if (!drag) return; drag = null;
      this.follow = Date.now() - this.end < 2 * 60e3; if (this.follow) this.end = Date.now();
      this.load();
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  },

  // ------------------------------------------------------------- CSV
  csv() {
    if (!this.chart) return;
    const ds = this.chart.data.datasets;
    const ts = [...new Set(ds.flatMap(d => d.data.map(q => q.x)))].sort((a, b) => a - b);
    const idx = ds.map(d => new Map(d.data.map(q => [q.x, q.y])));
    const head = ['time_bkk', ...ds.map(d => `"${d.label.replace(/"/g, "'")} [${sigUnit(d._s.s)}]"`)];
    const lines = [head.join(','), ...ts.map(x => [new Date(x + 7 * 36e5).toISOString().slice(0, 19).replace('T', ' '), ...idx.map(m => m.get(x) ?? '')].join(','))];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
    a.download = `pv20_trend_${(this.cur.en || 'trend').replace(/[^\w-]+/g, '_').slice(0, 40)}_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  },

  // ------------------------------------------------------------- add / edit / delete presets
  async remove(p) {
    if (!p || p.kind === 'builtin' || !confirm(`${t('tr_confirm_del')}\n${tl(p)}`)) return;
    if (p.kind === 'mine') saveMine(loadMine().filter(m => m.id !== p.id));
    else {
      if (!requireAdmin()) return;
      try { await adminCall('preset_delete', { id: p.dbid }); this.shared = this.shared.filter(r => r.id !== p.dbid); }
      catch (e) { toast(e.message, 'bad'); return; }
    }
    toast(t('saved'), 'ok'); this.open(this.presets()[0]);
  },
  editor(p, copy = false) {
    const base = p ? JSON.parse(JSON.stringify(p)) : { th: '', en: '', folder: 'custom', spec: { range: 'week', series: [] } };
    if (copy && p) { base.th = `${t('tr_copy_of')} ${p.th}`; base.en = `${t('tr_copy_of')} ${p.en}`; base.folder = p.folder; }
    const editing = p && !copy && p.kind !== 'builtin';
    const sel = new Map(base.spec.series.map(x => [x.s, { ...x }]));
    const groups = [...new Set(PICKABLE().map(s => s.g))];
    const opt = (list, cur, pre) => list.map(v => `<option value="${v}" ${v === (cur || list[0]) ? 'selected' : ''}>${t(pre + v)}</option>`).join('');
    const m = modal(editing ? `${t('tr_edit')}: ${tl(p)}` : t('tr_new'), `<form class="form tr-ed">
      <div class="tr-ed-top">
        <label>${t('tr_name_th')}<input name="th" maxlength="80" value="${esc(base.th)}"></label>
        <label>${t('tr_name_en')}<input name="en" maxlength="80" value="${esc(base.en)}"></label>
        <label>${t('tr_folder')}<select name="folder">${Object.keys(FOLDERS).map(f => `<option value="${f}" ${f === base.folder ? 'selected' : ''}>${esc(FOLDERS[f][getLang() === 'en' ? 1 : 0])}</option>`).join('')}</select></label>
        <label>${t('tr_range')}<select name="range">${Object.keys(RANGES).map(r => `<option value="${r}" ${r === base.spec.range ? 'selected' : ''}>${t('r_' + r)}</option>`).join('')}</select></label>
      </div>
      <div class="tr-ed-body">
        <div class="tr-ed-pick"><input type="search" id="eq" placeholder="${esc(t('tr_search_sig'))}" autocomplete="off">
          <div id="elist">${groups.map(g => `<div class="tr-ed-g" data-g="${g}"><b>${esc(GROUP_TXT[g] || g)}</b>${PICKABLE().filter(s => s.g === g).map(s =>
            `<label data-k="${esc(`${s.id} ${s.th} ${s.en} ${s.unit}`.toLowerCase())}"><input type="checkbox" value="${s.id}" ${sel.has(s.id) ? 'checked' : ''}>
            ${esc(tl(s))} <small>${esc(s.unit)} · ${s.res ? t('res_' + s.res) : t('res_raw')}</small></label>`).join('')}</div>`).join('')}</div></div>
        <div class="tr-ed-sel"><b>${t('tr_signals')}</b><div id="esel"></div></div>
      </div>
      ${S.demo ? '' : `<div class="tr-ed-where"><b>${t('tr_where')}</b>
        <label class="inline"><input type="radio" name="where" value="mine" ${p?.kind === 'shared' && !copy ? '' : 'checked'}> ${t('tr_where_mine')}</label>
        <label class="inline"><input type="radio" name="where" value="shared" ${p?.kind === 'shared' && !copy ? 'checked' : ''}> ${t('tr_where_shared')}</label></div>`}
      <div class="row-r"><button type="button" class="x2">${t('cancel')}</button><button type="submit" class="primary">${t('save')}</button></div></form>`, { wide: true });
    const el = m.el;
    const drawSel = () => {
      el.querySelector('#esel').innerHTML = [...sel.values()].map(x => `<div class="tr-ed-row" data-s="${x.s}">
        <span>${esc(tl(BY_ID[x.s]))} <small>${esc(sigUnit(x.s))}</small></span>
        <select data-f="agg" title="${esc(t('tr_agg'))}">${opt(AGGS, x.agg, 'agg_')}</select>
        <select data-f="res" title="${esc(t('tr_res'))}">${opt(RESES, x.res, 'res_')}</select>
        <select data-f="type" title="${esc(t('tr_type'))}">${opt(['line', 'bar'], x.type, 'type_')}</select>
        <button type="button" data-x="1">×</button></div>`).join('') || `<p class="muted">${t('tr_need_sig')}</p>`;
      el.querySelectorAll('.tr-ed-row').forEach(r => {
        const x = sel.get(r.dataset.s);
        r.querySelectorAll('select').forEach(s => s.onchange = () => { x[s.dataset.f] = s.value; });
        r.querySelector('[data-x]').onclick = () => { sel.delete(x.s); const c = el.querySelector(`#elist input[value="${x.s}"]`); if (c) c.checked = false; drawSel(); };
      });
    };
    el.querySelectorAll('#elist input').forEach(c => c.onchange = () => { if (c.checked) sel.set(c.value, { s: c.value }); else sel.delete(c.value); drawSel(); });
    el.querySelector('#eq').oninput = e => {
      const q = e.target.value.trim().toLowerCase();
      el.querySelectorAll('#elist label').forEach(l => { l.hidden = q && !l.dataset.k.includes(q); });
      el.querySelectorAll('.tr-ed-g').forEach(g => { g.hidden = ![...g.querySelectorAll('label')].some(l => !l.hidden); });
    };
    el.querySelector('.x2').onclick = () => m.close();
    drawSel();
    el.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const f = e.target;
      let clean;
      try {
        clean = cleanPreset({ th: f.th.value, en: f.en.value, folder: f.folder.value,
          spec: { range: f.range.value, series: [...sel.values()].map(x => ({ ...x, type: x.type === 'bar' ? 'bar' : undefined })) } });
      } catch (err) { toast(err.message.includes('at least') ? t('tr_need_sig') : err.message, 'bad'); return; }
      const where = S.demo ? 'mine' : f.where.value;
      if (where === 'mine') {
        const mine = loadMine();
        const id = editing && p.kind === 'mine' ? p.id : `m:${Date.now().toString(36)}`;
        const item = { id, ...clean };
        const i = mine.findIndex(x => x.id === id); if (i >= 0) mine[i] = item; else mine.push(item);
        saveMine(mine); m.close(); toast(t('saved'), 'ok'); this.open({ ...item, kind: 'mine' });
      } else {
        if (!requireAdmin()) return;
        try {
          const r = await adminCall('preset_save', { preset: { ...clean, id: editing && p.kind === 'shared' ? p.dbid : undefined } });
          this.shared = await S.src.presets(); m.close(); toast(t('saved'), 'ok');
          this.open(this.find(`s:${r.id}`));
        } catch (err) { toast(err.message, 'bad'); }
      }
    };
  },
};
