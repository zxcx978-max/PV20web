// =====================================================================
// Trend presets (หน้า History / Trends) — ใช้ร่วมกันทั้งหน้าเว็บและ API
// spec = { range: 'day'|'week'|'month'|'year', series: [{ s, agg?, res?, type?, color? }] }
//   s    : signal id (signals.js)
//   agg  : ค่าที่ใช้เมื่อแสดงแบบรายชั่วโมง/รายวัน  avg | max | min | sum   (ค่าเริ่มต้น avg)
//   res  : บังคับความละเอียด  auto | raw | hour | day                   (ค่าเริ่มต้น auto)
//   type : line | bar
// =====================================================================
import { BY_ID } from './signals.js';

export const RANGES = { day: 864e5, week: 7 * 864e5, month: 30 * 864e5, year: 365 * 864e5 };
export const AGGS = ['avg', 'max', 'min', 'sum'];
export const RESES = ['auto', 'raw', 'hour', 'day'];

const S = (s, extra = {}) => ({ s, ...extra });

// ชุดมาตรฐาน (เทียบกับเทรนด์ที่ใช้อยู่ในระบบเดิม)
export const BUILTIN_PRESETS = [
  { id: 'b:daily_energy', folder: 'energy', th: 'รายงานกำลังผลิตรายวัน', en: 'Daily plant energy',
    spec: { range: 'month', series: [S('plant_day_kwh', { res: 'day', agg: 'max' })] } },
  { id: 'b:ac', folder: 'inverter', th: 'อินเวอร์เตอร์ AC 20 kW (V, I)', en: 'Inverter AC 20 kW (V, I)',
    spec: { range: 'week', series: ['va', 'vb', 'vc', 'ia', 'ib', 'ic'].map(s => S(s)) } },
  { id: 'b:strings', folder: 'inverter', th: 'กำลังผลิตแยกสตริง PV1–PV4', en: 'Strings PV1–PV4 (V, I)',
    spec: { range: 'week', series: [1, 2, 3, 4].flatMap(n => [S(`pv${n}_v`), S(`pv${n}_i`)]) } },
  { id: 'b:hourly_kwh', folder: 'energy', th: 'กำลังผลิตอินเวอร์เตอร์ kWh (รายชั่วโมง)', en: 'Inverter energy per hour (kWh)',
    spec: { range: 'week', series: [S('hour_kwh', { res: 'hour', type: 'bar' })] } },
  { id: 'b:solar_rain', folder: 'weather', th: 'แสงแดด และ ฝน', en: 'Solar energy and rain',
    spec: { range: 'month', series: [S('wx_solar', { res: 'day' }), S('wx_rain', { res: 'day', type: 'bar' })] } },
  { id: 'b:temp', folder: 'weather', th: 'อุณหภูมิรายวัน (สูงสุด/ต่ำสุด)', en: 'Daily temperature (max/min)',
    spec: { range: 'month', series: [S('wx_tmax', { res: 'day' }), S('wx_tmin', { res: 'day' })] } },
  { id: 'b:perf', folder: 'inverter', th: 'DC → AC Performance × อุณหภูมิอินเวอร์เตอร์', en: 'DC → AC performance × inverter temp',
    spec: { range: 'week', series: [S('ac_kw'), S('dc_kw'), S('eff'), S('inv_temp'), S('hz')] } },
  // เพิ่มเติมจากระบบวิเคราะห์
  { id: 'b:expected', folder: 'analytics', th: 'กำลังจริง เทียบ กำลังที่ควรได้', en: 'Actual vs expected power',
    spec: { range: 'week', series: [S('ac_kw'), S('exp_kw')] } },
  { id: 'b:fc_daily', folder: 'analytics', th: 'พลังงานจริง เทียบ พยากรณ์ (รายวัน)', en: 'Actual vs forecast energy (daily)',
    spec: { range: 'month', series: [S('plant_day_kwh', { res: 'day', agg: 'max' }), S('fc_dkwh', { res: 'day' })] } },
  { id: 'b:fc_hourly', folder: 'analytics', th: 'พลังงานจริง เทียบ พยากรณ์ (รายชั่วโมง)', en: 'Actual vs forecast energy (hourly)',
    spec: { range: 'week', series: [S('hour_kwh', { res: 'hour', type: 'bar' }), S('fc_hkwh', { res: 'hour' })] } },
  { id: 'b:pr_health', folder: 'analytics', th: 'PR / สุขภาพระบบ / ฝุ่นบนแผง', en: 'PR / health / soiling',
    spec: { range: 'year', series: [S('ana_pr', { res: 'day' }), S('ana_health', { res: 'day' }), S('ana_soil', { res: 'day' })] } },
  { id: 'b:str_dev', folder: 'analytics', th: 'ความต่างของสตริงรายวัน', en: 'String deviation (daily)',
    spec: { range: 'year', series: [1, 2, 3, 4].map(n => S(`ana_str${n}`, { res: 'day' })) } },
  { id: 'b:air', folder: 'weather', th: 'ฝุ่น PM2.5 และ AOD', en: 'PM2.5 and AOD',
    spec: { range: 'month', series: [S('aq_pm25', { res: 'hour' }), S('aq_aod', { res: 'hour' })] } },
  { id: 'b:wx_hourly', folder: 'weather', th: 'รังสีอาทิตย์ / เมฆ / อุณหภูมิ (รายชั่วโมง)', en: 'Irradiance / cloud / temperature (hourly)',
    spec: { range: 'week', series: [S('wx_ghi', { res: 'hour' }), S('wx_cloud', { res: 'hour' }), S('wx_temp', { res: 'hour' })] } },
];

export const FOLDERS = {
  energy: ['พลังงาน', 'Energy'], inverter: ['อินเวอร์เตอร์ / สตริง', 'Inverter / strings'],
  weather: ['อากาศ', 'Weather'], analytics: ['วิเคราะห์', 'Analytics'], custom: ['กำหนดเอง', 'Custom'],
};

/** check + normalise a preset spec (throws Error with a short message) */
export function cleanSpec(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('spec must be an object');
  const range = RANGES[spec.range] ? spec.range : 'week';
  if (!Array.isArray(spec.series) || !spec.series.length) throw new Error('pick at least one signal');
  if (spec.series.length > 20) throw new Error('at most 20 signals');
  const seen = new Set();
  const series = spec.series.map(x => {
    const s = String(x?.s || '');
    if (!BY_ID[s]) throw new Error(`unknown signal ${s}`);
    const agg = AGGS.includes(x.agg) ? x.agg : 'avg';
    const res = RESES.includes(x.res) ? x.res : 'auto';
    const key = `${s}|${agg}|${res}`;
    if (seen.has(key)) throw new Error(`duplicate signal ${s}`);
    seen.add(key);
    const out = { s };
    if (agg !== 'avg') out.agg = agg;
    if (res !== 'auto') out.res = res;
    if (x.type === 'bar') out.type = 'bar';
    if (typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color)) out.color = x.color;
    return out;
  });
  return { range, series };
}

/** check + normalise a whole preset (name + spec) */
export function cleanPreset(p) {
  if (!p || typeof p !== 'object') throw new Error('preset must be an object');
  const th = String(p.th || p.name_th || '').trim().slice(0, 80);
  const en = String(p.en || p.name_en || '').trim().slice(0, 80);
  if (!th && !en) throw new Error('name is required');
  const folder = FOLDERS[p.folder] ? p.folder : 'custom';
  return { th: th || en, en: en || th, folder, spec: cleanSpec(p.spec) };
}
