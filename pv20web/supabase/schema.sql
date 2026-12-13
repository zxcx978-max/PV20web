-- =====================================================================
-- PV20 SCADA Web  —  Supabase schema
-- วิธีใช้: Supabase Dashboard › SQL Editor › New query › วางทั้งไฟล์ › Run
-- รันซ้ำได้ (ใช้ if not exists ทุกที่)
-- =====================================================================

-- ---------- ค่าสดล่าสุดของทุก tag (all_tags / analytics_tags / sensor_tags)
create table if not exists tags_latest (
  tag         text primary key,
  signal      text,                 -- รหัสสัญญาณมาตรฐานของเว็บ (เช่น ac_kw, pv1_i) ถ้าจับคู่ได้
  value       double precision,
  unit        text,
  ts          timestamptz,          -- เวลาใน CSV (เวลาที่ค่าถูกวัด)
  src         text,                 -- all_tags | analytics | sensor
  updated_at  timestamptz not null default now()
);

-- ---------- ประวัติสัญญาณสำคัญ (ทุก 5 นาที) ใช้หน้า History
create table if not exists signal_history (
  signal  text not null,
  ts      timestamptz not null,
  value   double precision,
  primary key (signal, ts)
);
create index if not exists signal_history_ts on signal_history (ts);

-- ---------- ก้อนข้อมูล JSON (analytics bundle จาก dashboard.html, สถานะ alarm ฯลฯ)
create table if not exists bundles (
  name        text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

-- ---------- สถานะส่วนประกอบของระบบ (uploader, analytics heartbeat, watchdog, wx ...)
create table if not exists system_status (
  component   text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

-- ---------- Alarm (แถวที่ active = true คือ alarm ที่ยังไม่หาย)
create table if not exists alarms (
  id          bigserial primary key,
  key         text not null,        -- เช่น STR_DEV:pv3, INV_TEMP, HOTSPOT:cam1
  object      text not null,        -- ชื่ออุปกรณ์ที่แสดงในตาราง
  text_th     text not null,
  text_en     text not null,
  severity    smallint not null,    -- 1 = warning, 2 = alarm
  value       double precision,
  limit_txt   text,
  active      boolean not null default true,
  raised_at   timestamptz not null default now(),
  cleared_at  timestamptz,
  acked_at    timestamptz,
  acked_by    text
);
create unique index if not exists alarms_one_active on alarms (key) where active;
create index if not exists alarms_raised on alarms (raised_at desc);

-- ---------- Event log (แบบหน้า Events ของ Workplace X)
create table if not exists events (
  id          bigserial primary key,
  ts          timestamptz not null default now(),
  object      text not null,
  state       text not null,        -- ALARM | WARNING | NORMAL | ACK | INFO
  message_th  text not null,
  message_en  text not null,
  severity    smallint not null default 0,
  user_name   text,
  alarm_id    bigint
);
create index if not exists events_ts on events (ts desc);

-- ---------- ภาพความร้อน MLX90640 (32x24 = 768 ค่า เก็บเป็น 0.1 °C)
create table if not exists thermal_frames (
  id          bigserial primary key,
  device      text not null,
  ts          timestamptz not null,
  w           smallint not null,
  h           smallint not null,
  temps_x10   smallint[] not null,
  tmin        real, tmax real, tmean real, tmedian real,
  max_dt      real,                 -- ΔT ของ hotspot ที่ร้อนสุด เทียบค่ามัธยฐานของภาพ
  severity    smallint not null default 0,   -- 0 ปกติ 1 เฝ้าระวัง 2 ต้องแก้
  hotspots    jsonb not null default '[]',   -- ผลหาอัตโนมัติ
  marks       jsonb not null default '[]',   -- จุดที่คนมาร์กเอง
  string_no   smallint,
  note        text,
  created_at  timestamptz not null default now()
);
create index if not exists thermal_frames_dev_ts on thermal_frames (device, ts desc);
create index if not exists thermal_frames_ts on thermal_frames (ts desc);

-- ---------- ค่าตั้ง (เกณฑ์ alarm, ผังกล้อง ฯลฯ) แก้ได้จากหน้า Settings ของเว็บ
create table if not exists settings (
  key    text primary key,
  value  jsonb not null,
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- Row Level Security: ทุกคนอ่านได้ (ดูอย่างเดียว) — เขียนได้เฉพาะ API (service role)
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['tags_latest','signal_history','bundles','system_status',
                           'alarms','events','thermal_frames','settings']
  loop
    execute format('alter table %I enable row level security', t);
    if not exists (select 1 from pg_policies where tablename = t and policyname = 'public read') then
      execute format('create policy "public read" on %I for select to anon, authenticated using (true)', t);
    end if;
  end loop;
end $$;

-- =====================================================================
-- ฟังก์ชันตรวจ "ขาดการเชื่อมต่อ" + ล้างข้อมูลเก่า (ทำงานฝั่งคลาวด์ แม้เครื่อง Acer ดับ)
-- =====================================================================
create or replace function pv20_check_link() returns void
language plpgsql security definer as $$
declare
  last_seen timestamptz;
  stale_min int := coalesce((select (value->'alarms'->>'link_lost_min')::int from settings where key = 'config'), 20);
begin
  select updated_at into last_seen from system_status where component = 'uploader';
  if last_seen is null then return; end if;
  if last_seen < now() - make_interval(mins => stale_min) then
    if not exists (select 1 from alarms where key = 'LINK_LOST' and active) then
      with a as (
        insert into alarms (key, object, text_th, text_en, severity, limit_txt)
        values ('LINK_LOST', 'PV20 Edge PC',
                'ขาดการเชื่อมต่อกับเครื่อง Acer (ไม่ได้รับข้อมูล)',
                'Link lost to edge PC (no data received)', 2, '> ' || stale_min || ' min')
        returning id)
      insert into events (object, state, message_th, message_en, severity, alarm_id)
      select 'PV20 Edge PC', 'ALARM', 'ขาดการเชื่อมต่อกับเครื่อง Acer', 'Link lost to edge PC', 2, id from a;
    end if;
  end if;
end $$;

create or replace function pv20_prune() returns void
language plpgsql security definer as $$
declare
  keep_hist int := coalesce((select (value->'history'->>'retention_days')::int from settings where key = 'config'), 365);
  keep_th   int := coalesce((select (value->'thermal'->>'keep_days')::int from settings where key = 'config'), 90);
begin
  delete from signal_history where ts < now() - make_interval(days => keep_hist);
  delete from events where ts < now() - interval '400 days';
  delete from thermal_frames
   where ts < now() - make_interval(days => keep_th)
     and severity = 0 and marks = '[]'::jsonb;
end $$;

-- ---------- (ทางเลือก) ตั้งเวลาด้วย pg_cron
-- เปิดก่อนที่ Database › Extensions › pg_cron แล้วรัน 2 บรรทัดนี้:
-- select cron.schedule('pv20-link', '*/5 * * * *', 'select pv20_check_link()');
-- select cron.schedule('pv20-prune', '15 3 * * *', 'select pv20_prune()');
