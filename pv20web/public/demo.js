// =====================================================================
// โหมด DEMO — สร้างข้อมูลจำลองที่มีโครงสร้างเหมือนตาราง Supabase
// ค่าวิเคราะห์/พยากรณ์ทั้งหมดมาจาก demo_bundle.json (ผลจริงของระบบ analytics 13 ธ.ค. 2569)
// ค่าอินเวอร์เตอร์ / ประวัติ / ภาพความร้อน เป็นค่าจำลองตามเส้นโค้งพยากรณ์
// =====================================================================
import { SIGNALS, mergeConfig } from './signals.js';
import { evaluateTagAlarms, analyzeThermal, thermalAlarmConds } from './analysis.js';

const SAMPLE_STATUS = {
  heartbeat: { models: { last_ok: '2026-12-12T19:34:19', last_rc: 0, fails_in_row: 0, duration_s: 1.0, model_version: 'api_baseline' },
    daily: { last_ok: '2026-12-13T00:20:27', last_rc: 0, fails_in_row: 0, duration_s: 18.4, model_version: 'api_baseline' },
    hourly: { last_ok: '2026-12-13T13:01:25', last_rc: 0, fails_in_row: 0, duration_s: 15.6, model_version: 'api_20261213_013231_train' },
    train: { last_ok: '2026-12-13T01:32:31', last_rc: 0, fails_in_row: 0, duration_s: 149.6, model_version: 'api_20261213_013231_train' } },
  wx_status: { provider: 'open-meteo', last_run: '2026-12-12T19:22:24', forecast: { ok_at: '2026-12-12T19:22:24', fails: 0, rows: 360 } },
  model_monitor: { at: '2026-12-13T00:20:21', days: 4, drift: false, why: 'ok over 4 days', mae_daily: 12.94, bias_pct: -13.51,
    backtest_mae_daily: 9.34, mae_ratio: 1.386 },
  watchdog: { at: '2026-12-13T13:15:02', ok: true, checks: { hourly: 'ok', daily: 'ok', weather: 'stale 17.6 h' } },
  maint_events: { rows: [
    ['string_status', '2026-01-24', '2026-01-27', 4, 23.8], ['string_status', '2026-05-16', '2026-05-22', 7, 127.9],
    ['string_status', '2026-06-01', '2026-08-30', 91, 1890.3], ['string_status', '2026-09-03', '2026-09-15', 13, 275.6],
    ['soiling_status', '2025-12-19', '2025-12-24', 6, 110.1], ['soiling_status', '2025-12-28', '2026-01-03', 7, 85.9],
    ['soiling_status', '2026-12-05', '2026-12-09', 5, 38.0], ['data_status', '2026-08-28', '2026-08-29', 2, 128.1],
    ['data_status', '2026-10-10', '2026-10-10', 1, 67.5], ['data_status', '2026-10-13', '2026-10-13', 1, 87.1]]
    .map(([indicator, start, end, days, lost_kwh]) => ({ indicator, start, end, days, lost_kwh })) },
};

// deterministic noise
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = (t, k = 1) => Math.sin(t / 7.3e5 * k) * 0.5 + Math.sin(t / 2.1e6 * k + 1.3) * 0.3 + Math.sin(t / 3.3e5) * 0.2;
const bkkHour = d => ((d.getUTCHours() + 7) % 24) + d.getUTCMinutes() / 60;
const bkkDate = d => new Date(d.getTime() + 7 * 36e5).toISOString().slice(0, 10);

export function createDemo(bundle) {
  const cfg = mergeConfig(JSON.parse(localStorage.getItem('pv20.demo.settings') || 'null'));
  const prof = new Array(24).fill(0);                 // P50 profile of the bundle day (kW)
  bundle.fc_hourly.slice(0, 24).forEach(r => { prof[+r[0].slice(11, 13)] = r[2]; });
  const profKwh = prof.reduce((a, b) => a + b, 0);
  const dayKwh = Object.fromEntries((bundle.hist?.kwh || []).map(([d, v]) => [d, v]));
  const histDates = (bundle.hist?.kwh || []).map(r => r[0]);
  const todayStr = bkkDate(new Date());

  /** simulated AC power (kW) at time t */
  function acAt(ms) {
    const d = new Date(ms); const h = bkkHour(d); const i = Math.floor(h), f = h - i;
    const base = prof[i] * (1 - f) + (prof[(i + 1) % 24] || 0) * f;
    const ds = bkkDate(d);
    let scale = 1.3;
    if (ds !== todayStr) {   // map past days onto the analytics history (same offset back from its last day)
      const back = Math.round((Date.parse(todayStr) - Date.parse(ds)) / 864e5);
      const ref = histDates[histDates.length - back];
      scale = ref && dayKwh[ref] ? dayKwh[ref] / profKwh : 1.1;
    }
    const cloud = 1 - Math.max(0, noise(ms, 1.7)) * 0.25;
    return Math.max(0, Math.min(17.5, base * scale * cloud));
  }
  const DEV = [-0.003, -0.012, 0.065, -0.001];
  function valuesAt(ms) {
    const ac = acAt(ms), on = ac > 0.05, n = noise(ms);
    const dc = on ? ac / 0.977 : 0;
    const v = {};
    v.ac_kw = ac; v.dc_kw = dc; v.q_kvar = on ? 0.05 * n : 0; v.pf = on ? 0.999 : 0; v.hz = on ? 50 + 0.03 * n : 0;
    ['va', 'vb', 'vc'].forEach((k, i) => v[k] = on ? 231 + 2.2 * Math.sin(ms / 4e6 + i) : 0);
    v.vab = v.va * 1.732; v.vbc = v.vb * 1.732; v.vca = v.vc * 1.732;
    ['ia', 'ib', 'ic'].forEach((k, i) => v[k] = ac * 1000 / 3 / (v[['va', 'vb', 'vc'][i]] || 230));
    const vs = on ? 590 - 25 * (ac / 15) + 6 * n : 0;
    const share = DEV.map(x => 1 + x); const sum = share.reduce((a, b) => a + b, 0);
    for (let s = 1; s <= 4; s++) { v[`pv${s}_v`] = vs ? vs + s : 0; v[`pv${s}_i`] = vs ? dc * 1000 * share[s - 1] / sum / vs : 0; }
    v.inv_temp = 29 + 2.2 * ac + 1.5 * n; v.eff = on ? 97.7 + 0.2 * n : 0; v.inv_state = on ? 512 : 40960;
    v.exp_kw = ac / 0.82; v.data_valid = 1;
    return v;
  }
  function dayEnergy(ms) {
    const d0 = Date.parse(bkkDate(new Date(ms)) + 'T00:00:00+07:00'); let e = 0;
    for (let t = d0; t < ms; t += 3e5) e += acAt(t) * (5 / 60);
    return e;
  }

  // ---------------- thermal frames
  function makeFrame(ms, spot) {
    const W = 32, H = 24, temps = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let t = y < 4 ? 27 + y * 0.6 : y > 20 ? 33 : 41.5;
      if (y >= 4 && y <= 20 && (x % 16 === 0)) t -= 2.5;                 // frame gaps
      if (y >= 4 && y <= 20) t += (x / W) * 1.2 + (rnd() - 0.5) * 0.8;
      else t += (rnd() - 0.5) * 0.6;
      if (spot) { const d2 = (x - spot.x) ** 2 + (y - spot.y) ** 2; t += spot.dt * Math.exp(-d2 / spot.r); }
      temps.push(+t.toFixed(1));
    }
    return { temps, w: W, h: H, ts: new Date(ms).toISOString() };
  }
  const now = Date.now();
  const frames = [];
  const plan = [[-6, null], [-5, null], [-4, null], [-3, { x: 21, y: 12, dt: 9, r: 1.2 }], [-2, { x: 21, y: 12, dt: 14, r: 1.4 }],
                [-1, { x: 21, y: 12, dt: 18, r: 1.5 }], [0, { x: 21, y: 12, dt: 24, r: 1.6 }]];
  let id = 100;
  for (const [day, spot] of plan) {
    const d = new Date(now + day * 864e5); d.setUTCHours(5, 30, 0, 0);
    if (d.getTime() > now) d.setTime(now - 20 * 60e3);
    const f = makeFrame(d.getTime(), spot);
    const dev = cfg.thermal.devices.cam1;
    const an = analyzeThermal(f.temps, f.w, f.h, cfg, dev);
    frames.push({ id: ++id, device: 'cam1', ts: f.ts, w: f.w, h: f.h, temps_x10: f.temps.map(x => Math.round(x * 10)),
      ...an, marks: day === -1 ? [{ x: 22, y: 13, severity: 1, note: 'ขั้วต่อ MC4 ร้อน', panel: 13, by: 'demo', t: 52.1 }] : [],
      string_no: dev.string, note: 'DEMO' });
  }
  frames.reverse();

  // ---------------- state
  const S = { tags: [], bundles: { analytics: bundle }, status: [], alarms: [], events: [], frames, config: cfg };

  function refreshLive() {
    const t = Date.now(); const v = valuesAt(t); const ts = new Date(t - 90e3).toISOString();
    const rows = [];
    for (const s of SIGNALS) {
      if (s.g === 'sens' || s.g === 'ana' || s.g === 'wx') continue;
      if (v[s.id] === undefined) continue;
      rows.push({ tag: s.aliases[0], signal: s.id, value: +v[s.id].toFixed(s.dp + 1), unit: s.unit, ts, src: 'all_tags' });
    }
    const e = dayEnergy(t);
    rows.push({ tag: 'plant.day_power', signal: 'plant_day_kwh', value: +e.toFixed(2), unit: 'kWh', ts, src: 'all_tags' },
      { tag: 'inv.day_cap', signal: 'inv_day_kwh', value: +(e * 1.01).toFixed(2), unit: 'kWh', ts, src: 'all_tags' },
      { tag: 'plant.month_power', signal: 'plant_month_kwh', value: +(1080 + e).toFixed(1), unit: 'kWh', ts, src: 'all_tags' },
      { tag: 'plant.total_power', signal: 'plant_total_kwh', value: +(131250 + e).toFixed(0), unit: 'kWh', ts, src: 'all_tags' },
      { tag: 'inv.total_energy', signal: 'inv_total_kwh', value: +(132060 + e).toFixed(0), unit: 'kWh', ts, src: 'all_tags' },
      { tag: 'plant.real_health_state', signal: 'plant_health', value: 3, unit: '', ts, src: 'all_tags' },
      { tag: 'energy.yesterday', signal: 'yday_kwh', value: 60.4, unit: 'kWh', ts, src: 'all_tags' },
      { tag: 'energy.avg_7d', signal: 'avg7_kwh', value: 63.1, unit: 'kWh', ts, src: 'all_tags' },
      { tag: 'weather.temp_max', signal: 'wx_tmax', value: 32.4, unit: '°C', ts, src: 'all_tags' },
      { tag: 'weather.temp_min', signal: 'wx_tmin', value: 22.1, unit: '°C', ts, src: 'all_tags' },
      { tag: 'weather.solar_MJ', signal: 'wx_solar', value: 17.8, unit: 'MJ/m²', ts, src: 'all_tags' },
      { tag: 'weather.rain_mm', signal: 'wx_rain', value: 0.8, unit: 'mm', ts, src: 'all_tags' },
      { tag: 'inv.mppt_1_cap', signal: null, value: 4210.5, unit: 'kWh', ts, src: 'all_tags' },
      { tag: 'plant.day_income', signal: null, value: +(e * 4.23).toFixed(2), unit: 'THB', ts, src: 'all_tags' });
    for (let h = 0; h < 24; h++) rows.push({ tag: `hour.${String(h).padStart(2, '0')}`, signal: null,
      value: +(prof[h] * 1.3).toFixed(2), unit: 'kWh', ts, src: 'all_tags' });
    for (const [k, val] of Object.entries(bundle.tags)) {
      const s = k === 'perf.kw_expected_now' ? 'exp_kw' : null;
      rows.push({ tag: k, signal: s, value: s ? +v.exp_kw.toFixed(2) : val, unit: '', ts, src: 'analytics' });
    }
    rows.push({ tag: 'sens.status', signal: 'sens_status', value: 3, unit: '', ts, src: 'sensor' });
    S.tags = rows;

    const iso = x => new Date(x).toISOString();
    S.status = [
      { component: 'uploader', data: { host: 'acer-edge', version: '1.0', event: 'beat', sent: 6, errors: 0 }, updated_at: iso(t - 40e3) },
      { component: 'file:all_tags', data: { file_ts: ts, rows: rows.filter(r => r.src === 'all_tags').length }, updated_at: iso(t - 60e3) },
      { component: 'file:analytics', data: { file_ts: iso(t - 33 * 60e3), rows: 75 }, updated_at: iso(t - 60e3) },
      { component: 'file:sensor', data: { file_ts: null, rows: 0, note: 'not installed' }, updated_at: iso(t - 60e3) },
      { component: 'thermal:cam1', data: { last_frame: frames[0].ts, frame_id: frames[0].id, tmax: frames[0].tmax, max_dt: frames[0].max_dt,
        severity: frames[0].severity, via: 'device', rssi: -63, fw: 'demo' }, updated_at: frames[0].ts },
      ...Object.entries(SAMPLE_STATUS).map(([component, data]) => ({ component, data, updated_at: iso(t - 25 * 60e3) })),
    ];
    // alarms from the real rule engine
    const sig = {}, ana = {};
    for (const r of rows) { if (r.src === 'analytics') ana[r.tag] = r.value; else if (r.signal) sig[r.signal] = { value: r.value, ts: r.ts }; }
    const conds = [...evaluateTagAlarms(sig, ana, S.config, new Date(t), ts),
      ...thermalAlarmConds('cam1', frames[0], S.config.thermal.devices.cam1, frames[0].marks)];
    const keep = new Map(S.alarms.filter(a => a.active).map(a => [a.key, a]));
    const seen = new Set();
    conds.forEach((c, i) => {
      seen.add(c.key);
      const a = keep.get(c.key);
      if (a) Object.assign(a, { value: c.value, text_th: c.th, text_en: c.en, severity: c.severity });
      else {
        const raised = iso(t - (i + 1) * 47 * 60e3);
        const row = { id: 900 + S.alarms.length, key: c.key, object: c.object, text_th: c.th, text_en: c.en, severity: c.severity,
          value: c.value, limit_txt: c.limit, active: true, raised_at: raised, cleared_at: null, acked_at: null, acked_by: null };
        S.alarms.unshift(row);
        S.events.unshift({ id: 5000 + S.events.length, ts: raised, object: c.object, state: c.severity === 2 ? 'ALARM' : 'WARNING',
          message_th: c.th, message_en: c.en, severity: c.severity, user_name: null, alarm_id: row.id });
      }
    });
    for (const a of S.alarms) if (a.active && !seen.has(a.key)) { a.active = false; a.cleared_at = iso(t); }
    S.alarms.sort((a, b) => b.raised_at.localeCompare(a.raised_at));
    S.events.sort((a, b) => b.ts.localeCompare(a.ts));
  }

  // some past history so the lists are not empty
  const past = [
    [-30, 'STR_DEV:pv3', 'String PV3', 'กระแสสตริง PV3 ต่างจากค่ากลาง 16.2%', 'String PV3 current deviates 16.2% from median', 2, 16.2, '±15%', 80],
    [-26, 'DATA_STALE', 'Collector FusionSolar', 'ข้อมูลอินเวอร์เตอร์ค้าง 22 นาที (collector อาจหยุด)', 'Inverter data stale for 22 min (collector stopped?)', 2, 22, '> 15 min', 25],
    [-20, 'LINK_LOST', 'PV20 Edge PC', 'ขาดการเชื่อมต่อกับเครื่อง Acer (ไม่ได้รับข้อมูล)', 'Link lost to edge PC (no data received)', 2, null, '> 20 min', 95],
    [-9, 'GRID_V:L2', 'Grid L2', 'แรงดันเฟส L2 หลุดช่วง 254.8 V', 'Voltage L2 out of range 254.8 V', 2, 254.8, '207–253 V', 15],
  ];
  past.forEach(([hBack, key, object, th, en, sev, value, limit, dur], i) => {
    const r = new Date(now + hBack * 36e5).toISOString(), c = new Date(now + hBack * 36e5 + dur * 60e3).toISOString();
    S.alarms.push({ id: 800 + i, key, object, text_th: th, text_en: en, severity: sev, value, limit_txt: limit, active: false,
      raised_at: r, cleared_at: c, acked_at: c, acked_by: 'demo' });
    S.events.push({ id: 4000 + i * 3, ts: r, object, state: 'ALARM', message_th: th, message_en: en, severity: sev, alarm_id: 800 + i },
      { id: 4001 + i * 3, ts: c, object, state: 'NORMAL', message_th: `กลับสู่ปกติ: ${th}`, message_en: `Returned to normal: ${en}`, severity: 0, alarm_id: 800 + i },
      { id: 4002 + i * 3, ts: c, object, state: 'ACK', message_th: `รับทราบ: ${th}`, message_en: `Acknowledged: ${en}`, severity: 0, user_name: 'demo', alarm_id: 800 + i });
  });
  S.events.push({ id: 3999, ts: new Date(now - 19.5 * 36e5).toISOString(), object: 'PV20 Edge PC', state: 'INFO',
    message_th: 'เริ่มตัวส่งข้อมูล (acer-edge)', message_en: 'Uploader started (acer-edge)', severity: 0, user_name: 'system' });
  refreshLive();

  return {
    demo: true,
    async load() { refreshLive(); return S; },
    async history(signals, from, to) {
      const out = {}; const span = to - from;
      const step = span > 10 * 864e5 ? 30 * 60e3 : span > 3 * 864e5 ? 15 * 60e3 : 5 * 60e3;
      for (const s of signals) out[s] = [];
      for (let t = Math.ceil(from / step) * step; t <= Math.min(to, Date.now()); t += step) {
        const v = valuesAt(t);
        for (const s of signals) {
          let x = v[s];
          if (s === 'plant_day_kwh') x = dayEnergy(t);
          if (x === undefined) continue;
          out[s].push([t, +x.toFixed(3)]);
        }
      }
      return out;
    },
    // History page in DEMO: aggregate the simulated 5-min values; daily weather/analytics from the bundle
    async trend(signals, from, to, res = 'auto') {
      const span = to - from;
      const r = res === 'auto' ? (span <= 8.05 * 864e5 ? 'raw' : span <= 121 * 864e5 ? 'hour' : 'day') : res;
      const base = await this.history(signals, Math.max(from, to - 40 * 864e5), to);
      const out = {};
      for (const s of signals) {
        const pts = base[s] || [];
        if (!pts.length) { out[s] = { res: null, data: [] }; continue; }
        if (r === 'raw') { out[s] = { res: 'raw', data: pts }; continue; }
        const step = r === 'hour' ? 36e5 : 864e5, off = r === 'day' ? 7 * 36e5 : 0, b = new Map();
        for (const [t, v] of pts) { const k = Math.floor((t + off) / step) * step - off; (b.get(k) || b.set(k, []).get(k)).push(v); }
        out[s] = { res: r, data: [...b].map(([k, vs]) => [k, vs.reduce((a, c) => a + c, 0) / vs.length, Math.min(...vs), Math.max(...vs),
          vs.reduce((a, c) => a + c, 0) * (r === 'day' ? 1 / 12 : 1)]) };
      }
      return out;
    },
    async presets() { return []; },
    async frame(id) { return frames.find(f => f.id === id); },
    async admin(key, action, payload) {
      if (key !== 'demo') throw new Error('wrong key (DEMO key = demo)');
      const tnow = new Date().toISOString();
      if (action === 'check') return { ok: true };
      if (action === 'ack') {
        const list = S.alarms.filter(a => !a.acked_at && (payload.all ? a.active : a.id === payload.id));
        for (const a of list) {
          a.acked_at = tnow; a.acked_by = payload.user;
          S.events.unshift({ id: Date.now() + a.id, ts: tnow, object: a.object, state: 'ACK', message_th: `รับทราบ: ${a.text_th}`,
            message_en: `Acknowledged: ${a.text_en}`, severity: 0, user_name: payload.user, alarm_id: a.id });
        }
        return { ok: true, acked: list.length };
      }
      if (action === 'mark') {
        const f = frames.find(x => x.id === payload.frame_id);
        f.marks = payload.marks.map(m => ({ ...m, t: f.temps_x10[m.y * f.w + m.x] / 10, by: payload.user }));
        S.events.unshift({ id: Date.now(), ts: tnow, object: `Thermal ${f.device}`, state: 'INFO', message_th: `มาร์ก hotspot ${f.marks.length} จุด (เฟรม #${f.id})`,
          message_en: `Marked ${f.marks.length} hotspot(s) (frame #${f.id})`, severity: 0, user_name: payload.user });
        return { ok: true };
      }
      if (action === 'settings') {
        localStorage.setItem('pv20.demo.settings', JSON.stringify(payload.value));
        S.config = mergeConfig(payload.value);
        return { ok: true, config: S.config };
      }
      throw new Error('unknown action');
    },
  };
}
