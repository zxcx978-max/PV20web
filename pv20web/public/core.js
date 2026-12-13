// Shared state + helpers for the web page
import { BY_ID, SIGNALS } from './signals.js';
import { t, tl, getLang } from './i18n.js';
import { inverterSleeping } from './analysis.js';

export const S = {
  src: null, demo: false, data: null,          // data = { tags, bundles, status, alarms, events, frames, config }
  sig: {}, ana: {}, status: {}, loadedAt: null, admin: null,   // admin = { key, user }
};

// ---------------- derived maps after every load
export function derive() {
  const d = S.data; S.sig = {}; S.ana = {}; S.status = {};
  for (const r of d.tags) {
    if (r.src === 'analytics') S.ana[r.tag] = r.value;
    if (r.signal && !(r.signal in S.sig && r.src !== 'all_tags')) S.sig[r.signal] = r;
  }
  const b = d.bundles?.analytics;
  if (b?.tags) for (const [k, v] of Object.entries(b.tags)) if (!(k in S.ana)) S.ana[k] = v;
  for (const r of d.status) S.status[r.component] = r;
}

// ---------------- formatting
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function fmt(v, dp = 1) {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString(getLang() === 'th' ? 'th-TH' : 'en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
export const locale = () => (getLang() === 'th' ? 'th-TH' : 'en-GB');
export function fmtTime(iso, withDate = true) {
  if (!iso) return '—';
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return String(iso);
  const o = { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false };
  if (withDate) Object.assign(o, { day: '2-digit', month: 'short', year: '2-digit' });
  return d.toLocaleString(locale(), o);
}
export function fmtDate(s) {   // 'YYYY-MM-DD' or YYMMDD number
  if (s === null || s === undefined || s === '' || s === 0 || s === '0') return '—';
  let iso = String(s);
  if (/^\d{6}(\.0)?$/.test(iso)) { const n = String(Math.round(Number(s))); iso = `20${n.slice(0, 2)}-${n.slice(2, 4)}-${n.slice(4, 6)}`; }
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00+07:00' : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale(), { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit' });
}
export function ageMin(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 60000 : Infinity; }
export function ageText(iso) {
  const m = ageMin(iso);
  if (!Number.isFinite(m)) return '—';
  if (m < 1) return `${Math.max(0, Math.round(m * 60))} ${t('s')}`;
  if (m < 90) return `${Math.round(m)} ${t('min')}`;
  if (m < 48 * 60) return `${(m / 60).toFixed(1)} ${t('h')}`;
  return `${Math.round(m / 1440)} ${t('d')}`;
}
/** analytics "localtime" strings (2026-12-13T13:01:25) are Bangkok time */
export const bkk = s => (s && !/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s.replace(' ', 'T') + '+07:00' : s);

// ---------------- signal values + quality
export function sv(id) { const r = S.sig[id]; return r ? r.value : null; }
export function quality(id) {
  const r = S.sig[id];
  if (!r) return 'none';
  if (sv('data_valid') === 0 && r.src === 'all_tags' && !inverterSleeping(S.sig, S.data.config).off) return 'invalid';
  const ft = S.status['file:all_tags']?.data?.file_ts || r.ts;
  if (ageMin(ft) > (S.data.config.alarms.stale_min || 15)) return 'old';
  return 'ok';
}
export function sigLabel(id) { const s = BY_ID[id]; return s ? tl(s) : id; }
export function sigText(id) { const s = BY_ID[id]; return fmt(sv(id), s ? s.dp : 1); }
export { BY_ID, SIGNALS };

export const statusColor = s => ({ 0: 'ok', 1: 'warn', 2: 'bad', '-1': 'na' }[String(Math.round(Number(s)))] || 'na');
export const sevClass = s => (s >= 2 ? 'bad' : s === 1 ? 'warn' : 'ok');

// ---------------- tiny DOM helpers
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function toast(msg, kind = 'info') {
  const d = document.createElement('div'); d.className = `toast ${kind}`; d.textContent = msg;
  document.body.appendChild(d); setTimeout(() => d.remove(), 3500);
}
export function modal(title, html, { wide = false, onClose } = {}) {
  const wrap = document.createElement('div'); wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-label="${esc(title)}">
    <div class="modal-h"><span>${esc(title)}</span><button class="x" aria-label="${t('close')}">×</button></div>
    <div class="modal-b">${html}</div></div>`;
  const close = () => { wrap.remove(); onClose && onClose(); };
  wrap.querySelector('.x').onclick = close;
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  document.body.appendChild(wrap);
  return { el: wrap.querySelector('.modal-b'), close };
}

// ---------------- charts
export const C = { text: '#c9d4e0', grid: 'rgba(160,180,200,.12)', green: '#3ddc84', blue: '#4aa8ff', amber: '#ffb020',
  red: '#ff4d5e', purple: '#b18cff', cyan: '#34d3e0', grey: '#7d8b99', pink: '#ff7ac6', lime: '#b5e853' };
export const PALETTE = [C.blue, C.green, C.amber, C.purple, C.cyan, C.pink, C.lime, C.red, '#ffd36e', '#7fb3ff', '#9be7c4', '#e0a3ff'];
export function chart(canvas, cfg) {
  const Chart = window.Chart;
  Chart.defaults.color = C.text; Chart.defaults.borderColor = C.grid;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  if (canvas._chart) canvas._chart.destroy();
  cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false }, plugins: { legend: { labels: { boxWidth: 12 } } } }, cfg.options || {});
  canvas._chart = new Chart(canvas, cfg);
  return canvas._chart;
}
export const timeAxis = (extra = {}) => ({ type: 'time', time: { tooltipFormat: 'dd MMM HH:mm', displayFormats: { hour: 'HH:mm', minute: 'HH:mm', day: 'dd MMM' } },
  ticks: { maxRotation: 0, autoSkip: true }, grid: { color: C.grid }, ...extra });

/** popup trend for one or more signals (SLD click) */
export async function openTrend(ids, hours = 24) {
  const m = modal(ids.map(sigLabel).join(', '), `<div class="trend-tools">${[6, 24, 72, 168].map(h =>
    `<button data-h="${h}" class="${h === hours ? 'on' : ''}">${h < 48 ? h + ' ' + t('h') : h / 24 + ' ' + t('d')}</button>`).join('')}</div>
    <div class="chart-box tall"><canvas></canvas></div>`, { wide: true });
  const cv = m.el.querySelector('canvas');
  async function draw(h) {
    const to = Date.now(), from = to - h * 36e5;
    const data = await S.src.history(ids, from, to);
    chart(cv, { type: 'line', data: { datasets: ids.map((id, i) => ({ label: `${sigLabel(id)} [${BY_ID[id]?.unit || ''}]`,
      data: (data[id] || []).map(([x, y]) => ({ x, y })), borderColor: PALETTE[i % PALETTE.length], pointRadius: 0, borderWidth: 1.6, tension: 0.2 })) },
      options: { scales: { x: timeAxis() }, parsing: false } });
  }
  m.el.querySelectorAll('[data-h]').forEach(b => b.onclick = () => {
    m.el.querySelectorAll('[data-h]').forEach(x => x.classList.toggle('on', x === b)); draw(+b.dataset.h); });
  draw(hours);
}

// ---------------- admin
export async function adminCall(action, payload = {}) {
  if (!S.admin) throw new Error(t('need_admin'));
  return S.src.admin(S.admin.key, action, { ...payload, user: S.admin.user });
}
export function requireAdmin() {
  if (S.admin) return true;
  toast(t('need_admin'), 'warn'); document.dispatchEvent(new CustomEvent('pv20-login'));
  return false;
}
