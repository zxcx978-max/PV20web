import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb, call } from './fake-db.js';
import { _setDb, evaluateTagAlarms, analyzeThermal, thermalAlarmConds, mergeConfig } from '../api/_lib.js';
import { resolveSignal, DEFAULT_CONFIG } from '../public/signals.js';
import ingest from '../api/ingest.js';
import thermal, { parseFrame } from '../api/thermal.js';
import admin, { cleanMarks, validateSettings } from '../api/admin.js';
import config from '../api/config.js';

process.env.INGEST_KEY = 'ing-test'; process.env.DEVICE_KEY = 'dev-test'; process.env.ADMIN_KEY = 'adm-test';
const cfg = mergeConfig();
const fresh = () => { const d = fakeDb(); _setDb(d); return d; };

// ------------------------------------------------------------ signals
test('resolveSignal maps confirmed tags and aliases', () => {
  assert.equal(resolveSignal('inv.active_power').id, 'ac_kw');
  assert.equal(resolveSignal('INV.PV3_I').id, 'pv3_i');
  assert.equal(resolveSignal('plant.day_power').id, 'plant_day_kwh');
  assert.equal(resolveSignal('perf.kw_expected_now').id, 'exp_kw');
  assert.equal(resolveSignal('nope.tag'), null);
});

// ------------------------------------------------------------ alarm engine
const now = new Date('2026-12-13T06:00:00Z');
const S = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v, ts: now.toISOString() }]));

test('no alarms for a healthy plant', () => {
  const c = evaluateTagAlarms(S({ pv1_i: 8, pv2_i: 8.1, pv3_i: 7.9, pv4_i: 8, inv_temp: 50, va: 231, vb: 229, vc: 230, hz: 50, data_valid: 1 }), {}, cfg, now);
  assert.deepEqual(c, []);
});
test('string deviation > 15% raises STR_DEV for that string only', () => {
  const c = evaluateTagAlarms(S({ pv1_i: 8, pv2_i: 8, pv3_i: 6, pv4_i: 8 }), {}, cfg, now);
  assert.deepEqual(c.map(x => x.key), ['STR_DEV:pv3']);
  assert.equal(c[0].value, -25);
});
test('string check skipped at night (median below min current)', () => {
  assert.deepEqual(evaluateTagAlarms(S({ pv1_i: 0.5, pv2_i: 0.1, pv3_i: 1, pv4_i: 0.2 }), {}, cfg, now), []);
});
test('inverter temperature warn vs alarm', () => {
  assert.equal(evaluateTagAlarms(S({ inv_temp: 70 }), {}, cfg, now)[0].severity, 1);
  assert.equal(evaluateTagAlarms(S({ inv_temp: 76 }), {}, cfg, now)[0].severity, 2);
});
test('grid V/Hz out of range, ignored when inverter off', () => {
  const k = evaluateTagAlarms(S({ va: 260, vb: 230, vc: 200, hz: 51 }), {}, cfg, now).map(x => x.key);
  assert.deepEqual(k, ['GRID_V:L1', 'GRID_V:L3', 'GRID_HZ']);
  assert.deepEqual(evaluateTagAlarms(S({ va: 0, vb: 0, vc: 0, hz: 0 }), {}, cfg, now), []);
});
test('stale data and data_valid = 0', () => {
  const old = { ac_kw: { value: 1, ts: '2026-12-13T05:00:00Z' }, data_valid: { value: 0, ts: '2026-12-13T05:00:00Z' } };
  const k = evaluateTagAlarms(old, {}, cfg, now).map(x => x.key);
  assert.deepEqual(k, ['DATA_STALE', 'DATA_INVALID']);
  // file_ts wins over tag ts (tags keep old ts when CSV cells are empty)
  assert.deepEqual(evaluateTagAlarms({ ac_kw: old.ac_kw }, {}, cfg, now, '2026-12-13T05:58:00Z'), []);
});
test('analytics status tags become alarms', () => {
  const c = evaluateTagAlarms({}, { 'mt.inv_temp_status': 1, 'mt.string_status': 2, 'mt.trigger_type': 3, 'fc.valid': 1 }, cfg, now);
  assert.deepEqual(c.map(x => [x.key, x.severity]), [['ANA:mt.string_status', 2], ['ANA:mt.inv_temp_status', 1], ['ANA:maint_fault', 2]]);
});

// ------------------------------------------------------------ thermal analysis
function frame(base = 30, spots = []) {
  const t = new Array(768).fill(base).map((v, i) => v + ((i * 7) % 5) * 0.1);
  for (const [x, y, v] of spots) t[y * 32 + x] = v;
  return t;
}
test('analyzeThermal finds hotspot, ΔT, severity and panel number', () => {
  const t = frame(30, [[20, 10, 55], [21, 10, 50], [20, 11, 48]]);
  const a = analyzeThermal(t, 32, 24, cfg, cfg.thermal.devices.cam1);
  assert.equal(a.hotspots.length, 1);
  const h = a.hotspots[0];
  assert.equal(h.x, 20); assert.equal(h.y, 10); assert.equal(h.size, 3);
  assert.ok(h.dt > 24 && h.dt < 25.1);
  assert.equal(h.severity, 2); assert.equal(a.severity, 2);
  assert.equal(h.panel, 12);   // x≈20.3 of 32 -> panel 12 of 18
});
test('uniform frame -> no hotspots, severity 0', () => {
  const a = analyzeThermal(frame(35), 32, 24, cfg, null);
  assert.equal(a.hotspots.length, 0); assert.equal(a.severity, 0);
  assert.deepEqual(thermalAlarmConds('cam1', a, null), []);
});
test('manual marks raise severity of the alarm', () => {
  const a = analyzeThermal(frame(35), 32, 24, cfg, null);
  const c = thermalAlarmConds('cam1', a, cfg.thermal.devices.cam1, [{ x: 1, y: 1, severity: 2 }]);
  assert.equal(c[0].severity, 2); assert.equal(c[0].key, 'HOTSPOT:cam1');
});

test('parseFrame accepts flat, 2D and string payloads, rejects bad data', () => {
  assert.equal(parseFrame({ temps: frame() }).w, 32);
  const rows = Array.from({ length: 24 }, () => new Array(32).fill(25));
  assert.deepEqual([parseFrame({ temps: rows }).w, parseFrame({ temps: rows }).h], [32, 24]);
  assert.equal(parseFrame({ temps: frame().join(',') }).temps.length, 768);
  assert.throws(() => parseFrame({ temps: [1, 2, 3] }), /w and h/);
  assert.throws(() => parseFrame({ temps: frame(30, [[0, 0, 400]]) }), /out of range/);
  assert.throws(() => parseFrame({ temps: frame(30, [[0, 0, NaN]]) }), /out of range/);
});

// ------------------------------------------------------------ routes
test('config: demo without env, url+anonKey with env', async () => {
  let r = await call(config, { method: 'GET' });
  assert.equal(r.payload.demo, true);
  process.env.SUPABASE_URL = 'https://x.supabase.co'; process.env.SUPABASE_ANON_KEY = 'anon';
  r = await call(config, { method: 'GET' });
  assert.deepEqual([r.payload.demo, r.payload.url, r.payload.anonKey], [false, 'https://x.supabase.co', 'anon']);
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY;
});

test('ingest rejects a wrong key', async () => {
  fresh();
  const r = await call(ingest, { headers: { 'x-ingest-key': 'bad' }, body: {} });
  assert.equal(r.statusCode, 401);
});

test('ingest tags -> tags_latest, history, alarm after 3 persistent cycles, then clear', async () => {
  const d = fresh();
  const ts = new Date().toISOString();
  const rows = (pv3) => [
    { tag: 'inv.active_power', value: '12.5', unit: 'kW', ts }, { tag: 'inv.data_valid', value: '1', ts },
    { tag: 'inv.pv1_i', value: '8', ts }, { tag: 'inv.pv2_i', value: '8', ts }, { tag: 'inv.pv3_i', value: String(pv3), ts },
    { tag: 'inv.pv4_i', value: '8', ts }, { tag: 'some.unknown', value: '1', ts }, { tag: 'inv.temperature', value: '', ts }];
  const send = pv3 => call(ingest, { headers: { 'x-ingest-key': 'ing-test' },
    body: { items: [{ kind: 'tags', src: 'all_tags', file_ts: ts, rows: rows(pv3) }] } });
  let r = await send(5);
  assert.equal(r.statusCode, 200, JSON.stringify(r.payload));
  assert.equal(r.payload.result[0].unmapped, 1);
  assert.equal(d.tables.tags_latest.find(x => x.tag === 'inv.active_power').value, 12.5);
  assert.ok(d.tables.signal_history.some(x => x.signal === 'ac_kw'));
  assert.equal((d.tables.alarms || []).length, 0);           // 1st cycle: not yet
  await send(5); r = await send(5);
  assert.deepEqual(r.payload.alarms.raised, ['STR_DEV:pv3']);
  assert.equal(d.tables.alarms[0].active, true);
  r = await send(8);
  assert.deepEqual(r.payload.alarms.cleared, ['STR_DEV:pv3']);
  assert.equal(d.tables.alarms[0].active, false);
  assert.deepEqual(d.tables.events.map(e => e.state), ['ALARM', 'NORMAL']);
});

test('ingest empty cell keeps previous value', async () => {
  const d = fresh();
  const ts = new Date().toISOString();
  const go = v => call(ingest, { headers: { 'x-ingest-key': 'ing-test' }, body: { kind: 'tags', src: 'all_tags', rows: [{ tag: 'inv.temperature', value: v, ts }] } });
  await go('45.5'); await go('');
  assert.equal(d.tables.tags_latest[0].value, 45.5);
});

test('ingest bundle / status / history; uploader heartbeat clears LINK_LOST', async () => {
  const d = fresh();
  d.tables.alarms = [{ id: 1, key: 'LINK_LOST', object: 'PV20 Edge PC', text_th: 'x', text_en: 'x', severity: 2, active: true }];
  const r = await call(ingest, { headers: { 'x-ingest-key': 'ing-test' }, body: { items: [
    { kind: 'bundle', name: 'analytics', data: { generated: 'now' } },
    { kind: 'status', component: 'uploader', data: { host: 'acer', event: 'start' } },
    { kind: 'history', rows: [{ signal: 'ac_kw', ts: '2026-12-01T03:00:00Z', value: 5 }, { signal: 'bogus', ts: '2026-12-01T03:00:00Z', value: 1 }] }] } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.payload));
  assert.equal(d.tables.bundles.find(b => b.name === 'analytics').data.generated, 'now');
  assert.equal(d.tables.alarms[0].active, false);
  assert.equal(r.payload.result[2].n, 1);
  assert.ok(d.tables.events.some(e => e.state === 'INFO'));
});

test('thermal: device POST stores frame x10, raises and clears HOTSPOT alarm', async () => {
  const d = fresh();
  let r = await call(thermal, { headers: { 'x-device-key': 'dev-test' }, body: { device: 'cam1', temps: frame(30, [[5, 5, 60]]), rssi: -60 } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.payload));
  const f = d.tables.thermal_frames[0];
  assert.equal(f.temps_x10.length, 768); assert.equal(f.temps_x10[5 * 32 + 5], 600);
  assert.equal(f.severity, 2); assert.equal(f.string_no, 1);
  assert.equal(d.tables.alarms[0].key, 'HOTSPOT:cam1');
  assert.ok(d.tables.system_status.find(s => s.component === 'thermal:cam1'));
  r = await call(thermal, { headers: { 'x-device-key': 'dev-test' }, body: { device: 'cam1', temps: frame(30) } });
  assert.deepEqual(r.payload.alarms.cleared, ['HOTSPOT:cam1']);
});
test('thermal: bad key 401, bad data 400, GET 405', async () => {
  fresh();
  assert.equal((await call(thermal, { headers: { 'x-device-key': 'x' }, body: { temps: frame() } })).statusCode, 401);
  assert.equal((await call(thermal, { headers: { 'x-device-key': 'dev-test' }, body: { temps: [1, 2] } })).statusCode, 400);
  assert.equal((await call(thermal, { method: 'GET', headers: {} })).statusCode, 405);
});

test('admin: check, ack one / all with events', async () => {
  const d = fresh();
  assert.equal((await call(admin, { headers: { 'x-admin-key': 'nope' }, body: { action: 'check' } })).statusCode, 401);
  assert.equal((await call(admin, { headers: { 'x-admin-key': 'adm-test' }, body: { action: 'check' } })).payload.ok, true);
  d.tables.alarms = [1, 2, 3].map(id => ({ id, key: 'K' + id, object: 'o', text_th: 't', text_en: 'e', severity: 1, active: id !== 3, acked_at: null }));
  let r = await call(admin, { headers: { 'x-admin-key': 'adm-test' }, body: { action: 'ack', id: 1, user: 'earth' } });
  assert.equal(r.payload.acked, 1);
  assert.equal(d.tables.alarms[0].acked_by, 'earth');
  r = await call(admin, { headers: { 'x-admin-key': 'adm-test' }, body: { action: 'ack', all: true } });
  assert.equal(r.payload.acked, 1);  // only #2 (active and not yet acked)
  assert.equal(d.tables.events.filter(e => e.state === 'ACK').length, 2);
});

test('admin: manual mark on newest frame raises HOTSPOT alarm', async () => {
  const d = fresh();
  await call(thermal, { headers: { 'x-device-key': 'dev-test' }, body: { device: 'cam1', temps: frame(30) } });
  assert.equal((d.tables.alarms || []).length, 0);
  const r = await call(admin, { headers: { 'x-admin-key': 'adm-test' }, body: { action: 'mark', frame_id: 1, marks: [{ x: 3, y: 4, severity: 2, note: 'MC4' }] } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.payload));
  assert.equal(d.tables.thermal_frames[0].marks[0].note, 'MC4');
  assert.deepEqual(r.payload.alarms.raised, ['HOTSPOT:cam1']);
  assert.throws(() => cleanMarks([{ x: 40, y: 1 }]), /outside/);
});

test('admin: settings validated and saved', async () => {
  const d = fresh();
  assert.throws(() => validateSettings({ alarms: { inv_temp_warn: 80, inv_temp_alarm: 70 } }), /inv_temp/);
  assert.throws(() => validateSettings([]), /object/);
  const r = await call(admin, { headers: { 'x-admin-key': 'adm-test' }, body: { action: 'settings', value: { alarms: { string_dev_pct: 12 } } } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.payload.config.alarms.string_dev_pct, 12);
  assert.equal(r.payload.config.alarms.inv_temp_warn, DEFAULT_CONFIG.alarms.inv_temp_warn);
  assert.equal(d.tables.settings[0].value.alarms.string_dev_pct, 12);
});
