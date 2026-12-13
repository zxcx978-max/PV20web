// Minimal in-memory stand-in for the parts of supabase-js the API uses (tests only)
const PK = { tags_latest: ['tag'], bundles: ['name'], system_status: ['component'], settings: ['key'],
  signal_history: ['signal', 'ts'], signal_hourly: ['signal', 'ts'], signal_daily: ['signal', 'day'], alarms: ['id'], events: ['id'], thermal_frames: ['id'] };
const SERIAL = new Set(['alarms', 'events', 'thermal_frames', 'trend_presets']);
const DEFAULTS = {
  alarms: () => ({ active: true, raised_at: new Date().toISOString(), cleared_at: null, acked_at: null, acked_by: null }),
  events: () => ({ ts: new Date().toISOString() }),
  thermal_frames: () => ({ marks: [], hotspots: [] }),
};

export function fakeDb() {
  const tables = {}; const seq = {};
  const T = n => (tables[n] ||= []);
  const key = (n, r) => (PK[n] || ['id']).map(k => r[k]).join('|');

  class Q {
    constructor(t) { this.t = t; this.f = []; this.op = 'select'; this.ret = false; }
    select(c, o = {}) { if (this.op !== 'select') this.ret = true; if (o.head) this.head = true; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(c, v) { this.f.push(r => r[c] === v); return this; }
    is(c, v) { this.f.push(r => (r[c] ?? null) === v); return this; }
    order(c, o = {}) { this.ord = [c, o.ascending !== false]; return this; }
    limit(n) { this.lim = n; return this; }
    insert(rows) { this.op = 'insert'; this.rows = [].concat(rows); return this; }
    upsert(rows, o = {}) { this.op = 'upsert'; this.rows = [].concat(rows); this.o = o; return this; }
    update(v) { this.op = 'update'; this.val = v; return this; }
    single() { this.one = 'single'; return this; }
    maybeSingle() { this.one = 'maybe'; return this; }
    run() {
      const tb = T(this.t); let out = [];
      if (this.op === 'insert') {
        for (const r of this.rows) {
          const row = { ...(DEFAULTS[this.t]?.() || {}), ...r };
          if (SERIAL.has(this.t)) row.id = (seq[this.t] = (seq[this.t] || 0) + 1);
          if (this.t === 'alarms' && tb.some(a => a.active && a.key === row.key)) return { data: null, error: { message: 'dup active' } };
          tb.push(row); out.push(row);
        }
      } else if (this.op === 'upsert') {
        for (const r of this.rows) {
          const i = tb.findIndex(x => key(this.t, x) === key(this.t, r));
          if (i >= 0) { if (!this.o.ignoreDuplicates) tb[i] = { ...tb[i], ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) }; out.push(tb[i]); }
          else { tb.push({ ...r }); out.push(r); }
        }
      } else if (this.op === 'delete') {
        for (let i = tb.length - 1; i >= 0; i--) if (this.f.every(f => f(tb[i]))) out.push(...tb.splice(i, 1));
      } else if (this.op === 'update') {
        for (const r of tb) if (this.f.every(f => f(r))) { Object.assign(r, this.val); out.push(r); }
      } else {
        out = tb.filter(r => this.f.every(f => f(r)));
        if (this.ord) { const [c, asc] = this.ord; out = [...out].sort((a, b) => (a[c] > b[c] ? 1 : -1) * (asc ? 1 : -1)); }
        if (this.lim) out = out.slice(0, this.lim);
      }
      out = out.map(r => ({ ...r }));
      if (this.head) return { data: null, count: out.length, error: null };
      if (this.op !== 'select' && !this.ret) return { data: null, error: null };
      if (this.one) {
        if (this.one === 'single' && out.length !== 1) return { data: null, error: { message: 'not single' } };
        return { data: out[0] ?? null, error: null };
      }
      return { data: out, error: null };
    }
    then(res, rej) { try { res(this.run()); } catch (e) { rej(e); } }
  }
  const rpcCalls = [];
  return { from: t => new Q(t), tables, rpcCalls,
    async rpc(name, args) { rpcCalls.push([name, args]); return { data: { hourly: 0, daily: 0 }, error: null }; } };
}

// fake req/res for Vercel-style handlers
export async function call(fn, { method = 'POST', headers = {}, body } = {}) {
  const req = { method, headers, body };
  const res = { statusCode: 200, headersSent: false, payload: null,
    status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; this.headersSent = true; return this; } };
  await fn(req, res);
  return res;
}
