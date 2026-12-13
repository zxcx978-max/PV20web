// POST /api/ingest   header x-ingest-key: <INGEST_KEY>
// Body: { items: [ item, ... ] }   (or a single item)
//   { kind: 'tags',    src: 'all_tags'|'analytics'|'sensor', rows: [{tag, value, unit, ts}] }
//   { kind: 'bundle',  name: 'analytics', data: {...} }          (JSON from dashboard.html)
//   { kind: 'status',  component: 'uploader'|'heartbeat'|..., data: {...} }
//   { kind: 'history', rows: [{signal, ts, value}] }              (backfill, raw 5-min)
//   { kind: 'hourly',  rows: [{signal, ts, avg, min?, max?, n?}] } (hourly history, kept forever)
//   { kind: 'daily',   rows: [{signal, day, avg, min?, max?, sum?, n?}] } (daily history, kept forever)
//   { kind: 'rollup',  from, to }                                  (raw -> hourly -> daily for that period)
import { handler, requireKey, body, db, httpError, resolveSignal, BY_ID, loadConfig, putBundle,
         evaluateTagAlarms, syncAlarms, logEvent } from './_lib.js';

const TAG_SCOPE = ['DATA_', 'STR_DEV', 'INV_TEMP', 'GRID_', 'ANA:'];
const num = v => (v === null || v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
const HOUR_TAG = /^hour\.(\d{1,2})$/i;
/** Bangkok calendar date + hour of an ISO time */
export function bkkParts(iso) {
  const d = new Date(new Date(iso).getTime() + 7 * 36e5);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}

export function cleanHourly(rows) {
  const out = new Map();
  for (const r of rows || []) {
    if (!r || !BY_ID[r.signal]) continue;
    const t = new Date(r.ts); if (Number.isNaN(t.getTime())) continue;
    t.setUTCMinutes(0, 0, 0);
    const avg = num(r.avg ?? r.value); if (avg === null) continue;
    const o = { signal: r.signal, ts: t.toISOString(), avg, min: num(r.min) ?? avg, max: num(r.max) ?? avg,
      n: Math.max(1, Math.min(32767, Math.round(num(r.n) ?? 1))) };
    out.set(`${o.signal}|${o.ts}`, o);
  }
  return [...out.values()];
}
export function cleanDaily(rows) {
  const out = new Map();
  for (const r of rows || []) {
    if (!r || !BY_ID[r.signal] || !/^\d{4}-\d\d-\d\d$/.test(String(r.day || ''))) continue;
    const avg = num(r.avg ?? r.value); if (avg === null) continue;
    const o = { signal: r.signal, day: r.day, avg, min: num(r.min) ?? avg, max: num(r.max) ?? avg, sum: num(r.sum) ?? avg,
      n: Math.max(1, Math.min(32767, Math.round(num(r.n) ?? 1))) };
    out.set(`${o.signal}|${o.day}`, o);
  }
  return [...out.values()];
}
async function upsertChunks(D, table, rows, onConflict) {
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await D.from(table).upsert(rows.slice(i, i + 1000), { onConflict });
    if (error) throw error;
  }
}
async function rollup(D, from, to) {
  const { data, error } = await D.rpc('pv20_rollup', { p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString() });
  if (error) { console.error('rollup', error.message); return { error: error.message }; }
  return data;
}

export default handler(async (req) => {
  if (req.method !== 'POST') throw httpError(405, 'POST only');
  requireKey(req, 'x-ingest-key', 'INGEST_KEY');
  const b = await body(req);
  const items = Array.isArray(b.items) ? b.items : [b];
  const D = db();
  const result = [];
  let tagsChanged = false;

  for (const it of items) {
    if (it.kind === 'tags') {
      const rows = (it.rows || []).filter(r => r && r.tag);
      if (!rows.length) { result.push({ kind: 'tags', n: 0 }); continue; }
      const now = new Date().toISOString();
      const latest = rows.map(r => {
        const s = resolveSignal(r.tag);
        const v = r.value === '' || r.value === null || r.value === undefined ? null : Number(r.value);
        return { tag: String(r.tag).slice(0, 120), signal: s ? s.id : null,
          value: Number.isFinite(v) ? v : null, unit: r.unit ?? null, ts: r.ts || now, src: it.src || 'all_tags',
          updated_at: now };
      });
      // keep the previous value when the CSV cell is empty (same as the SCIL reader)
      const withValue = latest.filter(r => r.value !== null);
      const empty = latest.filter(r => r.value === null).map(r => ({ ...r, value: undefined }));
      if (withValue.length) {
        const { error } = await D.from('tags_latest').upsert(withValue);
        if (error) throw error;
      }
      for (const r of empty) {
        const { value, ...rest } = r;
        await D.from('tags_latest').upsert(rest, { onConflict: 'tag', ignoreDuplicates: true });
      }
      // history for selected signals (rounded to the minute)
      const hist = [];
      const seen = new Set();
      for (const r of withValue) {
        if (!r.signal || !BY_ID[r.signal]?.hist || seen.has(r.signal)) continue;
        seen.add(r.signal);
        const t = new Date(r.ts); t.setSeconds(0, 0);
        hist.push({ signal: r.signal, ts: t.toISOString(), value: r.value });
      }
      if (hist.length) {
        const { error } = await D.from('signal_history').upsert(hist, { onConflict: 'signal,ts' });
        if (error) console.error('history', error.message);
      }
      // hourly energy (hour.00..hour.23 of today) and daily signals (weather.*) -> long-term tables
      const hourly = [], daily = [];
      for (const r of withValue) {
        const m = HOUR_TAG.exec(r.tag), p = bkkParts(r.ts);
        if (m) {
          const h = Number(m[1]);
          if (h <= p.hour) hourly.push({ signal: 'hour_kwh', ts: `${p.day}T${String(h).padStart(2, '0')}:00:00+07:00`, avg: r.value });
        } else if (r.signal && BY_ID[r.signal]?.res === 'day') daily.push({ signal: r.signal, day: p.day, avg: r.value });
      }
      let roll = null;
      try {
        if (hourly.length) await upsertChunks(D, 'signal_hourly', cleanHourly(hourly), 'signal,ts');
        if (daily.length) await upsertChunks(D, 'signal_daily', cleanDaily(daily), 'signal,day');
        if (hist.length) roll = await rollup(D, Date.now() - 2 * 36e5, Date.now() + 60e3);
        if (hourly.length && !hist.length) roll = await rollup(D, Date.now() - 36e5, Date.now() + 60e3);
      } catch (e) { console.error('long-term history', e.message); roll = { error: e.message }; }
      const fileTs = it.file_ts || rows.map(r => r.ts).filter(Boolean).sort().pop() || now;
      await D.from('system_status').upsert({ component: `file:${it.src || 'all_tags'}`,
        data: { file_ts: fileTs, rows: rows.length, mtime: it.mtime || null }, updated_at: now });
      tagsChanged = true;
      result.push({ kind: 'tags', n: withValue.length, hist: hist.length, hourly: hourly.length, daily: daily.length, roll,
        unmapped: latest.filter(r => !r.signal && it.src === 'all_tags').length });
    } else if (it.kind === 'bundle') {
      if (!it.name || typeof it.data !== 'object') throw httpError(400, 'bundle needs name + data');
      await putBundle(String(it.name).slice(0, 60), it.data);
      result.push({ kind: 'bundle', name: it.name });
    } else if (it.kind === 'status') {
      if (!it.component) throw httpError(400, 'status needs component');
      const { error } = await D.from('system_status').upsert({ component: String(it.component).slice(0, 60),
        data: it.data || {}, updated_at: new Date().toISOString() });
      if (error) throw error;
      if (it.component === 'uploader') {
        // link is back -> clear LINK_LOST raised by pg_cron
        await syncAlarms(['LINK_LOST'], []);
        if (it.data?.event === 'start') await logEvent({ object: 'PV20 Edge PC', state: 'INFO',
          message_th: `เริ่มตัวส่งข้อมูล (${it.data.host || 'edge'})`, message_en: `Uploader started (${it.data.host || 'edge'})`,
          severity: 0, user_name: 'system' });
        tagsChanged = true;   // re-check staleness on every heartbeat
      }
      result.push({ kind: 'status', component: it.component });
    } else if (it.kind === 'history') {
      const rows = (it.rows || []).filter(r => r.signal && BY_ID[r.signal] && Number.isFinite(Number(r.value)))
        .map(r => ({ signal: r.signal, ts: new Date(r.ts).toISOString(), value: Number(r.value) }));
      for (let i = 0; i < rows.length; i += 1000) {
        const { error } = await D.from('signal_history').upsert(rows.slice(i, i + 1000), { onConflict: 'signal,ts' });
        if (error) throw error;
      }
      result.push({ kind: 'history', n: rows.length });
    } else if (it.kind === 'hourly') {
      const rows = cleanHourly(it.rows);
      await upsertChunks(D, 'signal_hourly', rows, 'signal,ts');
      result.push({ kind: 'hourly', n: rows.length });
    } else if (it.kind === 'daily') {
      const rows = cleanDaily(it.rows);
      await upsertChunks(D, 'signal_daily', rows, 'signal,day');
      result.push({ kind: 'daily', n: rows.length });
    } else if (it.kind === 'rollup') {
      const from = new Date(it.from), to = new Date(it.to || Date.now());
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to - from > 62 * 864e5 || to <= from)
        throw httpError(400, 'rollup needs from/to, at most 62 days');
      result.push({ kind: 'rollup', ...(await rollup(D, from, to)) });
    } else {
      result.push({ kind: it.kind, error: 'unknown kind' });
    }
  }

  let alarms = null;
  if (tagsChanged) {
    const cfg = await loadConfig();
    const { data: all, error } = await D.from('tags_latest').select('tag,signal,value,ts,src');
    if (error) throw error;
    const sig = {}, ana = {};
    for (const r of all) {
      if (r.src === 'analytics') ana[r.tag] = r.value;
      else if (r.signal && r.src === 'all_tags') sig[r.signal] = { value: r.value, ts: r.ts };
    }
    const { data: f } = await D.from('system_status').select('data').eq('component', 'file:all_tags').maybeSingle();
    alarms = await syncAlarms(TAG_SCOPE, evaluateTagAlarms(sig, ana, cfg, new Date(), f?.data?.file_ts));
  }
  return { ok: true, result, alarms };
});
