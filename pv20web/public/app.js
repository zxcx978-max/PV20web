// PV20 SCADA web — bootstrap, data sources, top bar, navigation, polling
import { mergeConfig } from './signals.js';
import { t, tl, getLang, setLang } from './i18n.js';
import { S, derive, esc, fmtTime, ageMin, ageText, toast, modal, $, $$ } from './core.js';
import { createDemo } from './demo.js';
import { VIEWS, NAV } from './views.js';

const POLL_MS = 20000;

// =====================================================================
// Supabase data source (read with anon key; writes go through /api/*)
// =====================================================================
function createSupa(cfg) {
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false } });
  const ok = r => { if (r.error) throw new Error(r.error.message); return r.data; };
  let bundleCache = {}, frameCache = new Map();
  return {
    demo: false,
    async load() {
      const since = new Date(Date.now() - 7 * 864e5).toISOString();
      const [tags, bmeta, status, alarms, events, frames, set] = await Promise.all([
        sb.from('tags_latest').select('tag,signal,value,unit,ts,src').limit(5000),
        sb.from('bundles').select('name,updated_at').neq('name', 'alarm_state'),
        sb.from('system_status').select('*'),
        sb.from('alarms').select('*').or(`active.eq.true,raised_at.gte.${since}`).order('raised_at', { ascending: false }).limit(500),
        sb.from('events').select('*').order('ts', { ascending: false }).limit(500),
        sb.from('thermal_frames').select('id,device,ts,w,h,tmin,tmax,tmean,tmedian,max_dt,severity,hotspots,marks,string_no,note')
          .order('ts', { ascending: false }).limit(60),
        sb.from('settings').select('value').eq('key', 'config').maybeSingle(),
      ]);
      // big bundles are fetched again only when they changed
      for (const b of ok(bmeta)) {
        if (bundleCache[b.name]?.updated_at !== b.updated_at) {
          const r = ok(await sb.from('bundles').select('data').eq('name', b.name).single());
          bundleCache[b.name] = { updated_at: b.updated_at, data: r.data };
        }
      }
      return { tags: ok(tags), status: ok(status), alarms: ok(alarms), events: ok(events), frames: ok(frames),
        bundles: Object.fromEntries(Object.entries(bundleCache).map(([k, v]) => [k, v.data])),
        bundleTimes: Object.fromEntries(Object.entries(bundleCache).map(([k, v]) => [k, v.updated_at])),
        config: mergeConfig(ok(set)?.value) };
    },
    async history(signals, from, to) {
      const out = Object.fromEntries(signals.map(s => [s, []]));
      if (!signals.length) return out;
      const PAGE = 1000;
      for (let page = 0; page < 200; page++) {
        const rows = ok(await sb.from('signal_history').select('signal,ts,value').in('signal', signals)
          .gte('ts', new Date(from).toISOString()).lte('ts', new Date(to).toISOString())
          .order('ts', { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1));
        for (const r of rows) out[r.signal]?.push([new Date(r.ts).getTime(), r.value]);
        if (rows.length < PAGE) break;
      }
      return out;
    },
    // long-term trends (History page): one RPC returns every signal at the best resolution for the range
    async trend(signals, from, to, res = 'auto') {
      if (!signals.length) return {};
      if (!this.noTrendRpc) {
        const r = await sb.rpc('pv20_trend', { p_signals: signals, p_from: new Date(from).toISOString(),
          p_to: new Date(to).toISOString(), p_res: res });
        if (!r.error) return r.data || {};
        if (!/pv20_trend|function|schema cache/i.test(r.error.message)) throw new Error(r.error.message);
        this.noTrendRpc = true; console.warn('pv20_trend missing — run supabase/history_v2.sql');
      }
      const h = await this.history(signals, from, to);   // fallback: raw table only
      return Object.fromEntries(signals.map(s => [s, { res: h[s]?.length ? 'raw' : null, data: h[s] || [] }]));
    },
    async presets() {
      const r = await sb.from('trend_presets').select('*').order('sort').order('id');
      return r.error ? [] : r.data;
    },
    async frame(id) {
      if (!frameCache.has(id)) frameCache.set(id, ok(await sb.from('thermal_frames').select('*').eq('id', id).single()));
      const f = frameCache.get(id), meta = S.data.frames.find(x => x.id === id);
      if (meta) f.marks = meta.marks;
      return f;
    },
    async admin(key, action, payload) {
      const r = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-key': key },
        body: JSON.stringify({ action, ...payload }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
      if (action === 'mark') frameCache.delete(payload.frame_id);
      return j;
    },
  };
}

// =====================================================================
// shell
// =====================================================================
let current = null, currentView = null;

function buildShell() {
  document.title = t('app');
  $('#nav').innerHTML = NAV.map(g => `<div class="nav-g">${esc(t(g.title))}</div>` +
    g.items.map(id => `<a href="#/${id}" data-v="${id}"><span class="ico">${VIEWS[id].icon}</span><span>${esc(t(VIEWS[id].title))}</span>
      ${id === 'alarms' ? '<b class="badge" id="navAlarmBadge"></b>' : ''}</a>`).join('')).join('');
  $('#lang').textContent = getLang() === 'th' ? 'EN' : 'TH';
  $('#demoBadge').hidden = !S.demo; $('#demoBadge').textContent = t('demo'); $('#demoBadge').title = t('demo_note');
  $('#adminBtn').title = S.admin ? `${t('admin')}: ${S.admin.user} — ${t('logout')}` : `${t('viewer')} — ${t('login')}`;
  $('#adminBtn').classList.toggle('on', !!S.admin);
  $('#plantName').textContent = S.data?.config?.plant?.name || '';
  setSoundBtn();
}

function route() {
  const id = (location.hash.replace(/^#\/?/, '') || 'sld').split('?')[0];
  const v = VIEWS[id] ? id : 'sld';
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  if (currentView?.destroy) currentView.destroy();
  current = v;
  const root = $('#view'); root.innerHTML = ''; root.className = `view v-${v}`;
  $('#viewTitle').textContent = t(VIEWS[v].title);
  currentView = VIEWS[v];
  try { currentView.render(root); } catch (e) { console.error(e); root.innerHTML = `<pre class="err">${esc(e.stack || e)}</pre>`; }
  document.body.classList.remove('nav-open');
}

function updateTop() {
  const d = S.data, al = d.alarms.filter(a => a.active);
  const nA = al.filter(a => a.severity >= 2).length, nW = al.filter(a => a.severity === 1).length;
  const un = al.filter(a => !a.acked_at);
  $('#cntA').textContent = nA; $('#cntW').textContent = nW;
  $('#cntA').parentElement.classList.toggle('blink', un.some(a => a.severity >= 2));
  $('#cntW').parentElement.classList.toggle('blink', un.some(a => a.severity === 1));
  const nb = $('#navAlarmBadge'); if (nb) { nb.textContent = un.length || ''; nb.hidden = !un.length; }
  // link / data age
  const up = S.status.uploader, lim = d.config.alarms.link_lost_min || 20;
  const fileTs = S.status['file:all_tags']?.data?.file_ts;
  const link = $('#link');
  if (!up) { link.className = 'link na'; link.innerHTML = `<i></i>${t('link_unknown')}`; }
  else {
    const lost = ageMin(up.updated_at) > lim;
    link.className = `link ${lost ? 'bad' : ageMin(fileTs) > d.config.alarms.stale_min ? 'warn' : 'ok'}`;
    link.innerHTML = `<i></i>${lost ? t('link_lost') : t('link_ok')} · ${t('data_age')} ${ageText(fileTs)}`;
    link.title = `uploader: ${fmtTime(up.updated_at)}\nall_tags.csv: ${fmtTime(fileTs)}`;
  }
  // alarm line (newest unacknowledged)
  const top = un.sort((a, b) => b.severity - a.severity || b.raised_at.localeCompare(a.raised_at))[0];
  const line = $('#alarmLine');
  line.className = `alarm-line ${top ? (top.severity >= 2 ? 'bad' : 'warn') : 'ok'}`;
  line.innerHTML = top ? `<b>${fmtTime(top.raised_at)}</b> <span>${esc(top.object)}</span> ${esc(tl(top, 'text'))}
     ${un.length > 1 ? `<em>+${un.length - 1}</em>` : ''}` : `<span>${S.demo ? esc(t('demo_note')) : '—'}</span>`;
}

// ---------------- alarm sound (new unacknowledged alarms)
let soundOn = localStorage.getItem('pv20.sound') !== '0', known = null, audio = null;
function setSoundBtn() { const b = $('#sound'); b.classList.toggle('off', !soundOn); b.title = t(soundOn ? 'sound_on' : 'sound_off'); }
function beep() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach(dt => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.06;
      o.connect(g).connect(audio.destination); o.start(audio.currentTime + dt); o.stop(audio.currentTime + dt + 0.18);
    });
  } catch { /* no audio */ }
}
function checkSound() {
  const ids = new Set(S.data.alarms.filter(a => a.active && !a.acked_at).map(a => a.id));
  if (known && soundOn && [...ids].some(i => !known.has(i))) beep();
  known = ids;
}

// ---------------- polling
let busy = false;
export async function refresh(full = false) {
  if (busy) return; busy = true;
  try {
    S.data = await S.src.load();
    S.loadedAt = new Date(); derive(); updateTop(); checkSound();
    if (full) route(); else if (currentView?.update) currentView.update();
    $('#err').hidden = true;
  } catch (e) {
    console.error(e); $('#err').hidden = false; $('#err').textContent = `⚠ ${e.message}`;
  } finally { busy = false; }
}
document.addEventListener('pv20-refresh', () => refresh());

// ---------------- admin login
function loginDialog() {
  if (S.admin) { S.admin = null; sessionStorage.removeItem('pv20.admin'); buildShell(); route(); toast(t('logout')); return; }
  const m = modal(t('login'), `<form class="form">
      <label>${t('admin_key')}<input type="password" name="k" autocomplete="current-password" required></label>
      <label>${t('your_name')}<input name="u" value="${esc(localStorage.getItem('pv20.user') || '')}" maxlength="40"></label>
      ${S.demo ? '<p class="muted">DEMO: key = <code>demo</code></p>' : ''}
      <div class="row-r"><button type="submit" class="primary">${t('ok')}</button></div></form>`);
  m.el.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const k = e.target.k.value, u = e.target.u.value.trim() || 'admin';
    try {
      await S.src.admin(k, 'check', {});
      S.admin = { key: k, user: u }; sessionStorage.setItem('pv20.admin', JSON.stringify(S.admin)); localStorage.setItem('pv20.user', u);
      m.close(); buildShell(); route(); toast(`${t('admin')}: ${u}`, 'ok');
    } catch (err) { toast(`${t('wrong_key')} (${err.message})`, 'bad'); }
  };
  m.el.querySelector('input').focus();
}
document.addEventListener('pv20-login', loginDialog);

// =====================================================================
async function boot() {
  setLang(getLang());
  const force = new URLSearchParams(location.search).get('demo');
  let cfg = null;
  if (force !== '1') {
    try { const r = await fetch('/api/config', { cache: 'no-store' }); if (r.ok) cfg = await r.json(); } catch { /* static hosting */ }
  }
  if (cfg && !cfg.demo && cfg.url && window.supabase) { S.src = createSupa(cfg); S.demo = false; }
  else {
    const b = await (await fetch('demo_bundle.json')).json();
    S.src = createDemo(b); S.demo = true;
  }
  try { S.admin = JSON.parse(sessionStorage.getItem('pv20.admin') || 'null'); } catch { S.admin = null; }
  await refresh();
  buildShell(); route();
  window.addEventListener('hashchange', route);
  $('#lang').onclick = () => { setLang(getLang() === 'th' ? 'en' : 'th'); buildShell(); route(); updateTop(); };
  $('#sound').onclick = () => { soundOn = !soundOn; localStorage.setItem('pv20.sound', soundOn ? '1' : '0'); setSoundBtn(); if (soundOn) beep(); };
  $('#adminBtn').onclick = loginDialog;
  $('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
  $('#alarmLine').onclick = () => { location.hash = '#/alarms'; };
  $('#counters').onclick = () => { location.hash = '#/alarms'; };
  setInterval(() => { $('#clock').textContent = fmtTime(new Date().toISOString()); }, 1000);
  setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
boot().catch(e => { document.body.innerHTML = `<pre class="err">${esc(e.stack || e)}</pre>`; });
