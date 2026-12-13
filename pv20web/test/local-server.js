// Local stand-in for Vercel: serves the real api/*.js handlers on an in-memory DB (tests / offline dev)
// node test/local-server.js 8799   -> page on http://127.0.0.1:8799 (DEMO, no Supabase), DB as JSON on GET /__db
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeDb } from './fake-db.js';
import { _setDb } from '../api/_lib.js';
import ingest from '../api/ingest.js';
import thermal from '../api/thermal.js';
import admin from '../api/admin.js';
import config from '../api/config.js';

const port = +(process.argv[2] || 8799);
process.env.INGEST_KEY ||= 'local-ingest'; process.env.DEVICE_KEY ||= 'local-device'; process.env.ADMIN_KEY ||= 'local-admin';
const db = fakeDb(); _setDb(db);
const routes = { '/api/ingest': ingest, '/api/thermal': thermal, '/api/admin': admin, '/api/config': config };
http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/__db') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(db.tables)); }
  const fn = routes[url];
  if (!fn) {   // static files from public/
    const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    const f = path.normalize(path.join(pub, url === '/' ? 'index.html' : decodeURIComponent(url)));
    if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json' };
    res.setHeader('content-type', types[path.extname(f)] || 'application/octet-stream');
    return fs.createReadStream(f).pipe(res);
  }
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  const vreq = { method: req.method, headers: req.headers, body: raw ? JSON.parse(raw) : undefined };
  const vres = { headersSent: false, status(c) { res.statusCode = c; return this; },
    json(p) { this.headersSent = true; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(p)); return this; } };
  await fn(vreq, vres);
}).listen(port, '127.0.0.1', () => console.log(`local api on :${port}`));
