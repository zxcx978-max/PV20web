// Shared helpers for the API routes (files starting with "_" are not routes on Vercel)
import { createClient } from '@supabase/supabase-js';
import { resolveSignal, BY_ID, mergeConfig } from '../public/signals.js';
import { evaluateTagAlarms, analyzeThermal, thermalAlarmConds } from '../public/analysis.js';

export { resolveSignal, BY_ID, mergeConfig, evaluateTagAlarms, analyzeThermal, thermalAlarmConds };

let _db = null;
/** tests only: inject a fake client */
export function _setDb(x) { _db = x; }
export function db() {
  if (_db) return _db;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw httpError(500, 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set');
  _db = createClient(url, key, { auth: { persistSession: false } });
  return _db;
}

export function httpError(code, msg) { const e = new Error(msg); e.code = code; return e; }

// constant-time compare
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  let r = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return r === 0;
}
export function requireKey(req, header, ...envNames) {
  const got = req.headers[header];
  for (const n of envNames) if (process.env[n] && same(got, process.env[n])) return n;
  throw httpError(401, 'unauthorized');
}

export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}

export function handler(fn) {
  return async (req, res) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.status(200).json(out ?? { ok: true });
    } catch (e) {
      const code = e.code && Number.isInteger(e.code) ? e.code : 500;
      if (code === 500) console.error(e);
      res.status(code).json({ ok: false, error: e.message });
    }
  };
}

export async function loadConfig() {
  const { data } = await db().from('settings').select('value').eq('key', 'config').maybeSingle();
  return mergeConfig(data?.value);
}

export async function getBundle(name) {
  const { data } = await db().from('bundles').select('data').eq('name', name).maybeSingle();
  return data?.data ?? null;
}
export async function putBundle(name, data) {
  const { error } = await db().from('bundles').upsert({ name, data, updated_at: new Date().toISOString() });
  if (error) throw error;
}

export async function logEvent(ev) {
  const { error } = await db().from('events').insert(ev);
  if (error) console.error('event insert', error.message);
}

/**
 * Bring the alarms table in line with the current conditions.
 * scope   : key prefixes this evaluation is responsible for (others are left untouched)
 * conds   : output of evaluate*()
 */
export async function syncAlarms(scope, conds) {
  const D = db();
  const inScope = k => scope.some(p => k === p || k.startsWith(p));
  const state = (await getBundle('alarm_state')) || {};
  const { data: active, error } = await D.from('alarms').select('*').eq('active', true);
  if (error) throw error;
  const act = new Map((active || []).filter(a => inScope(a.key)).map(a => [a.key, a]));
  const seen = new Set();
  const raised = [], cleared = [];

  for (const c of conds) {
    if (!inScope(c.key)) continue;
    seen.add(c.key);
    state[c.key] = (state[c.key] || 0) + 1;
    const cur = act.get(c.key);
    if (cur) {
      if (cur.severity !== c.severity) {
        await D.from('alarms').update({ severity: c.severity, value: c.value, text_th: c.th, text_en: c.en,
          limit_txt: c.limit, acked_at: null, acked_by: null }).eq('id', cur.id);
        await logEvent({ object: c.object, state: c.severity === 2 ? 'ALARM' : 'WARNING', message_th: c.th,
          message_en: c.en, severity: c.severity, alarm_id: cur.id });
      } else {
        await D.from('alarms').update({ value: c.value, text_th: c.th, text_en: c.en }).eq('id', cur.id);
      }
      continue;
    }
    if (state[c.key] < (c.persist || 1)) continue;   // not persistent enough yet
    const { data: ins, error: e2 } = await D.from('alarms').insert({ key: c.key, object: c.object, text_th: c.th,
      text_en: c.en, severity: c.severity, value: c.value, limit_txt: c.limit }).select('id').single();
    if (e2) { console.error('alarm insert', e2.message); continue; }
    raised.push(c.key);
    await logEvent({ object: c.object, state: c.severity === 2 ? 'ALARM' : 'WARNING', message_th: c.th,
      message_en: c.en, severity: c.severity, alarm_id: ins.id });
  }
  for (const k of Object.keys(state)) if (inScope(k) && !seen.has(k)) delete state[k];
  for (const [k, a] of act) {
    if (seen.has(k)) continue;
    await D.from('alarms').update({ active: false, cleared_at: new Date().toISOString() }).eq('id', a.id);
    cleared.push(k);
    await logEvent({ object: a.object, state: 'NORMAL', message_th: `กลับสู่ปกติ: ${a.text_th}`,
      message_en: `Returned to normal: ${a.text_en}`, severity: 0, alarm_id: a.id });
  }
  await putBundle('alarm_state', state);
  return { raised, cleared };
}

