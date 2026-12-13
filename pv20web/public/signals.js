// =====================================================================
// PV20 signal map — ใช้ร่วมกันทั้งหน้าเว็บและ API
// tag ใน all_tags.csv / analytics_tags.csv จะถูกจับคู่กับ "signal" ผ่านรายการ aliases
// (เทียบแบบไม่สนตัวพิมพ์และเครื่องหมาย) ถ้าชื่อ tag จริงไม่ตรง ให้เพิ่มชื่อลงใน aliases
// แล้ว deploy ใหม่ — หน้า Signals จะบอกว่า tag ไหนยังไม่ได้จับคู่
// hist: true = เก็บประวัติทุก 5 นาที (หน้า History)
// res : 'hour' = สัญญาณรายชั่วโมง (signal_hourly) · 'day' = สัญญาณรายวัน (signal_daily)
//       ค่าจาก all_tags ของสัญญาณ res:'day' จะถูกเก็บเป็นค่าของ "วันนี้" ด้วย
// =====================================================================

export const SIGNALS = [
  // ---- AC / grid
  { id: 'ac_kw',  g: 'ac', unit: 'kW',  dp: 2, hist: true,  th: 'กำลังไฟฟ้า AC', en: 'Active power',
    aliases: ['inv.active_power', 'active_power', 'inv.p', 'inv.ac_power'] },
  { id: 'q_kvar', g: 'ac', unit: 'kvar', dp: 2, hist: false, th: 'กำลังไฟฟ้ารีแอกทีฟ', en: 'Reactive power',
    aliases: ['inv.reactive_power', 'reactive_power', 'inv.q'] },
  { id: 'pf',     g: 'ac', unit: '',    dp: 3, hist: false, th: 'ตัวประกอบกำลัง', en: 'Power factor',
    aliases: ['inv.power_factor', 'power_factor', 'inv.pf'] },
  { id: 'hz',     g: 'ac', unit: 'Hz',  dp: 2, hist: true,  th: 'ความถี่', en: 'Frequency',
    aliases: ['inv.elec_freq', 'inv.grid_frequency', 'inv.frequency', 'inv.freq', 'inv.hz', 'elec_freq'] },
  { id: 'va', g: 'ac', unit: 'V', dp: 1, hist: true, th: 'แรงดันเฟส A', en: 'Voltage L1',
    aliases: ['inv.phase_A_V', 'inv.a_u', 'inv.va', 'inv.phase_a_voltage', 'inv.voltage_a', 'inv.ua', 'a_u'] },
  { id: 'vb', g: 'ac', unit: 'V', dp: 1, hist: true, th: 'แรงดันเฟส B', en: 'Voltage L2',
    aliases: ['inv.phase_B_V', 'inv.b_u', 'inv.vb', 'inv.phase_b_voltage', 'inv.voltage_b', 'inv.ub', 'b_u'] },
  { id: 'vc', g: 'ac', unit: 'V', dp: 1, hist: true, th: 'แรงดันเฟส C', en: 'Voltage L3',
    aliases: ['inv.phase_C_V', 'inv.c_u', 'inv.vc', 'inv.phase_c_voltage', 'inv.voltage_c', 'inv.uc', 'c_u'] },
  { id: 'vab', g: 'ac', unit: 'V', dp: 1, hist: false, th: 'แรงดัน L1-L2', en: 'Voltage L1-L2',
    aliases: ['inv.AB_V', 'inv.ab_u', 'inv.vab', 'inv.uab', 'ab_u'] },
  { id: 'vbc', g: 'ac', unit: 'V', dp: 1, hist: false, th: 'แรงดัน L2-L3', en: 'Voltage L2-L3',
    aliases: ['inv.BC_V', 'inv.bc_u', 'inv.vbc', 'inv.ubc', 'bc_u'] },
  { id: 'vca', g: 'ac', unit: 'V', dp: 1, hist: false, th: 'แรงดัน L3-L1', en: 'Voltage L3-L1',
    aliases: ['inv.CA_V', 'inv.ca_u', 'inv.vca', 'inv.uca', 'ca_u'] },
  { id: 'ia', g: 'ac', unit: 'A', dp: 2, hist: true, th: 'กระแสเฟส A', en: 'Current L1',
    aliases: ['inv.phase_A_I', 'inv.a_i', 'inv.ia', 'inv.phase_a_current', 'inv.current_a', 'a_i'] },
  { id: 'ib', g: 'ac', unit: 'A', dp: 2, hist: true, th: 'กระแสเฟส B', en: 'Current L2',
    aliases: ['inv.phase_B_I', 'inv.b_i', 'inv.ib', 'inv.phase_b_current', 'inv.current_b', 'b_i'] },
  { id: 'ic', g: 'ac', unit: 'A', dp: 2, hist: true, th: 'กระแสเฟส C', en: 'Current L3',
    aliases: ['inv.phase_C_I', 'inv.c_i', 'inv.ic', 'inv.phase_c_current', 'inv.current_c', 'c_i'] },
  // ---- DC strings
  ...[1, 2, 3, 4].flatMap(n => [
    { id: `pv${n}_v`, g: 'dc', unit: 'V', dp: 1, hist: true, th: `แรงดัน PV${n}`, en: `PV${n} voltage`,
      aliases: [`inv.pv${n}_u`, `inv.pv${n}_v`, `inv.pv${n}_voltage`, `pv${n}_u`, `inv.pv${n}u`] },
    { id: `pv${n}_i`, g: 'dc', unit: 'A', dp: 2, hist: true, th: `กระแส PV${n}`, en: `PV${n} current`,
      aliases: [`inv.pv${n}_i`, `inv.pv${n}_a`, `inv.pv${n}_current`, `pv${n}_i`, `inv.pv${n}i`] },
  ]),
  { id: 'dc_kw', g: 'inv', unit: 'kW', dp: 2, hist: true, th: 'กำลังไฟฟ้า DC (MPPT)', en: 'DC power (MPPT)',
    aliases: ['inv.mppt_power', 'inv.dc_power', 'inv.input_power', 'mppt_power', 'inv.total_input_power'] },
  // ---- inverter
  { id: 'inv_temp', g: 'inv', unit: '°C', dp: 1, hist: true, th: 'อุณหภูมิอินเวอร์เตอร์', en: 'Inverter temperature',
    aliases: ['inv.temperature', 'inv.temp', 'inv.internal_temperature', 'temperature'] },
  { id: 'eff', g: 'inv', unit: '%', dp: 2, hist: true, th: 'ประสิทธิภาพ', en: 'Efficiency',
    aliases: ['inv.efficiency', 'efficiency', 'inv.eff'] },
  { id: 'inv_state', g: 'inv', unit: '', dp: 0, hist: false, th: 'สถานะอินเวอร์เตอร์', en: 'Inverter state',
    aliases: ['inv.inverter_state', 'inv.state', 'inv.run_state', 'inverter_state'] },
  { id: 'inv_day_kwh', g: 'inv', unit: 'kWh', dp: 2, hist: false, th: 'พลังงานวันนี้ (อินเวอร์เตอร์)', en: 'Inverter energy today',
    aliases: ['inv.day_cap', 'inv.day_energy', 'inv.daily_energy', 'day_cap'] },
  { id: 'inv_total_kwh', g: 'inv', unit: 'kWh', dp: 0, hist: false, th: 'พลังงานสะสม (อินเวอร์เตอร์)', en: 'Inverter total energy',
    aliases: ['inv.total_cap', 'inv.total_energy', 'total_cap'] },
  { id: 'data_valid', g: 'inv', unit: '', dp: 0, hist: false, th: 'ข้อมูลรอบนี้ครบ', en: 'Data valid',
    aliases: ['inv.data_valid', 'data_valid'] },
  // ---- plant
  { id: 'plant_day_kwh', g: 'plant', unit: 'kWh', dp: 2, hist: true, th: 'พลังงานวันนี้', en: 'Energy today',
    aliases: ['plant.day_power', 'plant.day_energy', 'day_power'] },
  { id: 'plant_month_kwh', g: 'plant', unit: 'kWh', dp: 1, hist: false, th: 'พลังงานเดือนนี้', en: 'Energy this month',
    aliases: ['plant.month_power', 'plant.month_energy', 'month_power'] },
  { id: 'plant_total_kwh', g: 'plant', unit: 'kWh', dp: 0, hist: false, th: 'พลังงานสะสม', en: 'Total energy',
    aliases: ['plant.total_power', 'plant.total_energy', 'total_power'] },
  { id: 'plant_health', g: 'plant', unit: '', dp: 0, hist: false, th: 'สถานะโรงไฟฟ้า', en: 'Plant health',
    aliases: ['plant.real_health_state', 'plant.health', 'plant.health_state'] },
  { id: 'yday_kwh', g: 'plant', unit: 'kWh', dp: 2, hist: false, th: 'พลังงานเมื่อวาน', en: 'Energy yesterday',
    aliases: ['energy.yesterday', 'plant.yesterday_power', 'energy.yesterday_kwh', 'plant.energy_yesterday'] },
  { id: 'avg7_kwh', g: 'plant', unit: 'kWh', dp: 2, hist: false, th: 'เฉลี่ย 7 วัน', en: '7-day average',
    aliases: ['energy.avg_7d', 'energy.avg7d', 'plant.avg_7d', 'energy.avg_7d_kwh'] },
  // ---- weather (Open-Meteo daily from collector)
  { id: 'wx_tmax', g: 'wx', res: 'day', unit: '°C', dp: 1, hist: false, th: 'อุณหภูมิสูงสุด', en: 'Temp max',
    aliases: ['weather.temp_max'] },
  { id: 'wx_tmin', g: 'wx', res: 'day', unit: '°C', dp: 1, hist: false, th: 'อุณหภูมิต่ำสุด', en: 'Temp min',
    aliases: ['weather.temp_min'] },
  { id: 'wx_solar', g: 'wx', res: 'day', unit: 'MJ/m²', dp: 1, hist: false, th: 'พลังงานแสงอาทิตย์', en: 'Solar energy',
    aliases: ['weather.solar_mj', 'weather.solar_MJ'] },
  { id: 'wx_rain', g: 'wx', res: 'day', unit: 'mm', dp: 1, hist: false, th: 'ฝน', en: 'Rain',
    aliases: ['weather.rain_mm'] },
  { id: 'wx_tmean', g: 'wx', res: 'day', unit: '°C', dp: 1, hist: false, th: 'อุณหภูมิเฉลี่ย', en: 'Temp mean', aliases: [] },
  // ---- energy / weather / air quality history (hourly + daily, imported from the Acer files)
  { id: 'hour_kwh', g: 'plant', res: 'hour', unit: 'kWh', dp: 2, hist: false, th: 'พลังงานรายชั่วโมง', en: 'Hourly energy', aliases: [] },
  { id: 'day_yield', g: 'plant', res: 'day', unit: 'kWh/kWp', dp: 3, hist: false, th: 'ผลผลิตจำเพาะรายวัน', en: 'Specific yield', aliases: [] },
  { id: 'wx_ghi', g: 'wx', res: 'hour', unit: 'W/m²', dp: 0, hist: false, th: 'รังสีอาทิตย์ (โมเดลอากาศ)', en: 'Irradiance (weather model)', aliases: [] },
  { id: 'wx_temp', g: 'wx', res: 'hour', unit: '°C', dp: 1, hist: false, th: 'อุณหภูมิอากาศ (โมเดลอากาศ)', en: 'Air temperature (weather model)', aliases: [] },
  { id: 'wx_cloud', g: 'wx', res: 'hour', unit: '%', dp: 0, hist: false, th: 'เมฆปกคลุม', en: 'Cloud cover', aliases: [] },
  { id: 'wx_rh', g: 'wx', res: 'hour', unit: '%', dp: 0, hist: false, th: 'ความชื้นสัมพัทธ์', en: 'Relative humidity', aliases: [] },
  { id: 'wx_rainh', g: 'wx', res: 'hour', unit: 'mm', dp: 1, hist: false, th: 'ฝนรายชั่วโมง', en: 'Rain per hour', aliases: [] },
  { id: 'wx_wind', g: 'wx', res: 'hour', unit: 'km/h', dp: 1, hist: false, th: 'ความเร็วลม (โมเดลอากาศ)', en: 'Wind (weather model)', aliases: [] },
  { id: 'aq_pm25', g: 'aq', res: 'hour', unit: 'µg/m³', dp: 1, hist: false, th: 'PM2.5', en: 'PM2.5', aliases: [] },
  { id: 'aq_pm10', g: 'aq', res: 'hour', unit: 'µg/m³', dp: 1, hist: false, th: 'PM10', en: 'PM10', aliases: [] },
  { id: 'aq_aod', g: 'aq', res: 'hour', unit: 'AOD', dp: 2, hist: false, th: 'ฝุ่นในชั้นบรรยากาศ (AOD)', en: 'Aerosol optical depth', aliases: [] },
  { id: 'aq_pm25_kmutt', g: 'aq', res: 'hour', unit: 'µg/m³', dp: 1, hist: false, th: 'PM2.5 สถานี มจธ.', en: 'PM2.5 KMUTT station', aliases: [] },
  { id: 'fc_hkwh', g: 'ana', res: 'hour', unit: 'kWh', dp: 2, hist: false, th: 'พยากรณ์พลังงานรายชั่วโมง', en: 'Forecast hourly energy', aliases: [] },
  { id: 'fc_dkwh', g: 'ana', res: 'day', unit: 'kWh', dp: 1, hist: false, th: 'พยากรณ์พลังงานรายวัน', en: 'Forecast daily energy', aliases: [] },
  { id: 'ana_pr', g: 'ana', res: 'day', unit: '%', dp: 1, hist: false, th: 'PR รายวัน (ปรับอุณหภูมิ)', en: 'Daily PR (temp. corrected)', aliases: [] },
  { id: 'ana_soil', g: 'ana', res: 'day', unit: '%', dp: 1, hist: false, th: 'การสูญเสียจากฝุ่น', en: 'Soiling loss', aliases: [] },
  { id: 'ana_health', g: 'ana', res: 'day', unit: '', dp: 1, hist: false, th: 'ดัชนีสุขภาพระบบ', en: 'Health index', aliases: [] },
  ...[1, 2, 3, 4].map(n => ({ id: `ana_str${n}`, g: 'ana', res: 'day', unit: '% dev', dp: 1, hist: false,
    th: `PV${n} ต่างจากค่ากลาง`, en: `PV${n} deviation`, aliases: [] })),
  // ---- ESP32 weather station / sensors (sensor_tags.csv) — เตรียมไว้
  { id: 'sens_poa', g: 'sens', unit: 'W/m²', dp: 0, hist: true, th: 'ความเข้มแสงบนแผง', en: 'POA irradiance', aliases: ['sens.poa_wm2'] },
  { id: 'sens_ghi', g: 'sens', unit: 'W/m²', dp: 0, hist: false, th: 'ความเข้มแสงแนวราบ', en: 'GHI', aliases: ['sens.ghi_wm2'] },
  { id: 'sens_tmod', g: 'sens', unit: '°C', dp: 1, hist: true, th: 'อุณหภูมิแผง', en: 'Module temp', aliases: ['sens.module_temp'] },
  { id: 'sens_tamb', g: 'sens', unit: '°C', dp: 1, hist: true, th: 'อุณหภูมิอากาศ', en: 'Ambient temp', aliases: ['sens.ambient_temp'] },
  { id: 'sens_rh', g: 'sens', unit: '%', dp: 0, hist: false, th: 'ความชื้น', en: 'Humidity', aliases: ['sens.humidity'] },
  { id: 'sens_wind', g: 'sens', unit: 'm/s', dp: 1, hist: false, th: 'ความเร็วลม', en: 'Wind', aliases: ['sens.wind'] },
  { id: 'sens_status', g: 'sens', unit: '', dp: 0, hist: false, th: 'สถานะเซนเซอร์', en: 'Sensor status', aliases: ['sens.status'] },
  // ---- analytics (expected power curve)
  { id: 'exp_kw', g: 'ana', unit: 'kW', dp: 2, hist: true, th: 'กำลังที่ควรได้ (โมเดล)', en: 'Expected power', aliases: ['perf.kw_expected_now'] },
];

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const INDEX = new Map();
for (const s of SIGNALS) {
  INDEX.set(norm(s.id), s);
  for (const a of s.aliases) INDEX.set(norm(a), s);
}
export const BY_ID = Object.fromEntries(SIGNALS.map(s => [s.id, s]));

/** tag name -> signal object (or null) */
export function resolveSignal(tag) {
  return INDEX.get(norm(tag)) || null;
}

// คอลัมน์ของ inverter_log.csv (ใช้ตอน backfill ประวัติ)
export const INVERTER_LOG_COLUMNS = {
  active_power_kW: 'ac_kw', mppt_power_kW: 'dc_kw', efficiency_pct: 'eff',
  Ia_A: 'ia', Ib_A: 'ib', Ic_A: 'ic', Va_V: 'va', Vb_V: 'vb', Vc_V: 'vc', freq_Hz: 'hz',
  PV1_A: 'pv1_i', PV2_A: 'pv2_i', PV3_A: 'pv3_i', PV4_A: 'pv4_i',
  PV1_V: 'pv1_v', PV2_V: 'pv2_v', PV3_V: 'pv3_v', PV4_V: 'pv4_v', temp_C: 'inv_temp',
};

// ค่าตั้งเริ่มต้น (แก้ได้จากหน้า Settings — เก็บใน settings.config)
export const DEFAULT_CONFIG = {
  plant: { name: 'PV20 KMUTT 20 kW', kwp: 18.72, strings: 4, panels_per_string: 18, panel_w: 260,
           inverter: 'SUN2000-20KTL', mppt_pairs: [[1, 2], [3, 4]], lat: 13.651, lon: 100.4943 },
  alarms: {
    stale_min: 15,            // all_tags.csv เก่ากว่านี้ = collector หยุด
    link_lost_min: 20,        // ไม่ได้รับอะไรจากเครื่อง Acer นานกว่านี้ (pg_cron)
    persist_samples: 3,       // ต้องผิดปกติติดกันกี่รอบ (รอบละ ~5 นาที) ก่อนขึ้น alarm
    string_dev_pct: 15, string_min_current_a: 2.0,
    inv_temp_warn: 65, inv_temp_alarm: 75,
    v_nom: 230, v_tol_pct: 10, hz_min: 49.5, hz_max: 50.5,
    hotspot_dt_warn: 10, hotspot_dt_alarm: 20,
    night_sun_elev_deg: 3,    // ดวงอาทิตย์ต่ำกว่านี้ = กลางคืน อินเวอร์เตอร์ดับเป็นปกติ (ไม่ alarm data_valid/V/Hz/สตริง)
    low_sun_elev_deg: 15,     // เช้า/เย็น: ต่ำกว่านี้และกำลังไฟ ~0 = อินเวอร์เตอร์ปิดเพราะแสงไม่พอ
    analytics_status: true,   // ใช้สถานะ mt.*_status จากระบบ analytics เป็น alarm ด้วย
  },
  thermal: {
    hotspot_min_dt: 5,        // พิกเซลที่ร้อนกว่าค่ามัธยฐานของภาพเกินนี้ = ส่วนหนึ่งของ hotspot
    keep_days: 90,
    // กล้องแต่ละตัวมองสตริงไหน แผงที่เท่าไรถึงเท่าไร (ซ้าย→ขวาในภาพ)
    devices: { cam1: { string: 1, panel_from: 1, panel_to: 18, label: 'MLX90640 #1' } },
  },
  history: { retention_days: 365 },
};

export function mergeConfig(stored) {
  const out = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  if (!stored || typeof stored !== 'object') return out;
  for (const k of Object.keys(stored)) {
    if (out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) && typeof stored[k] === 'object') {
      out[k] = { ...out[k], ...stored[k] };
    } else out[k] = stored[k];
  }
  return out;
}
