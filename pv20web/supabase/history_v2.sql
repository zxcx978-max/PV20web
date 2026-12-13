-- =====================================================================
-- PV20 SCADA Web — History v2 (ข้อมูลย้อนหลัง + หน้าเทรนด์)
-- วิธีใช้: Supabase Dashboard › SQL Editor › New query › วางทั้งไฟล์ › Run
-- รันซ้ำได้ ไม่ลบข้อมูลเดิม
--
--   signal_history  (เดิม)  ค่าดิบทุก 5 นาที   เก็บ 365 วัน (pv20_prune)
--   signal_hourly   (ใหม่)  รายชั่วโมง avg/min/max   เก็บถาวร
--   signal_daily    (ใหม่)  รายวัน avg/min/max/sum   เก็บถาวร (วันตามเวลาไทย)
--   trend_presets   (ใหม่)  ชุดเทรนด์ที่ผู้ดูแลบันทึกไว้ให้ทุกคนใช้
-- =====================================================================

create table if not exists signal_hourly (
  signal  text not null,
  ts      timestamptz not null,          -- ต้นชั่วโมง
  avg     real,
  min     real,
  max     real,
  n       smallint not null default 1,
  primary key (signal, ts)
);

create table if not exists signal_daily (
  signal  text not null,
  day     date not null,                 -- วันที่ตามเวลาไทย
  avg     real,
  min     real,
  max     real,
  sum     real,                          -- ผลรวมค่ารายชั่วโมง (เช่น kWh รายชั่วโมง -> kWh ทั้งวัน)
  n       smallint not null default 1,
  primary key (signal, day)
);

create table if not exists trend_presets (
  id          bigserial primary key,
  name_th     text not null,
  name_en     text,
  folder      text not null default 'custom',
  spec        jsonb not null,
  sort        int not null default 100,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['signal_hourly','signal_daily','trend_presets'] loop
    execute format('alter table %I enable row level security', t);
    if not exists (select 1 from pg_policies where tablename = t and policyname = 'public read') then
      execute format('create policy "public read" on %I for select to anon, authenticated using (true)', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- สรุปค่าดิบ -> รายชั่วโมง -> รายวัน สำหรับช่วงเวลาที่กำหนด
-- (API เรียกทุกครั้งที่รับข้อมูลใหม่ และหลังนำเข้าข้อมูลย้อนหลัง)
-- ---------------------------------------------------------------------
create or replace function pv20_rollup(p_from timestamptz, p_to timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  h0 timestamptz := date_trunc('hour', p_from);
  d0 date := (date_trunc('hour', p_from) at time zone 'Asia/Bangkok')::date;
  d1 date := (p_to at time zone 'Asia/Bangkok')::date;
  nh int; nd int;
begin
  insert into signal_hourly (signal, ts, avg, min, max, n)
  select signal, date_trunc('hour', ts), avg(value), min(value), max(value), least(count(*), 32767)
    from signal_history
   where ts >= h0 and ts < p_to and value is not null
   group by 1, 2
  on conflict (signal, ts) do update
    set avg = excluded.avg, min = excluded.min, max = excluded.max, n = excluded.n;
  get diagnostics nh = row_count;

  insert into signal_daily (signal, day, avg, min, max, sum, n)
  select signal, (ts at time zone 'Asia/Bangkok')::date, avg(avg), min(min), max(max), sum(avg), least(count(*), 32767)
    from signal_hourly
   where ts >= (d0::timestamp at time zone 'Asia/Bangkok')
     and ts <  ((d1 + 1)::timestamp at time zone 'Asia/Bangkok')
   group by 1, 2
  on conflict (signal, day) do update
    set avg = excluded.avg, min = excluded.min, max = excluded.max, sum = excluded.sum, n = excluded.n;
  get diagnostics nd = row_count;
  return jsonb_build_object('hourly', nh, 'daily', nd);
end $$;
revoke execute on function pv20_rollup(timestamptz, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- ดึงข้อมูลเทรนด์ในครั้งเดียว เลือกความละเอียดเองตามช่วงเวลา
--   p_res = auto : ช่วง <= 8 วัน ใช้ค่าดิบ, <= 120 วัน ใช้รายชั่วโมง, ยาวกว่านั้นใช้รายวัน
--                  (สัญญาณที่ไม่มีข้อมูลระดับนั้น จะลดไปใช้ระดับถัดไปเอง)
-- ผลลัพธ์ { signal: { res, data: [[ms, v] | [ms, avg, min, max] | [ms, avg, min, max, sum]] } }
-- ---------------------------------------------------------------------
create or replace function pv20_trend(p_signals text[], p_from timestamptz, p_to timestamptz, p_res text default 'auto')
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  s text; arr jsonb; r text; out jsonb := '{}'::jsonb;
  span interval := p_to - p_from;
begin
  if coalesce(array_length(p_signals, 1), 0) > 40 then raise exception 'too many signals'; end if;
  if span > interval '15 years' then raise exception 'range too long'; end if;
  foreach s in array p_signals loop
    arr := null; r := null;
    if p_res = 'raw' or (p_res = 'auto' and span <= interval '8 days 1 hour') then
      select jsonb_agg(jsonb_build_array((extract(epoch from ts) * 1000)::bigint, value) order by ts) into arr
        from signal_history where signal = s and ts >= p_from and ts <= p_to;
      if arr is not null then r := 'raw'; end if;
    end if;
    if arr is null and (p_res = 'hour' or (p_res in ('auto', 'raw') and span <= interval '121 days')) then
      select jsonb_agg(jsonb_build_array((extract(epoch from ts) * 1000)::bigint, avg, min, max) order by ts) into arr
        from signal_hourly where signal = s and ts >= date_trunc('hour', p_from) and ts <= p_to;
      if arr is not null then r := 'hour'; end if;
    end if;
    if arr is null then
      select jsonb_agg(jsonb_build_array((extract(epoch from (day::timestamp at time zone 'Asia/Bangkok')) * 1000)::bigint,
                                         avg, min, max, sum) order by day) into arr
        from signal_daily
       where signal = s
         and day >= (p_from at time zone 'Asia/Bangkok')::date
         and day <= (p_to at time zone 'Asia/Bangkok')::date;
      if arr is not null then r := 'day'; end if;
    end if;
    out := out || jsonb_build_object(s, jsonb_build_object('res', r, 'data', coalesce(arr, '[]'::jsonb)));
  end loop;
  return out;
end $$;
grant execute on function pv20_trend(text[], timestamptz, timestamptz, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- ช่วงข้อมูลที่มี (ใช้วาดแถบ Finder)
-- ---------------------------------------------------------------------
create or replace function pv20_data_span() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'daily_from', (select min(day) from signal_daily),
    'daily_to',   (select max(day) from signal_daily),
    'rows', jsonb_build_object(
      'raw',    (select reltuples::bigint from pg_class where relname = 'signal_history'),
      'hourly', (select reltuples::bigint from pg_class where relname = 'signal_hourly'),
      'daily',  (select reltuples::bigint from pg_class where relname = 'signal_daily')),
    'db_mb', (select round(pg_database_size(current_database()) / 1048576.0))
  );
$$;
grant execute on function pv20_data_span() to anon, authenticated;
