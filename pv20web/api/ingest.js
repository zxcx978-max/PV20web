// POST /api/ingest   header x-ingest-key: <INGEST_KEY>
// Body: { items: [ item, ... ] }   (or a single item)
//   { kind: 'tags',    src: 'all_tags'|'analytics'|'sensor', rows: [{tag, value, unit, ts}] }
//   { kind: 'bundle',  name: 'analytics', data: {...} }          (JSON from dashboard.html)
//   { kind: 'status',  component: 'uploader'|'heartbeat'|..., data: {...} }
//   { kind: 'history', rows: [{signal, ts, value}] }              (backfill)
import { handler, requireKey, body, db, httpError, resolveSignal, BY_ID, loadConfig, putBundle,
         evaluateTagAlarms, syncAlarms, logEvent } from './_lib.js';

const TAG_SCOPE = ['DATA_', 'STR_DEV', 'INV_TEMP', 'GRID_', 'ANA:'];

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
      const fileTs = it.file_ts || rows.map(r => r.ts).filter(Boolean).sort().pop() || now;
      await D.from('system_status').upsert({ component: `file:${it.src || 'all_tags'}`,
        data: { file_ts: fileTs, rows: rows.length, mtime: it.mtime || null }, updated_at: now });
      tagsChanged = true;
      result.push({ kind: 'tags', n: withValue.length, hist: hist.length,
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
