'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_URL = process.env.DATABASE_URL || '';
const TOP = 10;

/* ---------- STORAGE ---------- */
let store;
if (DB_URL) {
  const { Pool } = require('pg');
  const ssl = /sslmode=require|\.render\.com|neon\.tech|supabase\./.test(DB_URL) ? { rejectUnauthorized: false } : false;
  const pool = new Pool({ connectionString: DB_URL, ssl, max: 5 });
  store = {
    kind: 'postgres',
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS scores(
        name_key TEXT PRIMARY KEY, name TEXT NOT NULL, score INTEGER NOT NULL,
        wave INTEGER NOT NULL, diff INTEGER NOT NULL, kills INTEGER NOT NULL,
        created DATE NOT NULL DEFAULT CURRENT_DATE)`);
      await pool.query('CREATE INDEX IF NOT EXISTS scores_score_idx ON scores(score DESC)');
    },
    async submit(e) {
      await pool.query(
        `INSERT INTO scores(name_key,name,score,wave,diff,kills) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(name_key) DO UPDATE SET name=EXCLUDED.name,score=EXCLUDED.score,wave=EXCLUDED.wave,
         diff=EXCLUDED.diff,kills=EXCLUDED.kills,created=CURRENT_DATE WHERE scores.score < EXCLUDED.score`,
        [e.name.toLowerCase(), e.name, e.score, e.wave, e.diff, e.kills]);
      const r = await pool.query('SELECT COUNT(*)::int+1 AS rank FROM scores WHERE score > (SELECT score FROM scores WHERE name_key=$1)', [e.name.toLowerCase()]);
      return r.rows[0].rank;
    },
    async top() {
      const r = await pool.query(`SELECT name AS n, score AS s, wave AS w, diff AS d, to_char(created,'YYYY-MM-DD') AS t
        FROM scores ORDER BY score DESC, created ASC LIMIT ${TOP}`);
      return r.rows;
    }
  };
} else {
  const file = path.join(DATA_DIR, 'scores.json');
  let db = {};
  store = {
    kind: 'file',
    async init() {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { db = {}; }
    },
    save() { fs.writeFile(file, JSON.stringify(db), () => {}); },
    async submit(e) {
      const k = e.name.toLowerCase();
      if (!db[k] || db[k].s < e.score) {
        db[k] = { n: e.name, s: e.score, w: e.wave, d: e.diff, k: e.kills, t: new Date().toISOString().slice(0, 10) };
        this.save();
      }
      return Object.values(db).filter(r => r.s > db[k].s).length + 1;
    },
    async top() {
      return Object.values(db).sort((a, b) => b.s - a.s).slice(0, TOP).map(r => ({ n: r.n, s: r.s, w: r.w, d: r.d, t: r.t }));
    }
  };
}

/* ---------- YARDIMCILAR ---------- */
const hits = new Map(); // ip -> [timestamps]
function limited(ip) {
  const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 60000);
  a.push(now); hits.set(ip, a);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > 60000) hits.delete(k);
  return a.length > 10; // dakikada en fazla 10 skor gönderimi
}
function cleanName(n) {
  return String(n || '').replace(/[^\p{L}\p{N}_ .-]/gu, '').trim().slice(0, 12);
}
function int(v, lo, hi) {
  v = Math.round(Number(v));
  return Number.isFinite(v) && v >= lo && v <= hi ? v : null;
}
function send(res, code, obj, extra) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extra));
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', c => { b += c; if (b.length > 2048) { reject(new Error('big')); req.destroy(); } });
    req.on('end', () => resolve(b));
    req.on('error', reject);
  });
}

/* ---------- SUNUCU ---------- */
const server = http.createServer(async (req, res) => {
  try {
    const url = req.url.split('?')[0];
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

    if (url === '/healthz') return send(res, 200, { ok: true, store: store.kind });

    if (url === '/api/leaderboard' && req.method === 'GET') {
      return send(res, 200, await store.top());
    }

    if (url === '/api/score' && req.method === 'POST') {
      if (limited(ip)) return send(res, 429, { error: 'too many requests' });
      let j;
      try { j = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { error: 'bad json' }); }
      const e = {
        name: cleanName(j.name), score: int(j.score, 1, 10000000), wave: int(j.wave, 1, 300),
        diff: int(j.diff, 0, 3), kills: int(j.kills, 0, 100000)
      };
      if (!e.name || e.score === null || e.wave === null || e.diff === null || e.kills === null)
        return send(res, 400, { error: 'invalid' });
      return send(res, 200, { ok: true, rank: await store.submit(e) });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' });
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(path.join(PUB, 'index.html')).pipe(res);
    }
    send(res, 404, { error: 'not found' });
  } catch (err) {
    console.error(err);
    send(res, 500, { error: 'server error' });
  }
});

store.init().then(() => {
  server.listen(PORT, '0.0.0.0', () => console.log(`Pixel Siege on :${PORT} (${store.kind})`));
}).catch(err => { console.error('DB init failed', err); process.exit(1); });
