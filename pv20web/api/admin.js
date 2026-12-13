// POST /api/admin   header x-admin-key: <ADMIN_KEY>
// Body: { action, user?, ... }
//   check                                   -> verify the key (login box)
//   ack      { id } | { all: true }          -> acknowledge alarm(s)
//   mark     { frame_id, marks: [{x,y,severity,note}] }  -> manual hotspot marks on a thermal frame
//   settings { value: {...} }                -> save config (merged over DEFAULT_CONFIG)
//   preset_save   { preset: {id?, th, en, folder, spec} } -> shared trend preset (History page)
//   preset_delete { id }                                 -> remove a shared trend preset
import { handler, requireKey, body, db, httpError, loadConfig, mergeConfig, logEvent,
         analyzeThermal, thermalAlarmConds, syncAlarms } from './_lib.js';
import { cleanPreset } from '../public/trendspec.js';

export function cleanMarks(marks, w = 32, h = 24) {
  if (!Array.isArray(marks)) throw httpError(400, 'marks must be an array');
  if (marks.length > 50) throw httpError(400, 'too many marks');
  return marks.map(m => {
    const x = Math.round(Number(m.x)), y = Math.round(Number(m.y));
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= w || y >= h) throw httpError(400, 'mark outside frame');
    const severity = [0, 1, 2].includes(Number(m.severity)) ? Number(m.severity) : 1;
    return { x, y, severity, note: m.note ? String(m.note).slice(0, 120) : '', panel: m.panel ?? null };
  });
}

export function validateSettings(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw httpError(400, 'value must be an object');
  const s = JSON.stringify(v);
  if (s.length > 20000) throw httpError(400, 'settings too large');
  const m = mergeConfig(v);
  const A = m.alarms;
  for (const k of ['stale_min', 'link_lost_min', 'persist_samples', 'string_dev_pct', 'inv_temp_warn',
                   'inv_temp_alarm', 'v_nom', 'v_tol_pct', 'hz_min', 'hz_max', 'hotspot_dt_warn', 'hotspot_dt_alarm']) {
    if (!Number.isFinite(Number(A[k]))) throw httpError(400, `alarms.${k} must be a number`);
  }
  if (A.inv_temp_alarm < A.inv_temp_warn) throw httpError(400, 'inv_temp_alarm < inv_temp_warn');
  if (A.hotspot_dt_alarm < A.hotspot_dt_warn) throw httpError(400, 'hotspot_dt_alarm < hotspot_dt_warn');
  if (A.hz_min >= A.hz_max) throw httpError(400, 'hz_min >= hz_max');
  return v;
}

export default handler(async (req) => {
  if (req.method !== 'POST') throw httpError(405, 'POST only');
  requireKey(req, 'x-admin-key', 'ADMIN_KEY');
  const b = await body(req);
  const user = String(b.user || 'admin').slice(0, 40);
  const D = db();
  const now = new Date().toISOString();

  switch (b.action) {
    case 'check': return { ok: true };

    case 'ack': {
      let q = D.from('alarms').update({ acked_at: now, acked_by: user }).is('acked_at', null);
      if (b.all) q = q.eq('active', true);
      else if (Number.isInteger(Number(b.id)) && b.id !== undefined) q = q.eq('id', Number(b.id));
      else throw httpError(400, 'ack needs id or all');
      const { data, error } = await q.select('id,object,text_th,text_en');
      if (error) throw error;
      for (const a of data || []) await logEvent({ object: a.object, state: 'ACK', message_th: `รับทราบ: ${a.text_th}`,
        message_en: `Acknowledged: ${a.text_en}`, severity: 0, user_name: user, alarm_id: a.id });
      return { ok: true, acked: (data || []).length };
    }

    case 'mark': {
      const id = Number(b.frame_id);
      if (!Number.isInteger(id)) throw httpError(400, 'frame_id missing');
      const { data: f, error } = await D.from('thermal_frames').select('id,device,ts,w,h,temps_x10').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!f) throw httpError(404, 'frame not found');
      const marks = cleanMarks(b.marks, f.w, f.h).map(m => ({ ...m, t: f.temps_x10[m.y * f.w + m.x] / 10, by: user }));
      const { error: e2 } = await D.from('thermal_frames').update({ marks }).eq('id', id);
      if (e2) throw e2;
      await logEvent({ object: `Thermal ${f.device}`, state: 'INFO', message_th: `มาร์ก hotspot ${marks.length} จุด (เฟรม #${id})`,
        message_en: `Marked ${marks.length} hotspot(s) (frame #${id})`, severity: 0, user_name: user });
      // re-evaluate the alarm only if this is the newest frame of that camera
      const { data: newest } = await D.from('thermal_frames').select('id').eq('device', f.device)
        .order('ts', { ascending: false }).limit(1).maybeSingle();
      let alarms = null;
      if (newest?.id === id) {
        const cfg = await loadConfig();
        const devCfg = cfg.thermal.devices?.[f.device] || null;
        const an = analyzeThermal(f.temps_x10.map(t => t / 10), f.w, f.h, cfg, devCfg);
        alarms = await syncAlarms([`HOTSPOT:${f.device}`], thermalAlarmConds(f.device, an, devCfg, marks));
      }
      return { ok: true, marks: marks.length, alarms };
    }

    case 'settings': {
      const value = validateSettings(b.value);
      const { error } = await D.from('settings').upsert({ key: 'config', value, updated_at: now });
      if (error) throw error;
      await logEvent({ object: 'Settings', state: 'INFO', message_th: 'แก้ไขค่าตั้งระบบ', message_en: 'Settings changed',
        severity: 0, user_name: user });
      return { ok: true, config: mergeConfig(value) };
    }

    case 'preset_save': {
      let p;
      try { p = cleanPreset(b.preset); } catch (e) { throw httpError(400, e.message); }
      const row = { name_th: p.th, name_en: p.en, folder: p.folder, spec: p.spec, updated_at: now };
      const id = Number(b.preset?.id);
      let q;
      if (Number.isInteger(id) && id > 0) q = D.from('trend_presets').update(row).eq('id', id);
      else {
        const { count } = await D.from('trend_presets').select('id', { count: 'exact', head: true });
        if ((count || 0) >= 200) throw httpError(400, 'too many shared presets (200)');
        q = D.from('trend_presets').insert({ ...row, created_by: user });
      }
      const { data, error } = await q.select('id').single();
      if (error) throw error;
      await logEvent({ object: 'Trends', state: 'INFO', message_th: `บันทึกเทรนด์ "${p.th}"`, message_en: `Saved trend "${p.en}"`,
        severity: 0, user_name: user });
      return { ok: true, id: data.id };
    }

    case 'preset_delete': {
      const id = Number(b.id);
      if (!Number.isInteger(id)) throw httpError(400, 'id missing');
      const { data, error } = await D.from('trend_presets').delete().eq('id', id).select('name_th,name_en');
      if (error) throw error;
      if (!data?.length) throw httpError(404, 'preset not found');
      await logEvent({ object: 'Trends', state: 'INFO', message_th: `ลบเทรนด์ "${data[0].name_th}"`,
        message_en: `Deleted trend "${data[0].name_en || data[0].name_th}"`, severity: 0, user_name: user });
      return { ok: true };
    }

    default: throw httpError(400, 'unknown action');
  }
});
