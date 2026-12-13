// POST /api/thermal   header x-device-key: <DEVICE_KEY>  (the uploader may also use x-ingest-key)
// Body: { device: 'cam1', ts?: ISO, temps: [768 numbers] | [[32 numbers] x 24], w?: 32, h?: 24, note?: '' }
//   ESP32 can POST directly, the edge uploader forwards files from the thermal inbox folder.
import { handler, requireKey, body, db, httpError, loadConfig, analyzeThermal, thermalAlarmConds,
         syncAlarms } from './_lib.js';

export const T_MIN = -40, T_MAX = 300;

/** Normalise the temps payload -> { temps: number[], w, h } or throw 400 */
export function parseFrame(b) {
  let { temps, w, h } = b;
  if (typeof temps === 'string') temps = temps.split(/[\s,;]+/).filter(Boolean).map(Number);
  if (!Array.isArray(temps) || !temps.length) throw httpError(400, 'temps missing');
  if (Array.isArray(temps[0])) {             // 2D rows
    h = temps.length; w = temps[0].length;
    if (temps.some(r => !Array.isArray(r) || r.length !== w)) throw httpError(400, 'rows have different length');
    temps = temps.flat();
  }
  temps = temps.map(Number);
  if (!w || !h) {
    if (temps.length === 768) { w = 32; h = 24; }
    else throw httpError(400, 'give w and h (or 768 values for MLX90640 32x24)');
  }
  w = Number(w); h = Number(h);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 2 || h < 2 || w * h > 4096) throw httpError(400, 'bad w/h');
  if (temps.length !== w * h) throw httpError(400, `expected ${w * h} values, got ${temps.length}`);
  const bad = temps.findIndex(t => !Number.isFinite(t) || t < T_MIN || t > T_MAX);
  if (bad >= 0) throw httpError(400, `value #${bad} out of range ${T_MIN}..${T_MAX} °C`);
  return { temps, w, h };
}

export function parseTs(ts) {
  if (!ts) return new Date().toISOString();
  const d = typeof ts === 'number' ? new Date(ts < 1e12 ? ts * 1000 : ts) : new Date(ts);
  if (Number.isNaN(d.getTime())) throw httpError(400, 'bad ts');
  // an ESP32 without NTP sends 1970 -> use server time
  if (d.getFullYear() < 2020 || d.getTime() > Date.now() + 36e5) return new Date().toISOString();
  return d.toISOString();
}

export default handler(async (req) => {
  if (req.method !== 'POST') throw httpError(405, 'POST only');
  const by = requireKey(req, 'x-device-key', 'DEVICE_KEY', 'INGEST_KEY');
  const b = await body(req);
  const device = String(b.device || 'cam1').replace(/[^\w.-]/g, '').slice(0, 40) || 'cam1';
  const { temps, w, h } = parseFrame(b);
  const ts = parseTs(b.ts);
  const cfg = await loadConfig();
  const devCfg = cfg.thermal.devices?.[device] || null;
  const an = analyzeThermal(temps, w, h, cfg, devCfg);

  const row = { device, ts, w, h, temps_x10: temps.map(t => Math.round(t * 10)),
    tmin: an.tmin, tmax: an.tmax, tmean: an.tmean, tmedian: an.tmedian, max_dt: an.max_dt,
    severity: an.severity, hotspots: an.hotspots, marks: [], string_no: devCfg?.string ?? null,
    note: b.note ? String(b.note).slice(0, 200) : (by === 'INGEST_KEY' ? 'edge inbox' : null) };
  const { data: ins, error } = await db().from('thermal_frames').insert(row).select('id').single();
  if (error) throw error;

  // camera heartbeat for System Overview
  await db().from('system_status').upsert({ component: `thermal:${device}`,
    data: { last_frame: ts, frame_id: ins.id, tmax: an.tmax, max_dt: an.max_dt, severity: an.severity,
            via: by === 'DEVICE_KEY' ? 'device' : 'edge', rssi: b.rssi ?? null, fw: b.fw ?? null },
    updated_at: new Date().toISOString() });

  const alarms = await syncAlarms([`HOTSPOT:${device}`], thermalAlarmConds(device, an, devCfg));
  return { ok: true, id: ins.id, analysis: { ...an, hotspots: an.hotspots.length }, alarms };
});
