// ภาษาไทย / English — สลับด้วยปุ่ม TH/EN (จำไว้ใน localStorage)
const D = {
  app: ['PV20 SCADA', 'PV20 SCADA'],
  nav_pictures: ['ภาพระบบ', 'Pictures'], nav_sld: ['ไดอะแกรมเส้นเดียว (SLD)', 'Single line diagram'],
  nav_strings: ['สตริง PV1–PV4', 'Strings PV1–PV4'], nav_panels: ['ผังแผง 4×18', 'Panel layout 4×18'],
  nav_alarms: ['สัญญาณเตือน', 'Alarms'], nav_events: ['เหตุการณ์', 'Events'], nav_history: ['ประวัติ / แนวโน้ม', 'History / Trends'],
  nav_forecast: ['พยากรณ์', 'Forecast'], nav_maint: ['บำรุงรักษา', 'Maintenance'], nav_thermal: ['ภาพความร้อน', 'Thermal'],
  nav_system: ['ภาพรวมระบบ', 'System overview'], nav_signals: ['สัญญาณทั้งหมด', 'Signals'], nav_settings: ['ตั้งค่า', 'Settings'],
  nav_analysis: ['วิเคราะห์', 'Analytics'], nav_lists: ['รายการ', 'Lists'], nav_admin: ['ระบบ', 'System'],
  demo: ['โหมดสาธิต', 'DEMO'], demo_note: ['โหมดสาธิต: ใช้ข้อมูลตัวอย่างจากระบบ analytics (13 ธ.ค. 2569) ยังไม่ได้ตั้งค่า Supabase', 'DEMO mode: sample data from the analytics system (13 Dec 2026), Supabase not configured'],
  link_ok: ['เชื่อมต่อปกติ', 'Link OK'], link_lost: ['ขาดการเชื่อมต่อ', 'Link lost'], link_unknown: ['ยังไม่มีข้อมูล', 'No data yet'],
  data_age: ['อายุข้อมูล', 'Data age'], min: ['นาที', 'min'], h: ['ชม.', 'h'], d: ['วัน', 'd'], ago: ['ที่แล้ว', 'ago'], s: ['วิ', 's'],
  alarms: ['Alarm', 'Alarms'], warnings: ['เตือน', 'Warnings'], unacked: ['ยังไม่รับทราบ', 'Unacknowledged'],
  sound_on: ['เสียงเตือน: เปิด', 'Alarm sound: on'], sound_off: ['เสียงเตือน: ปิด', 'Alarm sound: off'],
  login: ['เข้าสู่ระบบผู้ดูแล', 'Administrator login'], logout: ['ออกจากระบบผู้ดูแล', 'Log out admin'],
  admin_key: ['รหัสผู้ดูแล', 'Administrator key'], your_name: ['ชื่อผู้ใช้ (บันทึกใน Event)', 'Your name (for event log)'],
  ok: ['ตกลง', 'OK'], cancel: ['ยกเลิก', 'Cancel'], save: ['บันทึก', 'Save'], close: ['ปิด', 'Close'],
  wrong_key: ['รหัสไม่ถูกต้อง', 'Wrong key'], need_admin: ['ต้องเข้าสู่ระบบผู้ดูแลก่อน', 'Administrator login required'],
  viewer: ['ผู้ชม (ดูอย่างเดียว)', 'Viewer (read only)'], admin: ['ผู้ดูแล', 'Administrator'],
  // SLD
  pv_string: ['สตริง', 'String'], inverter: ['อินเวอร์เตอร์', 'Inverter'], grid: ['การไฟฟ้า (กริด)', 'Utility grid'],
  meter: ['มิเตอร์', 'Meter'], ac_bus: ['บัส AC 400/230 V', 'AC bus 400/230 V'], dc_power: ['กำลัง DC', 'DC power'],
  state: ['สถานะ', 'State'], running: ['กำลังผลิต', 'Running'], standby: ['รอแสง / หยุด', 'Standby / stopped'],
  energy_today: ['พลังงานวันนี้', 'Energy today'], forecast_today: ['พยากรณ์วันนี้', 'Forecast today'],
  expected_now: ['ควรได้ตอนนี้', 'Expected now'], health: ['ดัชนีสุขภาพ', 'Health index'], next_action: ['งานถัดไป', 'Next task'],
  quality_old: ['เก่า', 'Old'], quality_invalid: ['ไม่สมบูรณ์', 'Invalid'], click_trend: ['คลิกค่าเพื่อดูกราฟ', 'Click a value for its trend'],
  temp: ['อุณหภูมิ', 'Temperature'], month_energy: ['พลังงานเดือนนี้', 'Month energy'],
  revenue_today: ['รายได้วันนี้', 'Revenue today'], total_energy: ['พลังงานสะสม', 'Total energy'], pr: ['PR', 'PR'],
  // tables
  time: ['เวลา', 'Time'], object: ['อุปกรณ์', 'Object'], text: ['ข้อความ', 'Text'], value: ['ค่า', 'Value'], limit: ['เกณฑ์', 'Limit'],
  severity: ['ระดับ', 'Severity'], status: ['สถานะ', 'Status'], ack: ['รับทราบ', 'Ack'], ack_all: ['รับทราบทั้งหมด', 'Acknowledge all'],
  acked: ['รับทราบแล้ว', 'Acknowledged'], active: ['ยังอยู่', 'Active'], cleared: ['หายแล้ว', 'Cleared'], user: ['ผู้ใช้', 'User'],
  show_active: ['เฉพาะที่ยังอยู่', 'Active only'], show_all: ['ทั้งหมด 7 วัน', 'All (7 days)'], no_rows: ['ไม่มีรายการ', 'No entries'],
  sev_2: ['Alarm', 'Alarm'], sev_1: ['เตือน', 'Warning'], sev_0: ['ปกติ', 'Normal'], search: ['ค้นหา', 'Search'], all: ['ทั้งหมด', 'All'],
  message: ['ข้อความ', 'Message'],
  // history
  signals: ['สัญญาณ', 'Signals'], range: ['ช่วงเวลา', 'Range'], from: ['ตั้งแต่', 'From'], to: ['ถึง', 'To'], apply: ['แสดง', 'Show'],
  export_csv: ['ดาวน์โหลด CSV', 'Download CSV'], select_signals: ['เลือกสัญญาณ (ไม่จำกัดจำนวน)', 'Pick signals (no limit)'], clear: ['ล้าง', 'Clear'],
  loading: ['กำลังโหลด…', 'Loading…'], points: ['จุด', 'points'],
  // forecast
  fc_today: ['พยากรณ์วันนี้ (P50)', 'Forecast today (P50)'], fc_remaining: ['ที่เหลือวันนี้', 'Rest of today'],
  fc_tomorrow: ['พรุ่งนี้', 'Tomorrow'], fc_next_hour: ['ชั่วโมงหน้า', 'Next hour'], fc_valid: ['แหล่งพยากรณ์', 'Forecast source'],
  fc_api: ['API อากาศ', 'Weather API'], fc_fallback: ['ค่าเฉลี่ยฤดูกาล', 'Seasonal fallback'], fc_model: ['โมเดล', 'Model'],
  fc_haze: ['หมอกควันพรุ่งนี้', 'Haze tomorrow'], haze_0: ['ใส', 'Clean'], haze_1: ['ปกติ', 'Normal'], haze_2: ['หมอกควัน', 'Haze'],
  actual: ['จริง', 'Actual'], band: ['ช่วง P10–P90', 'P10–P90 band'], rain: ['ฝน (มม.)', 'Rain (mm)'],
  today_hourly: ['วันนี้รายชั่วโมง: จริง vs พยากรณ์', 'Today hourly: actual vs forecast'], next7: ['8 วันข้างหน้า + ฝน', 'Next 8 days + rain'],
  next192: ['พยากรณ์รายชั่วโมง 8 วัน', 'Hourly forecast 8 days'], backtest: ['ผลทดสอบย้อนหลัง (backtest)', 'Backtest'],
  model_monitor: ['เฝ้าดูโมเดล / drift', 'Model monitor / drift'], drift: ['Drift', 'Drift'],
  actual_vs_expected: ['พลังงานรายวัน: จริง vs ที่ควรได้ (90 วัน)', 'Daily energy: actual vs expected (90 d)'],
  expected: ['ที่ควรได้', 'Expected'], expected_sofar: ['ควรได้ถึงตอนนี้', 'Expected so far'], deviation: ['ต่างจากที่ควรได้', 'Deviation'],
  best: ['ดีสุด', 'best'], level: ['ระดับ', 'Level'], season: ['ฤดู', 'Season'], model: ['โมเดล', 'Model'],
  // maintenance
  indicators: ['ตัวชี้วัด', 'Indicators'], plan: ['แผนบำรุงรักษา', 'Maintenance plan'], task: ['งาน', 'Task'],
  trigger: ['เหตุผล', 'Trigger'], recommended: ['วันที่แนะนำ', 'Recommended'], due_days: ['ถึงรอบ (วัน)', 'Due (days)'],
  value_thb: ['มูลค่าที่ได้ (บาท)', 'Value (THB)'], cost_thb: ['ค่าใช้จ่าย (บาท)', 'Cost (THB)'], shutdown: ['ต้องหยุดเครื่อง', 'Shutdown'],
  est_loss: ['เสียพลังงาน (kWh)', 'Loss (kWh)'], note: ['หมายเหตุ', 'Note'], last_done: ['ทำล่าสุด', 'Last done'],
  maint_events: ['ช่วงที่ผิดปกติ (maint events)', 'Abnormal periods (maint events)'], indicator: ['ตัวชี้วัด', 'Indicator'],
  start: ['เริ่ม', 'Start'], end: ['สิ้นสุด', 'End'], days: ['วัน', 'Days'], lost_kwh: ['เสีย (kWh)', 'Lost (kWh)'],
  lost_monthly: ['พลังงานที่เสียรายเดือน', 'Lost energy per month'], lost_7d: ['พลังงานที่เสีย 7 วัน', 'Lost energy 7 days'],
  l_string: ['สตริง', 'Strings'], l_soiling: ['ฝุ่น', 'Soiling'], l_downtime: ['หยุดเครื่อง', 'Downtime'], l_other: ['อธิบายไม่ได้', 'Unexplained'],
  string_dev: ['กระแสสตริงเทียบค่ากลาง', 'String current vs median'], string_dev_hist: ['ประวัติความต่างกระแสสตริง', 'String deviation history'],
  pr_soiling: ['PR และฝุ่นรายวัน', 'Daily PR and soiling'], analytics_summary: ['สรุปจากระบบ analytics', 'Analytics summary'],
  due_routine: ['รอบตามกำหนด', 'Routine due'], st_0: ['ปกติ', 'OK'], st_1: ['เฝ้าระวัง', 'Watch'], st_2: ['ต้องทำ', 'Action'], 'st_-1': ['ข้อมูลไม่พอ', 'No data'],
  tr_0: ['ปกติ', 'None'], tr_1: ['ตามรอบ', 'Routine'], tr_2: ['คุ้มค่าทำก่อนรอบ', 'Loss-justified'], tr_3: ['ซ่อมทันที', 'Fault'],
  act_0: ['ไม่มี', 'None'], act_1: ['ล้างแผง', 'Clean panels'], act_2: ['ตรวจสตริง', 'Check strings'], act_3: ['ตรวจอินเวอร์เตอร์', 'Check inverter'],
  act_4: ['ถ่ายภาพความร้อน', 'Thermography'], act_5: ['ทดสอบไฟฟ้า', 'Electrical test'], best_shutdown: ['วันที่หยุดเครื่องได้ดีสุด', 'Best shutdown day'],
  lost_thb_30d: ['เงินที่เสีย 30 วัน', 'Lost money 30 d'], yes: ['ใช่', 'Yes'], no: ['ไม่', 'No'],
  // thermal
  device: ['กล้อง', 'Camera'], frames: ['ประวัติเฟรม', 'Frame history'], hotspots: ['Hotspot อัตโนมัติ', 'Auto hotspots'],
  marks: ['จุดที่มาร์ก', 'Manual marks'], mark_mode: ['โหมดมาร์ก', 'Mark mode'], save_marks: ['บันทึกจุดมาร์ก', 'Save marks'],
  undo: ['ย้อน', 'Undo'], panel: ['แผง', 'Panel'], dt: ['ΔT', 'ΔT'], tmax: ['สูงสุด', 'Max'], tmin: ['ต่ำสุด', 'Min'], tmedian: ['มัธยฐาน', 'Median'],
  tmean: ['เฉลี่ย', 'Mean'], panel_map: ['ผังแผง 72 แผง (สีตามความรุนแรง)', 'Panel map 72 modules (by severity)'],
  no_frames: ['ยังไม่มีภาพความร้อน', 'No thermal frames yet'], dt_trend: ['แนวโน้ม ΔT สูงสุดต่อเฟรม', 'Max ΔT per frame'],
  mark_help: ['คลิกบนภาพเพื่อเพิ่มจุด เลือกระดับก่อนคลิก', 'Click the image to add a mark; pick severity first'],
  compare_strings: ['เทียบ string dev', 'vs string deviation'], unmapped_cam: ['กล้องนี้ยังไม่ได้ผูกกับสตริง (ตั้งใน Settings)', 'Camera not mapped to a string (see Settings)'],
  // system
  component: ['ส่วนประกอบ', 'Component'], last_seen: ['ล่าสุด', 'Last seen'], uploader: ['ตัวส่งข้อมูล (Acer)', 'Uploader (edge PC)'],
  collector: ['Collector FusionSolar', 'Collector FusionSolar'], analytics_hb: ['Analytics heartbeat', 'Analytics heartbeat'],
  watchdog: ['Watchdog', 'Watchdog'], wx_collector: ['ตัวเก็บข้อมูลอากาศ', 'Weather collector'], esp32_wx: ['สถานีอากาศ ESP32', 'ESP32 weather station'],
  cameras: ['กล้องความร้อน', 'Thermal cameras'], cloud: ['คลาวด์ (Vercel + Supabase)', 'Cloud (Vercel + Supabase)'],
  not_installed: ['ยังไม่ติดตั้ง', 'Not installed'], tasks: ['งานตั้งเวลา', 'Scheduled tasks'], fails: ['ล้มเหลวติดกัน', 'Fails in row'],
  // signals
  signal: ['สัญญาณ', 'Signal'], tag: ['Tag', 'Tag'], unit: ['หน่วย', 'Unit'], mapped: ['จับคู่แล้ว', 'Mapped signals'],
  unmapped: ['Tag ที่ยังจับคู่ไม่ได้ (เพิ่มใน aliases ของ signals.js)', 'Unmapped tags (add to aliases in signals.js)'],
  analytics_tags: ['Tag จากระบบ analytics', 'Analytics tags'], not_received: ['ยังไม่ได้รับ', 'not received'], source: ['ที่มา', 'Source'],
  // trends (History page)
  tr_presets: ['ชุดเทรนด์', 'Trend presets'], tr_filter: ['ค้นหาเทรนด์…', 'Quick text filter…'], tr_new: ['+ เทรนด์ใหม่', '+ New trend'],
  tr_builtin: ['มาตรฐาน', 'Standard'], tr_shared: ['ใช้ร่วมกัน (บันทึกโดยผู้ดูแล)', 'Shared (saved by admin)'], tr_mine: ['ของฉัน (เครื่องนี้)', 'Mine (this browser)'],
  r_day: ['วัน', 'Day'], r_week: ['สัปดาห์', 'Week'], r_month: ['เดือน', 'Month'], r_year: ['ปี', 'Year'],
  tr_latest: ['ล่าสุด', 'Now'], tr_freeze: ['หยุดข้อมูล', 'Freeze data'], tr_resume: ['อัปเดตต่อ', 'Resume'],
  tr_live: ['อัปเดตสด', 'Live updating'], tr_frozen: ['หยุดอยู่', 'Frozen'], tr_past: ['ดูย้อนหลัง', 'Viewing past'],
  tr_edit: ['แก้ไข', 'Edit'], tr_save_as: ['บันทึกเป็นชุดใหม่', 'Save as new'], tr_delete: ['ลบ', 'Delete'], tr_full: ['เต็มจอ', 'Full screen'],
  tr_legend: ['คำอธิบาย', 'Legend'], tr_finder: ['ตัวเลือกช่วงเวลา (ลากกรอบเพื่อเลื่อน / ลากขอบเพื่อย่อขยาย)', 'Finder (drag the box to move, drag its edges to resize)'],
  tr_name_th: ['ชื่อ (ไทย)', 'Name (Thai)'], tr_name_en: ['ชื่อ (อังกฤษ)', 'Name (English)'], tr_folder: ['หมวด', 'Folder'],
  tr_range: ['ช่วงเวลาเริ่มต้น', 'Default range'], tr_signals: ['สัญญาณในกราฟ', 'Signals in the chart'], tr_search_sig: ['ค้นหาสัญญาณ…', 'Search signals…'],
  tr_where: ['บันทึกที่', 'Save to'], tr_where_mine: ['เฉพาะเบราว์เซอร์นี้', 'This browser only'], tr_where_shared: ['ใช้ร่วมกันทุกคน (ต้องเข้าสู่ระบบผู้ดูแล)', 'Shared with everyone (admin login)'],
  tr_agg: ['ค่าที่แสดง (รายชม./รายวัน)', 'Value (hourly/daily)'], agg_avg: ['เฉลี่ย', 'Average'], agg_max: ['สูงสุด', 'Max'], agg_min: ['ต่ำสุด', 'Min'], agg_sum: ['ผลรวม', 'Sum'],
  tr_res: ['ความละเอียด', 'Resolution'], res_auto: ['อัตโนมัติ', 'Auto'], res_raw: ['5 นาที', '5 min'], res_hour: ['รายชั่วโมง', 'Hourly'], res_day: ['รายวัน', 'Daily'],
  tr_type: ['รูปแบบ', 'Style'], type_line: ['เส้น', 'Line'], type_bar: ['แท่ง', 'Bar'], tr_none: ['ไม่มีข้อมูลในช่วงนี้', 'No data in this range'],
  tr_confirm_del: ['ลบชุดเทรนด์นี้?', 'Delete this trend preset?'], tr_need_sig: ['เลือกสัญญาณอย่างน้อย 1 ตัว', 'Pick at least one signal'],
  tr_copy_of: ['สำเนา', 'Copy of'], tr_link: ['คัดลอกลิงก์', 'Copy link'], tr_copied: ['คัดลอกลิงก์แล้ว', 'Link copied'],
  tr_no_db: ['ยังไม่ได้สร้างตารางประวัติระยะยาวใน Supabase (history_v2.sql) — แสดงเฉพาะค่าดิบ', 'Long-term history tables not created yet (history_v2.sql) — raw data only'],
  // settings
  thresholds: ['เกณฑ์ alarm', 'Alarm thresholds'], thermal_cfg: ['ค่าตั้งภาพความร้อน / ผังกล้อง', 'Thermal / camera mapping'],
  saved: ['บันทึกแล้ว', 'Saved'], language: ['ภาษา', 'Language'], json_cfg: ['ค่าตั้งทั้งหมด (JSON)', 'Full config (JSON)'],
  demo_local: ['(โหมดสาธิต: บันทึกเฉพาะในเบราว์เซอร์นี้)', '(DEMO: saved in this browser only)'],
};
let lang = localStorage.getItem('pv20.lang') || 'th';
export const getLang = () => lang;
export function setLang(l) { lang = l; localStorage.setItem('pv20.lang', l); document.documentElement.lang = l; }
export function t(k) { const e = D[k]; return e ? e[lang === 'en' ? 1 : 0] : k; }
/** pick th/en from an object having th/en or text_th/text_en fields */
export function tl(o, base = '') {
  if (!o) return '';
  const th = o[base ? `${base}_th` : 'th'], en = o[base ? `${base}_en` : 'en'];
  return lang === 'en' ? (en ?? th ?? '') : (th ?? en ?? '');
}
