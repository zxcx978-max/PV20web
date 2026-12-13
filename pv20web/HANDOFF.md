# HANDOFF — PV20 SCADA Web (คล้าย SYS600) บน Vercel + Supabase
สรุป ณ 13 ธ.ค. 2569 14:30 · **โค้ดครบทุกส่วนแล้ว ทดสอบในเครื่องผ่าน** เหลือ deploy จริง (ดู README_TH.md)

## 1. คำสั่งงาน (requirement จากผู้ใช้)
สร้างเว็บ Dashboard หน้าตาและการทำงานคล้าย MicroSCADA X SYS600 / Workplace X ขึ้นคลาวด์ เปิดได้จากทุกที่
แสดงค่าทั้งหมดแบบ SCADA รองรับภาพ Thermal Scan และ **รวมระบบพยากรณ์ (Forecast/Analytics) ที่มีอยู่แล้วด้วย**

คำตอบของผู้ใช้:
| เรื่อง | คำตอบ |
|---|---|
| คลาวด์ | **Vercel + Supabase (ฟรี)** |
| แหล่งข้อมูลอินเวอร์เตอร์ | **all_tags.csv บนเครื่อง Acer** → ตัวส่งข้อมูล (uploader) ส่งขึ้นคลาวด์ ห้ามให้คลาวด์ login FusionSolar เอง (token 305 / rate limit 407) |
| ESP32 สถานีอากาศ | ยังไม่ใช้ → ทำหน้าและช่องรองรับไว้ก่อน (tag `sens.*`) |
| ผู้ใช้ | **เปิดให้ทุกคนดูได้ (ดูอย่างเดียว)** · งานเขียน (ack alarm, มาร์ก hotspot, ตั้งค่า) ใช้รหัสผู้ดูแล |
| กล้อง Thermal | **กล้อง DIY IoT: MLX90640 (32×24) ส่งตารางอุณหภูมิ 768 ค่า** |
| ภาพเข้าระบบ | ส่งขึ้นคลาวด์/ไดรฟ์ → ดึงกลับมาที่คอม → ส่งขึ้นเว็บ (รองรับทั้ง ESP32 POST ตรง และโฟลเดอร์บน Acer) |
| หา hotspot | **ทำทั้งสองแบบ** (อัตโนมัติ + คนมาร์กเอง) |
| ผังแผง | **4 สตริง × 18 แผง × 260 W = 18.72 kWp** (72 แผง) |
| หน้าแรก | **SLD ภาพรวม PV → MPPT → อินเวอร์เตอร์ → กริด** |
| ภาษา | **สลับไทย/อังกฤษได้** |
| Alarm | ข้อมูลค้าง/collector หยุด/data_valid=0 · กระแสสตริงต่างกัน >15% · อุณหภูมิอินเวอร์เตอร์/แรงดัน/ความถี่หลุดช่วง · Hotspot ΔT เกินเกณฑ์ |
| ข้อห้าม | ไม่ใช้โลโก้/ชื่อ Hitachi หรือ MicroSCADA (หน้าตาคล้ายได้) |

## 2. ข้อมูลระบบที่พบ (สำคัญต่อการออกแบบ)
- เครื่อง Acer (desktop-vf79jie) คือเครื่องที่มี collector, SYS600 และ analytics
- Collector: `C:\Users\Acer\Desktop\DATA\Fusionsolar20Kw\` → `DATA\realtime\all_tags.csv` (TAG,VALUE,UNIT,TIMESTAMP ทุก 5 นาที), `DATA\history\inverter_log.csv`, `power_daily.csv`, `power_hourly_history.csv`, `weather_daily.csv`
- ชื่อ tag ที่ยืนยันแล้ว: `inv.active_power`, `inv.data_valid`, `inv.total_energy`, `plant.day_power`, `plant.total_power`, `weather.temp_max/temp_min/solar_MJ/rain_mm`, `hour.00..23` — **ชื่อที่เหลือยังไม่ยืนยัน** (ใช้ alias ใน `public/signals.js`)
- คอลัมน์ inverter_log: active_power_kW, mppt_power_kW, efficiency_pct, Ia_A..Ic_A, Va_V..Vc_V, freq_Hz, PV1_A..PV4_A, PV1_V..PV4_V, temp_C
- **ระบบ Analytics/Forecast มีอยู่แล้ว**: `C:\Users\Acer\Desktop\DATA\Forecast\analytics\` (อ่าน README_TH.md)
  - task: Hourly (นาที 01), Daily (00:20), Train (อา. 01:30), Watchdog (ทุก 15 นาที), Weather collector (นาที 50)
  - ผลลัพธ์: `Fusionsolar20Kw\DATA\realtime\analytics_tags.csv` (75 tag: fc.*, perf.*, mt.*, ana.*, wx.*), `sensor_tags.csv` (sens.*)
  - **`analytics\output\dashboard.html` เขียนใหม่ทุกชั่วโมง มี JSON ครบชุดใน `<script id="data" type="application/json">`**: tags, status, fc_hourly (P10/P50/P90 192 ชม.), fc_daily (8 วัน), days_rain, plan (แผนบำรุงรักษา), hist (kwh/expected/pr/soiling/health/rain/str1-4 รายวันตั้งแต่ ธ.ค. 2567), lost_monthly, backtest → **uploader ส่ง JSON นี้เป็น bundle 'analytics' ได้เลย ไม่ต้องแก้โค้ดเดิม**
  - สถานะ: `cache\heartbeat.json`, `output\watchdog.json`, `cache\wx_status.json`, `output\model_monitor.json`, `maintenance_plan.csv`, `maintenance_days.csv`, `output\maint_events.csv`
  - สถานะ 0 ปกติ / 1 เฝ้าระวัง / 2 ต้องทำ / -1 ข้อมูลไม่พอ · วันที่เป็น YYMMDD · next_action_code 1 ล้างแผง 2 ตรวจสตริง 3 ตรวจอินเวอร์เตอร์ 4 ถ่ายภาพความร้อน 5 ทดสอบไฟฟ้า
  - ผลล่าสุด (13 ธ.ค. 13:01): พยากรณ์วันนี้ 70.2 kWh, planner แนะนำ **ถ่ายภาพความร้อนด่วน 14 ธ.ค.** (PR ต่ำกว่าคาด -15%) และตรวจสตริง/อินเวอร์เตอร์/ทดสอบไฟฟ้า 15 ธ.ค., อุณหภูมิอินเวอร์เตอร์ 7 วัน 71 °C (เฝ้าระวัง)
  - ⚠️ wx_collector ไม่ได้รันตั้งแต่ 12 ธ.ค. 19:22 (ไฟล์อากาศเก่า 17.6 ชม. analytics ดึง API เองแทน) — ควรตรวจ task PV20_Weather_Collector
- เกณฑ์จาก config analytics: v_nominal 230 V ±10%, Hz 49.5–50.5, inverter temp 65/75 °C, string watch 5% / action 15%
- พิกัด 13.651, 100.4943 · ค่าไฟ 4.23 บาท/kWh

## 3. สถาปัตยกรรมที่เลือก
```
Acer: collector (เดิม) + analytics (เดิม) + MLX90640 inbox folder
   └─ edge/pv20_cloud_uploader.py (Python stdlib, task ทุกนาที)
        POST /api/ingest  (x-ingest-key)  : tags(all_tags/analytics/sensor), bundle(analytics), status, history(backfill)
        POST /api/thermal (x-device-key)  : เฟรม MLX90640  ← ESP32 POST ตรงได้ด้วย
Vercel: public/ (หน้าเว็บ static) + api/*.js (serverless, service role key)
Supabase: tags_latest, signal_history, bundles, system_status, alarms, events, thermal_frames, settings
          RLS อ่านได้ทุกคน เขียนได้เฉพาะ API · pg_cron: pv20_check_link (LINK_LOST), pv20_prune
หน้าเว็บอ่าน Supabase ตรงด้วย anon key (ได้จาก GET /api/config) · ไม่มี config = โหมด DEMO ใช้ demo_bundle.json
```
Env บน Vercel: `SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, INGEST_KEY, DEVICE_KEY, ADMIN_KEY`

## 4. ทำเสร็จแล้ว (ไฟล์ในโฟลเดอร์ pv20web/)
- [x] `package.json`, `vercel.json` (outputDirectory public, ESM)
- [x] `supabase/schema.sql` — ตารางทั้งหมด + RLS + pv20_check_link + pv20_prune
- [x] `public/signals.js` — SIGNALS (id, aliases, unit, dp, hist, th/en), resolveSignal(), INVERTER_LOG_COLUMNS, DEFAULT_CONFIG (เกณฑ์ alarm, ผังกล้อง cam1→PV1 แผง 1–18), mergeConfig()
- [x] `api/_lib.js` — db(), requireKey(), handler(), alarm engine `evaluateTagAlarms()` (stale ใช้ file_ts ของ all_tags, persist 3 รอบ), `syncAlarms(scope, conds)` (raise/update/clear + events), `analyzeThermal()` (median, flood-fill hotspot, ΔT, severity, map เป็นเลขแผง), `thermalAlarmConds()`
- [x] `api/ingest.js` — tags/bundle/status/history, เก็บ history เฉพาะ signal ที่ hist=true, เคลียร์ LINK_LOST เมื่อ uploader กลับมา, ประเมิน alarm ทุกครั้ง
- [x] `public/demo_bundle.json` — JSON จริงจาก dashboard.html (13 ธ.ค. 13:01)

## 5. งานที่เหลือ (ตามลำดับ)
1. [x] `api/thermal.js` — รับ 768 ค่า / 2D / ข้อความ, ตรวจ -40..300 °C, analyze, insert temps_x10, status `thermal:<device>`, sync alarm `HOTSPOT:<device>` (รับทั้ง DEVICE_KEY และ INGEST_KEY ใน header x-device-key)
2. [x] `api/admin.js` (check / ack {id|all} / mark {frame_id, marks} / settings {value} พร้อมตรวจค่า) และ `api/config.js`
3. [x] หน้าเว็บ 12 หน้า: SLD, สตริง, ผังแผง 4×18, Alarms, Events, History, Forecast, Maintenance, Thermal, System overview, Signals, Settings
   - ไฟล์: index.html, style.css, app.js (data source Supabase/DEMO, top bar, polling 20 s, เสียง alarm), core.js, views.js, sld.js, fcmaint.js, thermalview.js, i18n.js, demo.js
   - ย้าย evaluateTagAlarms / analyzeThermal / thermalAlarmConds ไป `public/analysis.js` (ใช้ร่วมกันทั้ง API และโหมด DEMO; `_lib.js` re-export ให้)
   - Chart.js 4.6 + date adapter + supabase-js 2 เก็บใน `public/vendor/` (ไม่พึ่ง CDN)
4. [x] `edge/pv20_cloud_uploader.py` + config.example.json + run_uploader.bat + INSTALL_UPLOADER_TASK.bat (PowerShell Register-ScheduledTask, IgnoreNew)
5. [x] `esp32/thermal_mlx90640_post/thermal_mlx90640_post.ino` + secrets.example.h
6. [x] ทดสอบ: `npm test` = node --test 22 ข้อ (alarm, thermal, ingest, admin, config บน fake DB) + `test/test_uploader.py` 5 ข้อ (uploader → API handler จริง → DB ในหน่วยความจำ) ผ่านทั้งหมด · เปิดหน้าเว็บโหมด DEMO ด้วย Chrome headless ทุกหน้า ไม่มี error · README_TH.md
7. [x] เขียนสรุปลงโปรเจกต์ Claude

### สิ่งที่ยังไม่ได้ทดสอบกับของจริง
- ยังไม่ได้ deploy Vercel/Supabase จริง (ไม่มีบัญชี) — ทางอ่านข้อมูลของหน้าเว็บผ่าน supabase-js ทดสอบไม่ได้ในเครื่อง
- ESP32 sketch ยังไม่ได้ compile/แฟลชกับบอร์ดจริง
- รูปแบบ analytics_tags.csv / sensor_tags.csv สมมติว่าเป็น TAG,VALUE,UNIT,TIMESTAMP เหมือน all_tags (reader ยืดหยุ่นชื่อหัวคอลัมน์)
- รูปแบบ watchdog.json ไม่มีตัวอย่าง หน้า System แสดงแบบสรุปทั่วไป
- ชื่อ tag ส่วนใหญ่ใน signals.js ยังไม่ยืนยัน → ดูหน้า Signals หลังต่อข้อมูลจริง

## 6. ข้อควรระวัง
- รัน collector ได้ตัวเดียว · uploader อ่านอย่างเดียว
- ค่าว่างใน CSV = คงค่าเดิม · Supabase ฟรี 500 MB → เก็บ history เฉพาะ ~25 signal, retention 365 วัน
- Vercel Hobby cron ได้วันละครั้ง → ใช้ pg_cron ตรวจ link lost
- ห้ามใส่รหัสผ่าน/API key ลงโค้ด (config.json ของ analytics มี key ThingSpeak ได้ — ห้ามคัดลอกขึ้นเว็บ)
