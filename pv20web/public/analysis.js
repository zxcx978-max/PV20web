// =====================================================================
// Pure analysis functions shared by the API (Node) and the web page (DEMO mode)
// no imports -> loads in both environments
// =====================================================================
// ---------- Alarm engine
export const median = a => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const num = v => (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) ? null : Number(v);

/** sun elevation in degrees (NOAA approximation, good to ~0.5°) */
export function sunElevation(date, lat, lon) {
  const rad = Math.PI / 180, d = date.getTime() / 864e5 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad, e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = ((gmst * 15 + lon) * rad) - ra;
  return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
}

/**
 * Is the inverter legitimately off (night, or dawn/dusk shutdown with too little light)?
 * night  : sun below alarms.night_sun_elev_deg (default 3°)
 * low    : sun below alarms.low_sun_elev_deg (default 15°) and AC power ~ 0
 */
export function inverterSleeping(sig, cfg, now = new Date()) {
  const A = cfg.alarms, P = cfg.plant || {};
  const elev = sunElevation(now, P.lat ?? 13.651, P.lon ?? 100.4943);
  const p = num(sig.ac_kw?.value);
  const night = elev < (A.night_sun_elev_deg ?? 3);
  const low = elev < (A.low_sun_elev_deg ?? 15) && (p === null || p < 0.05);
  return { off: night || low, night, elev };
}

/**
 * Evaluate tag-based alarm conditions.
 * sig  : { signalId: {value, ts} }   (from all_tags / sensor)
 * ana  : { 'mt.string_status': value, ... }  (analytics tags)
 * returns array of { key, severity, object, th, en, value, limit, persist }
 */
export function evaluateTagAlarms(sig, ana, cfg, now = new Date(), fileTs = null) {
  const A = cfg.alarms;
  const out = [];
  const v = id => num(sig[id]?.value);

  // --- collector stale / data invalid
  // file timestamp of all_tags.csv (written every cycle, also at night); fall back to newest tag
  const tsList = fileTs ? [new Date(fileTs).getTime()]
    : Object.values(sig).map(s => s.ts).filter(Boolean).map(t => new Date(t).getTime());
  if (tsList.length && tsList.every(Number.isFinite)) {
    const ageMin = (now.getTime() - Math.max(...tsList)) / 60000;
    if (ageMin > A.stale_min) out.push({ key: 'DATA_STALE', severity: 2, object: 'Collector FusionSolar',
      th: `ข้อมูลอินเวอร์เตอร์ค้าง ${Math.round(ageMin)} นาที (collector อาจหยุด)`,
      en: `Inverter data stale for ${Math.round(ageMin)} min (collector stopped?)`,
      value: Math.round(ageMin), limit: `> ${A.stale_min} min`, persist: 1 });
  }
  // the inverter shuts down without sun: then an incomplete cycle / missing V, Hz, I is normal
  const sleep = inverterSleeping(sig, cfg, now);
  if (v('data_valid') === 0 && !sleep.off) out.push({ key: 'DATA_INVALID', severity: 2, object: 'Collector FusionSolar',
    th: 'ข้อมูลรอบล่าสุดไม่ครบ (data_valid = 0)', en: 'Last data cycle incomplete (data_valid = 0)',
    value: 0, limit: '= 0', persist: 2 });

  // --- string current mismatch (daytime only)
  const cur = [1, 2, 3, 4].map(n => v(`pv${n}_i`));
  if (!sleep.off && cur.every(c => c !== null)) {
    const med = median(cur);
    if (med >= A.string_min_current_a) {
      cur.forEach((c, i) => {
        const dev = (c - med) / med * 100;
        if (Math.abs(dev) > A.string_dev_pct) out.push({ key: `STR_DEV:pv${i + 1}`, severity: 2,
          object: `String PV${i + 1}`,
          th: `กระแสสตริง PV${i + 1} ต่างจากค่ากลาง ${dev.toFixed(1)}%`,
          en: `String PV${i + 1} current deviates ${dev.toFixed(1)}% from median`,
          value: +dev.toFixed(1), limit: `±${A.string_dev_pct}%`, persist: A.persist_samples });
      });
    }
  }

  // --- inverter temperature
  const t = v('inv_temp');
  if (!sleep.off && t !== null && t >= A.inv_temp_warn) {
    const sev = t >= A.inv_temp_alarm ? 2 : 1;
    out.push({ key: 'INV_TEMP', severity: sev, object: 'Inverter SUN2000-20KTL',
      th: `อุณหภูมิอินเวอร์เตอร์สูง ${t.toFixed(1)} °C`, en: `Inverter temperature high ${t.toFixed(1)} °C`,
      value: t, limit: sev === 2 ? `≥ ${A.inv_temp_alarm} °C` : `≥ ${A.inv_temp_warn} °C`, persist: A.persist_samples });
  }

  // --- grid voltage / frequency (only while the inverter reports values)
  const lo = A.v_nom * (1 - A.v_tol_pct / 100), hi = A.v_nom * (1 + A.v_tol_pct / 100);
  for (const [id, ph] of [['va', 'L1'], ['vb', 'L2'], ['vc', 'L3']]) {
    const x = v(id);
    if (!sleep.off && x !== null && x > 50 && (x < lo || x > hi)) out.push({ key: `GRID_V:${ph}`, severity: 2, object: `Grid ${ph}`,
      th: `แรงดันเฟส ${ph} หลุดช่วง ${x.toFixed(1)} V`, en: `Voltage ${ph} out of range ${x.toFixed(1)} V`,
      value: x, limit: `${lo.toFixed(0)}–${hi.toFixed(0)} V`, persist: A.persist_samples });
  }
  const hz = v('hz');
  if (!sleep.off && hz !== null && hz > 1 && (hz < A.hz_min || hz > A.hz_max)) out.push({ key: 'GRID_HZ', severity: 2, object: 'Grid',
    th: `ความถี่หลุดช่วง ${hz.toFixed(2)} Hz`, en: `Frequency out of range ${hz.toFixed(2)} Hz`,
    value: hz, limit: `${A.hz_min}–${A.hz_max} Hz`, persist: A.persist_samples });

  // --- analytics status tags
  if (A.analytics_status && ana) {
    const ST = [
      ['mt.string_status', 'สตริง PV1–PV4 (analytics)', 'Strings PV1–PV4 (analytics)', 'Analytics'],
      ['mt.soiling_status', 'ฝุ่นบนแผง (soiling)', 'Soiling', 'Analytics'],
      ['mt.eff_status', 'ประสิทธิภาพอินเวอร์เตอร์ลดลง', 'Inverter efficiency drop', 'Analytics'],
      ['mt.inv_temp_status', 'อุณหภูมิอินเวอร์เตอร์ 7 วัน', 'Inverter temperature (7 d)', 'Analytics'],
      ['mt.grid_status', 'กริด / หยุดกลางวัน', 'Grid events / daytime stops', 'Analytics'],
      ['mt.data_status', 'ความครบของข้อมูล', 'Data completeness', 'Analytics'],
    ];
    for (const [tag, th, en, obj] of ST) {
      const s = num(ana[tag]);
      if (s === 1 || s === 2) out.push({ key: `ANA:${tag}`, severity: s, object: obj,
        th: `${th}: ${s === 2 ? 'ต้องทำ' : 'เฝ้าระวัง'}`, en: `${en}: ${s === 2 ? 'action' : 'watch'}`,
        value: s, limit: '0 = ok', persist: 1 });
    }
    if (num(ana['mt.trigger_type']) === 3) out.push({ key: 'ANA:maint_fault', severity: 2, object: 'Maintenance planner',
      th: 'Planner แนะนำงานซ่อมด่วน (trigger 3)', en: 'Planner requests corrective maintenance (trigger 3)',
      value: 3, limit: '', persist: 1 });
    if (num(ana['ana.stale']) === 1) out.push({ key: 'ANA:stale', severity: 1, object: 'Analytics',
      th: 'ผล analytics เก่ากว่า 2 ชม.', en: 'Analytics output older than 2 h', value: 1, limit: '', persist: 1 });
    if (ana['fc.valid'] !== undefined && num(ana['fc.valid']) === 0) out.push({ key: 'ANA:fc_invalid', severity: 1,
      object: 'Forecast', th: 'พยากรณ์ใช้ค่าเฉลี่ยตามฤดูกาล (fc.valid = 0)', en: 'Forecast uses seasonal fallback (fc.valid = 0)',
      value: 0, limit: '', persist: 1 });
  }
  return out;
}

// =====================================================================
// Thermal (MLX90640) analysis
// =====================================================================
export function analyzeThermal(temps, w, h, cfg, deviceCfg) {
  const T = cfg.thermal, A = cfg.alarms;
  const sorted = [...temps].sort((a, b) => a - b);
  const med = sorted[sorted.length >> 1];
  const tmin = sorted[0], tmax = sorted[sorted.length - 1];
  const tmean = temps.reduce((s, x) => s + x, 0) / temps.length;
  const thr = med + T.hotspot_min_dt;
  const seen = new Uint8Array(w * h);
  const spots = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || temps[i] < thr) continue;
    // flood fill (4-neighbour)
    const stack = [i]; seen[i] = 1;
    let n = 0, sx = 0, sy = 0, maxT = -Infinity, maxI = i;
    while (stack.length) {
      const p = stack.pop(); const x = p % w, y = (p / w) | 0;
      n++; sx += x; sy += y;
      if (temps[p] > maxT) { maxT = temps[p]; maxI = p; }
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && !seen[q] && temps[q] >= thr) { seen[q] = 1; stack.push(q); }
      }
    }
    const dt = maxT - med;
    const sev = dt >= A.hotspot_dt_alarm ? 2 : dt >= A.hotspot_dt_warn ? 1 : 0;
    const cx = sx / n, cy = sy / n;
    let panel = null;
    if (deviceCfg && deviceCfg.panel_from) {
      const cnt = deviceCfg.panel_to - deviceCfg.panel_from + 1;
      panel = deviceCfg.panel_from + Math.min(cnt - 1, Math.floor(cx / w * cnt));
    }
    spots.push({ x: maxI % w, y: (maxI / w) | 0, cx: +cx.toFixed(1), cy: +cy.toFixed(1), size: n,
      tmax: +maxT.toFixed(1), dt: +dt.toFixed(1), severity: sev, panel });
  }
  spots.sort((a, b) => b.dt - a.dt);
  const top = spots.slice(0, 10);
  const maxDt = top.length ? top[0].dt : +(tmax - med).toFixed(1);
  const severity = top.reduce((m, s) => Math.max(m, s.severity), 0);
  return { tmin: +tmin.toFixed(1), tmax: +tmax.toFixed(1), tmean: +tmean.toFixed(1), tmedian: +med.toFixed(1),
    max_dt: +(+maxDt).toFixed(1), severity, hotspots: top };
}

export function thermalAlarmConds(device, analysis, deviceCfg, extraMarks = []) {
  const markSev = extraMarks.reduce((m, k) => Math.max(m, Number(k.severity) || 0), 0);
  const sev = Math.max(analysis.severity, markSev);
  if (!sev) return [];
  const s = analysis.hotspots[0];
  const where = deviceCfg ? `สตริง PV${deviceCfg.string}${s?.panel ? ` แผง ${s.panel}` : ''}` : device;
  const whereEn = deviceCfg ? `string PV${deviceCfg.string}${s?.panel ? ` panel ${s.panel}` : ''}` : device;
  return [{ key: `HOTSPOT:${device}`, severity: sev, object: `Thermal ${device}`,
    th: `พบ hotspot ${where} ΔT ${analysis.max_dt} K (สูงสุด ${analysis.tmax} °C)`,
    en: `Hotspot at ${whereEn} ΔT ${analysis.max_dt} K (max ${analysis.tmax} °C)`,
    value: analysis.max_dt, limit: '', persist: 1 }];
}
