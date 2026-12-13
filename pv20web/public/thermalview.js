// Thermal page: MLX90640 heatmap, auto hotspots, manual marks, frame history, 72-panel map
import { t } from './i18n.js';
import { S, esc, fmt, fmtTime, ageText, sevClass, chart, timeAxis, C, toast, adminCall, requireAdmin } from './core.js';

// ---------------- iron palette
const STOPS = [[0, [0, 0, 20]], [0.15, [42, 10, 107]], [0.35, [140, 26, 140]], [0.55, [224, 68, 42]], [0.75, [249, 155, 26]], [0.9, [253, 227, 90]], [1, [255, 255, 255]]];
export const LUT = (() => {
  const l = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const p = i / 255; let k = 0; while (k < STOPS.length - 2 && p > STOPS[k + 1][0]) k++;
    const [p0, c0] = STOPS[k], [p1, c1] = STOPS[k + 1], f = (p - p0) / (p1 - p0);
    for (let j = 0; j < 3; j++) l[i * 3 + j] = c0[j] + (c1[j] - c0[j]) * f;
  }
  return l;
})();
export function sample(temps, w, h, sx, sy) {   // bilinear, sx/sy in source pixel units (centre = i+0.5)
  const x = Math.min(w - 1, Math.max(0, sx - 0.5)), y = Math.min(h - 1, Math.max(0, sy - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  const a = temps[y0 * w + x0], b = temps[y0 * w + x1], c = temps[y1 * w + x0], d = temps[y1 * w + x1];
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}
export function drawHeat(canvas, f) {
  const temps = f.temps_x10.map(v => v / 10), { w, h } = f;
  const OW = canvas.width, OH = canvas.height, ctx = canvas.getContext('2d');
  const img = ctx.createImageData(OW, OH);
  const lo = f.tmin ?? Math.min(...temps), hi = Math.max(lo + 1, f.tmax ?? Math.max(...temps));
  for (let py = 0; py < OH; py++) for (let px = 0; px < OW; px++) {
    const v = sample(temps, w, h, (px + 0.5) / OW * w, (py + 0.5) / OH * h);
    const k = Math.max(0, Math.min(255, Math.round((v - lo) / (hi - lo) * 255))) * 3, o = (py * OW + px) * 4;
    img.data[o] = LUT[k]; img.data[o + 1] = LUT[k + 1]; img.data[o + 2] = LUT[k + 2]; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { temps, lo, hi };
}

// ---------------- panel severity map (latest frame per mapped camera)
export function panelSeverity() {
  const cfg = S.data.config, P = cfg.plant, devs = cfg.thermal.devices || {};
  const map = Array.from({ length: P.strings }, () => new Array(P.panels_per_string).fill(null));
  const info = Array.from({ length: P.strings }, () => new Array(P.panels_per_string).fill(null));
  for (const [dev, dc] of Object.entries(devs)) {
    const f = S.data.frames.find(x => x.device === dev); if (!f || !dc.string) continue;
    const row = map[dc.string - 1]; if (!row) continue;
    for (let p = dc.panel_from; p <= dc.panel_to; p++) if (row[p - 1] === null) row[p - 1] = 0;
    const cnt = dc.panel_to - dc.panel_from + 1;
    const put = (panel, sev, txt) => { if (!panel || panel < 1 || panel > P.panels_per_string) return;
      if (sev > (row[panel - 1] ?? -1)) { row[panel - 1] = sev; info[dc.string - 1][panel - 1] = txt; } };
    for (const hs of f.hotspots || []) put(hs.panel, hs.severity, `ΔT ${hs.dt} K · ${hs.tmax} °C (${dev} ${fmtTime(f.ts)})`);
    for (const m of f.marks || []) put(m.panel || dc.panel_from + Math.min(cnt - 1, Math.floor(m.x / f.w * cnt)), m.severity,
      `${t('marks')}: ${m.note || ''} ${m.t ? m.t + ' °C' : ''} (${m.by || ''})`);
  }
  return { map, info };
}
export function panelMapHtml() {
  const { map, info } = panelSeverity(), P = S.data.config.plant, A = S.ana, lim = S.data.config.alarms.string_dev_pct;
  return `<div class="pmap">${map.map((row, si) => { const dev = A[`mt.str${si + 1}_dev_pct`];
    return `<div class="prow"><b>PV${si + 1}</b>${row.map((s, pi) => `<span class="pm ${s === null ? 'nd' : sevClass(s)}"
      title="PV${si + 1} · ${t('panel')} ${pi + 1}${info[si][pi] ? '\n' + esc(info[si][pi]) : s === null ? '\n—' : ''}">${pi + 1}</span>`).join('')}
      <em class="${dev === undefined ? '' : Math.abs(dev) > lim ? 'bad' : Math.abs(dev) > 5 ? 'warn' : 'ok'}">${dev === undefined ? '' : `${dev >= 0 ? '+' : ''}${fmt(dev, 1)} %`}</em></div>`; }).join('')}
    <div class="legend"><span class="pm ok"></span>${t('sev_0')} <span class="pm warn"></span>${t('sev_1')} <span class="pm bad"></span>${t('sev_2')}
      <span class="pm nd"></span>— · <em>${t('compare_strings')}</em> (${P.strings}×${P.panels_per_string})</div></div>`;
}

// =====================================================================
export const thermalView = {
  title: 'nav_thermal', icon: '◍',
  sel: null, dev: null, marks: null, markMode: false, frame: null,
  render(root) {
    const devs = [...new Set([...Object.keys(S.data.config.thermal.devices || {}), ...S.data.frames.map(f => f.device)])];
    this.dev = this.dev && devs.includes(this.dev) ? this.dev : devs[0];
    root.innerHTML = `<div class="th-grid">
      <div class="card th-list"><h3>${t('frames')}</h3>
        <label class="inline">${t('device')} <select id="dev">${devs.map(d => `<option ${d === this.dev ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
        <div class="tbl-wrap scroll" id="flist"></div></div>
      <div class="card th-main"><div class="th-head" id="fhead"></div>
        <div class="heat-wrap"><canvas id="heat" width="640" height="480"></canvas><svg id="ovl" viewBox="0 0 640 480"></svg><div id="tip" class="tip" hidden></div></div>
        <div class="colorbar"><span id="cbLo"></span><i></i><span id="cbHi"></span></div>
        <div class="mark-tools">
          <button id="mm" class="${this.markMode ? 'on' : ''}">✚ ${t('mark_mode')}</button>
          <select id="msev"><option value="2">${t('sev_2')}</option><option value="1" selected>${t('sev_1')}</option><option value="0">${t('sev_0')}</option></select>
          <input id="mnote" placeholder="${t('note')}" maxlength="120">
          <button id="mundo">${t('undo')}</button><button id="msave" class="primary">${t('save_marks')}</button>
          <span class="muted small">${t('mark_help')}</span></div></div>
      <div class="card th-side" id="fside"></div>
      <div class="card th-map"><h3>${t('panel_map')}</h3><div id="pmap"></div></div>
      <div class="card th-trend"><h3>${t('dt_trend')}</h3><div class="chart-box short"><canvas id="cdt"></canvas></div></div></div>`;
    root.querySelector('#dev').onchange = e => { this.dev = e.target.value; this.sel = null; this.render(root); };
    const ovl = root.querySelector('#ovl');
    ovl.addEventListener('mousemove', e => this.hover(e));
    ovl.addEventListener('mouseleave', () => { root.querySelector('#tip').hidden = true; });
    ovl.addEventListener('click', e => this.click(e));
    root.querySelector('#mm').onclick = () => { if (!this.markMode && !requireAdmin()) return; this.markMode = !this.markMode;
      root.querySelector('#mm').classList.toggle('on', this.markMode); ovl.classList.toggle('marking', this.markMode); };
    root.querySelector('#mundo').onclick = () => { if (this.marks?.length) { this.marks.pop(); this.overlay(); this.side(); } };
    root.querySelector('#msave').onclick = () => this.save();
    this.root = root;
    this.update(true);
  },
  frames() { return S.data.frames.filter(f => f.device === this.dev); },
  update(force = false) {
    const root = this.root; if (!root?.isConnected) return;
    const fr = this.frames();
    root.querySelector('#flist').innerHTML = fr.length ? `<table class="tbl click"><thead><tr><th>${t('time')}</th><th>${t('tmax')}</th><th>ΔT</th><th>✚</th></tr></thead>
      <tbody>${fr.map(f => `<tr data-id="${f.id}" class="${f.id === this.sel ? 'sel' : ''}"><td>${fmtTime(f.ts)}</td><td>${fmt(f.tmax, 1)}</td>
      <td><span class="pill ${sevClass(f.severity)}">${fmt(f.max_dt, 1)}</span></td><td>${(f.marks || []).length || ''}</td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">${t('no_frames')}</p>`;
    root.querySelectorAll('#flist tr[data-id]').forEach(tr => tr.onclick = () => { this.sel = +tr.dataset.id; this.marks = null; this.update(true); });
    root.querySelector('#pmap').innerHTML = panelMapHtml();
    const pts = fr.slice().reverse().map(f => ({ x: new Date(f.ts).getTime(), y: f.max_dt, s: f.severity }));
    const A = S.data.config.alarms;
    chart(root.querySelector('#cdt'), { type: 'line', data: { datasets: [
      { label: 'ΔT max', data: pts, borderColor: C.amber, pointBackgroundColor: pts.map(p => p.s >= 2 ? C.red : p.s ? C.amber : C.green), pointRadius: 4 },
      { label: `${t('sev_1')} ${A.hotspot_dt_warn} K`, data: pts.map(p => ({ x: p.x, y: A.hotspot_dt_warn })), borderColor: C.amber, borderDash: [4, 4], pointRadius: 0, borderWidth: 1 },
      { label: `${t('sev_2')} ${A.hotspot_dt_alarm} K`, data: pts.map(p => ({ x: p.x, y: A.hotspot_dt_alarm })), borderColor: C.red, borderDash: [4, 4], pointRadius: 0, borderWidth: 1 }] },
      options: { parsing: false, scales: { x: timeAxis(), y: { beginAtZero: true, title: { display: true, text: 'K' } } } } });
    if (!fr.length) { root.querySelector('#fhead').textContent = t('no_frames'); root.querySelector('#fside').innerHTML = ''; return; }
    if (!this.sel || !fr.some(f => f.id === this.sel)) this.sel = fr[0].id;
    if (force || this.frame?.id !== this.sel) this.load();
  },
  async load() {
    const f = await S.src.frame(this.sel); if (!f) return;
    this.frame = f; if (!this.marks) this.marks = (f.marks || []).map(m => ({ ...m }));
    const r = drawHeat(this.root.querySelector('#heat'), f);
    this.temps = r.temps;
    this.root.querySelector('#cbLo').textContent = `${fmt(r.lo, 1)} °C`; this.root.querySelector('#cbHi').textContent = `${fmt(r.hi, 1)} °C`;
    const dc = S.data.config.thermal.devices?.[f.device];
    this.root.querySelector('#fhead').innerHTML = `<b>${esc(f.device)}</b> · ${fmtTime(f.ts)} <span class="muted">(${ageText(f.ts)} · #${f.id} · ${f.w}×${f.h})</span>
      ${dc ? `· PV${dc.string} ${t('panel')} ${dc.panel_from}–${dc.panel_to}` : `· <span class="warn">${t('unmapped_cam')}</span>`}
      ${f.note ? `<span class="muted"> · ${esc(f.note)}</span>` : ''}`;
    this.overlay(); this.side();
  },
  overlay() {
    const f = this.frame, ovl = this.root.querySelector('#ovl'), sx = 640 / f.w, sy = 480 / f.h;
    const dc = S.data.config.thermal.devices?.[f.device];
    let s = '';
    if (dc) {
      const cnt = dc.panel_to - dc.panel_from + 1;
      for (let i = 0; i < cnt; i++) s += `<line class="pgrid" x1="${640 / cnt * i}" y1="0" x2="${640 / cnt * i}" y2="480"/>
        <text class="pnum" x="${640 / cnt * (i + 0.5)}" y="14" text-anchor="middle">${dc.panel_from + i}</text>`;
    }
    for (const h of f.hotspots || []) s += `<circle class="hs s${h.severity}" cx="${(h.x + 0.5) * sx}" cy="${(h.y + 0.5) * sy}" r="${10 + Math.sqrt(h.size) * 6}"/>
      <text class="hst" x="${(h.x + 0.5) * sx + 14}" y="${(h.y + 0.5) * sy - 12}">${h.tmax}° Δ${h.dt}</text>`;
    (this.marks || []).forEach((m, i) => { const x = (m.x + 0.5) * sx, y = (m.y + 0.5) * sy;
      s += `<g class="mk s${m.severity}"><path d="M${x - 9} ${y}H${x + 9}M${x} ${y - 9}V${y + 9}"/><circle cx="${x}" cy="${y}" r="12"/>
      <text x="${x + 14}" y="${y + 18}">M${i + 1}</text></g>`; });
    ovl.innerHTML = s;
  },
  side() {
    const f = this.frame;
    this.root.querySelector('#fside').innerHTML = `<h3>${t('severity')}: <span class="pill ${sevClass(f.severity)}">${t('sev_' + f.severity)}</span></h3>
      <table class="kv"><tr><th>${t('tmax')}</th><td>${fmt(f.tmax, 1)} °C</td></tr><tr><th>${t('tmin')}</th><td>${fmt(f.tmin, 1)} °C</td></tr>
      <tr><th>${t('tmedian')}</th><td>${fmt(f.tmedian, 1)} °C</td></tr><tr><th>${t('tmean')}</th><td>${fmt(f.tmean, 1)} °C</td></tr>
      <tr><th>ΔT max</th><td>${fmt(f.max_dt, 1)} K</td></tr></table>
      <h3>${t('hotspots')} (${(f.hotspots || []).length})</h3>
      ${(f.hotspots || []).length ? `<table class="tbl"><thead><tr><th>x,y</th><th>${t('tmax')}</th><th>ΔT</th><th>${t('panel')}</th><th>px</th></tr></thead><tbody>
        ${f.hotspots.map(h => `<tr><td>${h.x},${h.y}</td><td>${h.tmax}</td><td><span class="pill ${sevClass(h.severity)}">${h.dt}</span></td>
        <td>${h.panel ?? '—'}</td><td>${h.size}</td></tr>`).join('')}</tbody></table>` : `<p class="muted">${t('no_rows')}</p>`}
      <h3>${t('marks')} (${(this.marks || []).length})</h3>
      ${(this.marks || []).length ? `<table class="tbl"><tbody>${this.marks.map((m, i) => `<tr><td>M${i + 1}</td><td>${m.x},${m.y}</td>
        <td>${m.t ?? fmt(this.temps?.[m.y * f.w + m.x], 1)} °C</td><td><span class="pill ${sevClass(m.severity)}">${t('sev_' + m.severity)}</span></td>
        <td>${esc(m.note || '')}</td><td class="muted">${esc(m.by || '')}</td></tr>`).join('')}</tbody></table>` : `<p class="muted">${t('no_rows')}</p>`}`;
  },
  pos(e) {
    const r = e.currentTarget.getBoundingClientRect(), f = this.frame;
    const fx = (e.clientX - r.left) / r.width * f.w, fy = (e.clientY - r.top) / r.height * f.h;
    return { fx, fy, x: Math.min(f.w - 1, Math.floor(fx)), y: Math.min(f.h - 1, Math.floor(fy)), px: e.clientX - r.left, py: e.clientY - r.top };
  },
  hover(e) {
    if (!this.frame || !this.temps) return;
    const p = this.pos(e), f = this.frame, tip = this.root.querySelector('#tip');
    const v = sample(this.temps, f.w, f.h, p.fx, p.fy);
    const dc = S.data.config.thermal.devices?.[f.device];
    const panel = dc ? dc.panel_from + Math.min(dc.panel_to - dc.panel_from, Math.floor(p.fx / f.w * (dc.panel_to - dc.panel_from + 1))) : null;
    tip.hidden = false; tip.style.left = `${p.px + 14}px`; tip.style.top = `${p.py + 10}px`;
    tip.textContent = `${fmt(v, 1)} °C · ΔT ${fmt(v - f.tmedian, 1)} K${panel ? ` · ${t('panel')} ${panel}` : ''}`;
  },
  click(e) {
    if (!this.markMode || !this.frame) return;
    const p = this.pos(e), f = this.frame, dc = S.data.config.thermal.devices?.[f.device];
    const panel = dc ? dc.panel_from + Math.min(dc.panel_to - dc.panel_from, Math.floor(p.fx / f.w * (dc.panel_to - dc.panel_from + 1))) : null;
    this.marks.push({ x: p.x, y: p.y, severity: +this.root.querySelector('#msev').value, note: this.root.querySelector('#mnote').value, panel,
      t: +(this.temps[p.y * f.w + p.x]).toFixed(1) });
    this.overlay(); this.side();
  },
  async save() {
    if (!requireAdmin()) return;
    try {
      await adminCall('mark', { frame_id: this.frame.id, marks: this.marks });
      toast(t('saved'), 'ok'); this.marks = null;
      document.dispatchEvent(new CustomEvent('pv20-refresh'));
      setTimeout(() => this.update(true), 600);
    } catch (e) { toast(e.message, 'bad'); }
  },
};
