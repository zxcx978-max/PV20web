# PV20 SCADA Web — คู่มือติดตั้ง (Vercel + Supabase ฟรี)

เว็บ Dashboard แบบห้องควบคุม (SCADA) ของโรงไฟฟ้า PV20 18.72 kWp เปิดดูได้จากทุกที่
รวม SLD, alarm/event, ประวัติ, พยากรณ์, แผนบำรุงรักษา และภาพความร้อน MLX90640

```
เครื่อง Acer: collector (เดิม) + analytics (เดิม) + โฟลเดอร์ thermal_inbox
   └─ edge/pv20_cloud_uploader.py  (ทุก 1 นาที, อ่านอย่างเดียว)
        POST /api/ingest  (x-ingest-key)  ค่า tag, bundle analytics, สถานะ, ประวัติ
        POST /api/thermal (x-device-key)  ภาพ MLX90640   ← ESP32 ส่งตรงได้ด้วย
Vercel : public/ (หน้าเว็บ) + api/*.js (เขียนลง DB ด้วย service role key)
Supabase: ตาราง + RLS อ่านได้ทุกคน เขียนได้เฉพาะ API + pg_cron ตรวจขาดการเชื่อมต่อ
```

ถ้ายังไม่ได้ตั้งค่า Supabase หน้าเว็บจะเข้า **โหมดสาธิต (DEMO)** อัตโนมัติ โดยใช้ผลจริงของระบบ analytics
(13 ธ.ค. 2569) ใน `public/demo_bundle.json` · รหัสผู้ดูแลในโหมดสาธิตคือ `demo`

---

## ขั้นที่ 1  สร้าง Supabase (ฟรี)

1. เข้า https://supabase.com › New project (เลือก region Singapore) ตั้งรหัสผ่านฐานข้อมูลเก็บไว้เอง
2. เมนู **SQL Editor › New query** › วางเนื้อหาทั้งไฟล์ `supabase/schema.sql` › **Run** (รันซ้ำได้ ไม่เสียข้อมูล)
3. เมนู **Database › Extensions** › เปิด `pg_cron` แล้วกลับไป SQL Editor รัน 2 บรรทัดนี้
   ```sql
   select cron.schedule('pv20-link', '*/5 * * * *', 'select pv20_check_link()');
   select cron.schedule('pv20-prune', '15 3 * * *', 'select pv20_prune()');
   ```
   (ตัวแรกยก alarm `LINK_LOST` เมื่อเครื่อง Acer เงียบเกิน 20 นาที แม้เครื่องดับ · ตัวที่สองลบข้อมูลเก่า)
4. เมนู **Project Settings › API** จดไว้ 3 ค่า: `Project URL`, `anon public`, `service_role` (ค่า service_role ห้ามเปิดเผย)

## ขั้นที่ 2  สร้างรหัส 3 ชุด

ใช้ PowerShell บนเครื่องไหนก็ได้ รัน 3 ครั้ง ได้รหัสสุ่มคนละค่า:
```powershell
[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
```
| ชื่อ | ใช้กับ |
|---|---|
| `INGEST_KEY` | ตัวส่งข้อมูลบนเครื่อง Acer |
| `DEVICE_KEY` | ESP32 กล้อง MLX90640 |
| `ADMIN_KEY` | ผู้ดูแลบนหน้าเว็บ (ack alarm, มาร์ก hotspot, ตั้งค่า) |

## ขั้นที่ 3  Deploy ขึ้น Vercel (ฟรี)

ทางที่ง่ายที่สุด:
1. สร้าง repository **private** บน GitHub แล้วอัปโหลดโฟลเดอร์ `pv20web` ทั้งหมด (`.gitignore` กันไฟล์ลับไว้แล้ว)
2. https://vercel.com › Add New › Project › Import repository นั้น
   - Framework Preset: **Other** · Build Command: เว้นว่าง · Output Directory: `public` (มีใน `vercel.json` แล้ว)
3. ก่อนกด Deploy เปิด **Environment Variables** ใส่ 6 ค่า (ดู `.env.example`):
   `SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, INGEST_KEY, DEVICE_KEY, ADMIN_KEY`
4. Deploy แล้วเปิด `https://<ชื่อโปรเจกต์>.vercel.app/api/config` ต้องเห็น `"demo":false`
   (ถ้าแก้ env ทีหลัง ต้องกด Redeploy)

หรือใช้ Vercel CLI จากโฟลเดอร์นี้: `npx vercel` แล้ว `npx vercel --prod`

## ขั้นที่ 4  ติดตั้งตัวส่งข้อมูลบนเครื่อง Acer

ต้องมี Python 3.8 ขึ้นไป (เครื่องนี้มีอยู่แล้วเพราะ analytics ใช้) ไม่ต้องติดตั้ง package เพิ่ม

1. คัดลอกโฟลเดอร์ `edge` ไปไว้ เช่น `C:\PV20web\edge`
2. คัดลอก `config.example.json` เป็น `config.json` แล้วแก้
   - `base_url` = URL ของ Vercel
   - `ingest_key` = ค่า `INGEST_KEY` (หรือเว้นว่างแล้วตั้งตัวแปรระบบ `PV20_INGEST_KEY` แทน)
   - ตรวจ path `collector_dir`, `analytics_dir`, `thermal_inbox` ให้ตรงเครื่อง
3. ทดสอบโดยไม่ส่งจริง: เปิด cmd ในโฟลเดอร์นั้น › `run_uploader.bat --dry-run`
4. ดับเบิลคลิก `INSTALL_UPLOADER_TASK.bat` จะสร้าง task **PV20_Cloud_Uploader** ทุก 1 นาที
   (Do not start a new instance, หยุดเองถ้าเกิน 5 นาที) และส่งรอบแรกทันที
5. เติมประวัติย้อนหลังจาก `inverter_log.csv` (ทำครั้งเดียว): `run_uploader.bat --backfill 30`
6. log อยู่ที่ `edge\uploader.log` · ส่งทุกไฟล์ใหม่ทันที: `run_uploader.bat --force`

ตัวส่งข้อมูล **อ่านอย่างเดียว** ไม่เขียนอะไรลงโฟลเดอร์ collector/analytics และไม่ login FusionSolar เอง
จะส่งไฟล์ก็ต่อเมื่อไฟล์เปลี่ยน (ดูจากเวลาแก้ไข+ขนาด) ถ้าส่งไม่สำเร็จจะลองใหม่รอบถัดไป

| ไฟล์บน Acer | ไปที่ |
|---|---|
| `Fusionsolar20Kw\DATA\realtime\all_tags.csv` | ค่าสด + ประวัติ + alarm |
| `...\realtime\analytics_tags.csv`, `sensor_tags.csv` | tag fc.* perf.* mt.* sens.* |
| `analytics\output\dashboard.html` (JSON ใน `<script id="data">`) | หน้า Forecast / Maintenance |
| `analytics\cache\heartbeat.json`, `wx_status.json`, `output\watchdog.json`, `model_monitor.json`, `maint_events.csv` | หน้า System overview / Maintenance |
| `thermal_inbox\*.csv` / `*.json` | หน้า Thermal |

## ขั้นที่ 5  กล้องความร้อน MLX90640

ส่งได้ 2 ทาง (ใช้พร้อมกันได้)

**ก. ESP32 ส่งตรง** — `esp32/thermal_mlx90640_post/`
1. Arduino IDE › Boards Manager ติดตั้ง *esp32 by Espressif* · Library Manager ติดตั้ง *Adafruit MLX90640*
2. ต่อสาย VIN→3V3, GND→GND, SDA→GPIO21, SCL→GPIO22
3. คัดลอก `secrets.example.h` เป็น `secrets.h` ใส่ Wi-Fi, `API_URL` (`https://.../api/thermal`), `DEVICE_KEY`, `DEVICE_ID`
4. Upload · ค่าเริ่มต้นถ่ายทุก 15 นาที ช่วง 08:00–16:00 เฉลี่ย 4 เฟรมก่อนส่ง (แก้ได้ที่หัวไฟล์ .ino)

**ข. วางไฟล์ในโฟลเดอร์ `thermal_inbox` บน Acer** (เช่น ดึงจากไดรฟ์/คลาวด์มาไว้)
- CSV 24 บรรทัด × 32 ค่า (°C) หรือบรรทัดเดียว 768 ค่า
- หรือ JSON `{"device":"cam1","ts":"2026-12-13 10:30:00","temps":[...768 ค่า]}`
- ตั้งชื่อไฟล์ `cam1_20261213_103000.csv` ได้ชื่อกล้องและเวลาจากชื่อไฟล์ (ถ้าไม่มีใช้เวลาแก้ไขไฟล์)
- uploader จำไฟล์ที่ส่งแล้ว ไม่ส่งซ้ำ ไฟล์เสียจะถูกข้ามและบันทึกใน log

**ผูกกล้องกับแผง**: เว็บ › ตั้งค่า › `devices` เช่น
```json
{ "cam1": { "string": 1, "panel_from": 1, "panel_to": 18, "label": "MLX90640 #1" } }
```
แปลว่า cam1 มองสตริง PV1 แผง 1–18 จากซ้ายไปขวาของภาพ ระบบจะแปลงตำแหน่ง hotspot เป็นเลขแผงให้

การหา hotspot อัตโนมัติ: พิกเซลที่ร้อนกว่าค่ามัธยฐานของภาพเกิน `hotspot_min_dt` (5 K) รวมกลุ่มเป็นจุด
ΔT ≥ 10 K = เตือน, ≥ 20 K = Alarm (`HOTSPOT:<กล้อง>`) · ผู้ดูแลมาร์กจุดเองได้ที่หน้า Thermal › โหมดมาร์ก

## ขั้นที่ 6  ใช้งานหน้าเว็บ

- ทุกคนเปิดดูได้ (อ่านอย่างเดียว) · กดรูปกุญแจ 🔒 แล้วใส่ `ADMIN_KEY` เพื่อ ack alarm / มาร์ก hotspot / แก้ค่าตั้ง
- ปุ่ม TH/EN สลับภาษา · 🔔 เปิด/ปิดเสียงเตือนเมื่อมี alarm ใหม่ (เบราว์เซอร์ต้องมีการคลิกหน้าเว็บก่อน 1 ครั้งจึงมีเสียง)
- หน้าเว็บดึงข้อมูลใหม่ทุก 20 วินาที · ไฟสถานะมุมขวาบนเป็นแดงเมื่อ uploader เงียบเกิน 20 นาที
- คลิกค่าใดๆ ใน SLD เพื่อดูกราฟย้อนหลัง · หน้า History เลือกได้ไม่จำกัดสัญญาณ ดาวน์โหลด CSV ได้
- บังคับโหมดสาธิตได้ด้วย `?demo=1` ท้าย URL

### ชื่อ tag ที่ยังไม่ยืนยัน
หน้า **สัญญาณทั้งหมด** จะแสดง tag จาก `all_tags.csv` ที่ยังจับคู่ไม่ได้ ถ้าเห็นชื่อจริงของค่าที่ต้องการ
(เช่นกระแส PV, แรงดันเฟส, อุณหภูมิ) ให้เพิ่มชื่อนั้นลงใน `aliases` ของสัญญาณนั้นใน `public/signals.js` แล้ว deploy ใหม่

### Alarm ที่มี
| key | เงื่อนไข (แก้เกณฑ์ได้ในหน้า ตั้งค่า) |
|---|---|
| `DATA_STALE` | all_tags.csv เก่ากว่า 15 นาที (collector หยุด) |
| `DATA_INVALID` | `inv.data_valid` = 0 |
| `LINK_LOST` | ไม่ได้รับอะไรจาก Acer เกิน 20 นาที (pg_cron) |
| `STR_DEV:pvN` | กระแสสตริงต่างจากค่ากลาง > 15% (เฉพาะกลางวัน, ต่อเนื่อง 3 รอบ) |
| `INV_TEMP` | ≥ 65 °C เตือน, ≥ 75 °C alarm |
| `GRID_V:Lx`, `GRID_HZ` | 230 V ±10%, 49.5–50.5 Hz |
| `HOTSPOT:<กล้อง>` | ΔT ≥ 10 / 20 K หรือมีจุดที่ผู้ดูแลมาร์ก |
| `ANA:*` | สถานะ mt.*_status = 1/2 จากระบบ analytics, planner trigger 3, ana.stale, fc.valid = 0 |

## ขนาดข้อมูล (ฟรี)
- Supabase ฟรี 500 MB: เก็บประวัติเฉพาะ 24 สัญญาณที่ `hist: true` ทุก 5 นาที ≈ 3 MB/สัญญาณ/ปี, ภาพความร้อน ~2 KB/เฟรม
  ลบอัตโนมัติ: ประวัติ > 365 วัน, เฟรมปกติที่ไม่มีมาร์ก > 90 วัน
- Vercel Hobby: เรียก API ประมาณ 1,500 ครั้ง/วัน ไม่เกินโควตา
- Supabase ฟรีจะ "pause" โปรเจกต์ที่ไม่มีการใช้งาน 7 วัน — uploader ส่งทุกนาทีจึงไม่ถูก pause

## พัฒนา/ทดสอบบนเครื่อง
```bash
npm install
npm test          # unit test API 22 ข้อ + ทดสอบ uploader → API แบบ end-to-end 5 ข้อ
npm run dev       # http://127.0.0.1:8799  (หน้าเว็บโหมดสาธิต + API จริงบนฐานข้อมูลในหน่วยความจำ)
```

## โครงสร้างไฟล์
```
api/        _lib.js (DB, alarm sync)  ingest.js  thermal.js  admin.js  config.js
public/     index.html style.css app.js core.js views.js sld.js fcmaint.js thermalview.js
            i18n.js signals.js analysis.js (กฎ alarm + วิเคราะห์ภาพ ใช้ร่วมกับ API) demo.js demo_bundle.json vendor/
supabase/   schema.sql
edge/       pv20_cloud_uploader.py config.example.json run_uploader.bat INSTALL_UPLOADER_TASK.bat
esp32/      thermal_mlx90640_post/ (.ino + secrets.example.h)
test/       api.test.js test_uploader.py fake-db.js local-server.js
```

## ปัญหาที่พบบ่อย
| อาการ | ตรวจ |
|---|---|
| หน้าเว็บขึ้น "โหมดสาธิต" ทั้งที่ deploy แล้ว | env `SUPABASE_URL`/`SUPABASE_ANON_KEY` ใน Vercel แล้ว Redeploy |
| uploader log ขึ้น HTTP 401 | `ingest_key` ไม่ตรง `INGEST_KEY` |
| ไฟแดง "ขาดการเชื่อมต่อ" | task PV20_Cloud_Uploader ทำงานไหม, อินเทอร์เน็ตของ Acer, ดู `uploader.log` |
| alarm `DATA_STALE` | collector FusionSolar หยุด (ไม่ใช่ปัญหาของเว็บ) |
| ค่าบางช่องใน SLD เป็น — | ชื่อ tag ไม่ตรง ดูหน้า สัญญาณทั้งหมด แล้วเพิ่ม alias |
| การ์ด Weather collector สีส้ม | task PV20_Weather_Collector ไม่ได้รัน (พบตั้งแต่ 12 ธ.ค. 19:22) |

ไม่มีการใช้โลโก้หรือชื่อผลิตภัณฑ์ของผู้ผลิตระบบ SCADA รายใด หน้าตาออกแบบใหม่ในสไตล์ห้องควบคุม

## ประวัติระยะยาว + หน้าเทรนด์ (History v2)
1. Supabase › SQL Editor › New query › วางไฟล์ `supabase/history_v2.sql` › Run (รันครั้งเดียว รันซ้ำได้)
   - `signal_history` ค่าดิบ 5 นาที เก็บ 365 วัน · `signal_hourly` / `signal_daily` เก็บถาวร · `trend_presets` ชุดเทรนด์ที่บันทึกร่วม
   - `pv20_rollup()` สรุปค่าดิบเป็นรายชั่วโมง/รายวัน (API เรียกเองทุกครั้งที่รับข้อมูล) · `pv20_trend()` ให้หน้าเว็บดึงกราฟในครั้งเดียว
2. นำเข้าข้อมูลย้อนหลังทั้งหมด (ครั้งเดียว) บนเครื่อง Acer:
   `python pv20_cloud_uploader.py --config config.json --import-history`
   (inverter_log, power_daily/hourly, weather_daily, weather_hourly_archive, air_quality, ผล analytics ANA_*, FusionSolar export fs2 30 นาที)
3. หลังจากนั้น uploader รอบปกติ (ทุกนาที) จะส่งส่วนใหม่ของไฟล์ประวัติเมื่อไฟล์เปลี่ยนเอง
4. หน้า "ประวัติ / แนวโน้ม": เลือกชุดเทรนด์ทางซ้าย · วัน/สัปดาห์/เดือน/ปี · ◀ ▶ · Finder ลากกรอบ · อัปเดตสดทุก 1 นาที · หยุดข้อมูล
   - เพิ่มเทรนด์ใหม่: "+ เทรนด์ใหม่" เลือกสัญญาณได้ไม่จำกัด → บันทึกเฉพาะเบราว์เซอร์นี้ หรือใช้ร่วมกันทุกคน (ต้องเข้าสู่ระบบผู้ดูแล)
   - ความละเอียดเลือกเอง: ≤ 8 วัน ค่าดิบ, ≤ 120 วัน รายชั่วโมง, ยาวกว่านั้นรายวัน
