'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const zlib = require('node:zlib');

// Agents keep-alive para o relay (mata o handshake TLS por segmento)
const relayAgents = {
  'http:': new http.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 30000 }),
  'https:': new https.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 30000 }),
};

const ROOT_DIR = __dirname;
const DATA_DIR = process.env.PLASMA_DATA_DIR || path.join(ROOT_DIR, 'data');
const DOWNLOADS_DIR = process.env.PLASMA_DOWNLOADS_DIR || path.join(ROOT_DIR, 'biblioteca', 'Downloads');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DB_PATH = path.join(DATA_DIR, 'plasma.db');
const DEFAULT_PORT = Number(process.env.PORT || 3030);

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

// ---------- Database ----------
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    color TEXT DEFAULT '#8b5cf6',
    avatar TEXT DEFAULT '🎬',
    is_kids INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS online_watchlist (
    profile_id INTEGER NOT NULL,
    tmdb_id INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    title TEXT NOT NULL,
    year TEXT DEFAULT '',
    poster TEXT DEFAULT '',
    backdrop TEXT DEFAULT '',
    overview TEXT DEFAULT '',
    rating REAL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (profile_id, media_type, tmdb_id),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS online_history (
    profile_id INTEGER NOT NULL,
    tmdb_id INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    title TEXT NOT NULL,
    year TEXT DEFAULT '',
    poster TEXT DEFAULT '',
    backdrop TEXT DEFAULT '',
    overview TEXT DEFAULT '',
    rating REAL DEFAULT 0,
    season INTEGER DEFAULT 1,
    episode INTEGER DEFAULT 1,
    server_id TEXT DEFAULT 'vidsrc',
    updated_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (profile_id, media_type, tmdb_id),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS online_episode_progress (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id INTEGER NOT NULL,
    tmdb_id INTEGER NOT NULL,
    media_type TEXT NOT NULL DEFAULT 'movie',
    season INTEGER DEFAULT 1,
    episode INTEGER DEFAULT 1,
    position_sec INTEGER DEFAULT 0,
    duration_sec INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(profile_id, media_type, tmdb_id, season, episode)
  );

  CREATE TABLE IF NOT EXISTS custom_repos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'archive_collection',
    url TEXT NOT NULL,
    last_synced_at TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS custom_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    media_type TEXT NOT NULL DEFAULT 'movie',
    category TEXT DEFAULT 'Filmes',
    year TEXT DEFAULT '',
    poster TEXT DEFAULT '',
    description TEXT DEFAULT '',
    stream_url TEXT DEFAULT '',
    page_url TEXT DEFAULT '',
    episodes_json TEXT DEFAULT '[]',
    repo_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (repo_id) REFERENCES custom_repos(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS profile_title_flags (
    profile_id INTEGER NOT NULL,
    tmdb_id INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    flag TEXT NOT NULL, -- 'hidden' | 'watched'
    title TEXT DEFAULT '',
    poster TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (profile_id, media_type, tmdb_id, flag),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS offline_downloads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    media_type TEXT DEFAULT 'movie',
    year TEXT DEFAULT '',
    poster TEXT DEFAULT '',
    overview TEXT DEFAULT '',
    source_url TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_size INTEGER DEFAULT 0,
    downloaded_bytes INTEGER DEFAULT 0,
    status TEXT DEFAULT 'downloading', -- 'downloading' | 'ready' | 'error'
    error TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    password_plain_hint TEXT DEFAULT '',
    display_name TEXT DEFAULT '',
    role TEXT DEFAULT 'user', -- 'admin' | 'user'
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS auth_sessions (
    token TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    username TEXT DEFAULT '',
    message TEXT NOT NULL,
    status TEXT DEFAULT 'open', -- 'open' | 'done'
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    type TEXT DEFAULT 'info',
    title TEXT NOT NULL,
    body TEXT DEFAULT '',
    is_read INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS favorites (
    profile_id INTEGER NOT NULL,
    tmdb_id INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    title TEXT NOT NULL,
    year TEXT DEFAULT '',
    poster TEXT DEFAULT '',
    backdrop TEXT DEFAULT '',
    overview TEXT DEFAULT '',
    rating REAL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (profile_id, media_type, tmdb_id),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS waitlist (
    profile_id INTEGER NOT NULL,
    tmdb_id INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    title TEXT NOT NULL,
    year TEXT DEFAULT '',
    release_date TEXT DEFAULT '',
    poster TEXT DEFAULT '',
    backdrop TEXT DEFAULT '',
    overview TEXT DEFAULT '',
    rating REAL DEFAULT 0,
    notified INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (profile_id, media_type, tmdb_id),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS user_ratings (
    profile_id INTEGER NOT NULL,
    tmdb_id INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    score REAL NOT NULL,
    updated_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (profile_id, media_type, tmdb_id),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
  );
`);

// Safe migrations for existing databases
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('profiles', 'is_master', 'INTEGER DEFAULT 0');
ensureColumn('profiles', 'pin_hash', "TEXT DEFAULT ''");
ensureColumn('profiles', 'max_rating', "TEXT DEFAULT ''");
ensureColumn('profiles', 'prefs_json', "TEXT DEFAULT '{}'");
ensureColumn('online_history', 'position_sec', 'REAL DEFAULT 0');
ensureColumn('online_history', 'duration_sec', 'REAL DEFAULT 0');
ensureColumn('online_history', 'watched', 'INTEGER DEFAULT 0');
ensureColumn('custom_repos', 'owner_account_id', 'INTEGER DEFAULT 0');
ensureColumn('custom_repos', 'status', "TEXT DEFAULT 'approved'");
ensureColumn('custom_items', 'owner_account_id', 'INTEGER DEFAULT 0');
ensureColumn('custom_items', 'status', "TEXT DEFAULT 'approved'");
ensureColumn('profiles', 'account_id', 'INTEGER DEFAULT 0');

function randomDigits(len) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String(crypto.randomInt(0, 10));
  }
  return out;
}

function hashPassword(pw) {
  return crypto.createHash('sha256').update(`plasma-pw-v1:${String(pw || '')}`).digest('hex');
}

function pushNotification(accountId, type, title, body = '') {
  if (!accountId) return;
  db.prepare('INSERT INTO notifications (account_id, type, title, body) VALUES (?, ?, ?, ?)').run(
    Number(accountId),
    String(type || 'info'),
    String(title || ''),
    String(body || '')
  );
}

function notifyAdmins(type, title, body = '') {
  const admins = db.prepare("SELECT id FROM accounts WHERE role = 'admin' AND active = 1").all();
  for (const a of admins) pushNotification(a.id, type, title, body);
}

// Seed initial Admin account (10-digit random username + 6-digit random password) if none exists
if (db.prepare("SELECT COUNT(*) AS c FROM accounts WHERE role = 'admin'").get().c === 0) {
  const adminUser = String(process.env.PLASMA_ADMIN_USER || randomDigits(10));
  const adminPass = String(process.env.PLASMA_ADMIN_PASS || randomDigits(6));
  const info = db
    .prepare('INSERT INTO accounts (username, password_hash, password_plain_hint, display_name, role, active) VALUES (?, ?, ?, ?, ?, 1)')
    .run(adminUser, hashPassword(adminPass), adminPass, 'Administrador', 'admin');
  const credsPath = path.join(DATA_DIR, 'admin-credentials.txt');
  try {
    fs.writeFileSync(
      credsPath,
      `Plasma Admin Credentials\nUsername (10 digits): ${adminUser}\nPassword (6 digits): ${adminPass}\n`
    );
  } catch {}
  console.log(`\n🔐 Conta Admin inicial criada!`);
  console.log(`   Usuário: ${adminUser}`);
  console.log(`   Senha:   ${adminPass}`);
  console.log(`   (Salvo em ${credsPath})\n`);
  // Associa perfis existentes à conta admin
  db.prepare('UPDATE profiles SET account_id = ? WHERE account_id = 0 OR account_id IS NULL').run(info.lastInsertRowid);
  db.prepare('UPDATE custom_repos SET owner_account_id = ? WHERE owner_account_id = 0').run(info.lastInsertRowid);
  db.prepare('UPDATE custom_items SET owner_account_id = ? WHERE owner_account_id = 0').run(info.lastInsertRowid);
}

// ----- Sessão Supabase (modo nuvem): valida o JWT do login via JWKS público -----
const SUPABASE_URL = 'https://uenapmeypsdyjwuiumbf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_SNoeppfGHdNIJubeSR6Gbw_5ddcWhbQ';
let sbJwksCache = { keys: null, ts: 0 };
const sbAuthCache = new Map(); // token -> { account, ts }

function b64urlToJson(part) {
  const pad = part.length % 4 === 0 ? '' : '='.repeat(4 - (part.length % 4));
  return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8'));
}

async function getSupabaseJwks() {
  if (sbJwksCache.keys && Date.now() - sbJwksCache.ts < 3600000) return sbJwksCache.keys;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, {
    headers: { apikey: SUPABASE_ANON_KEY },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`jwks HTTP ${r.status}`);
  const j = await r.json();
  sbJwksCache = { keys: j.keys || [], ts: Date.now() };
  return sbJwksCache.keys;
}

function verifySupabaseJwt(token, keys) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('formato');
  const header = b64urlToJson(parts[0]);
  const payload = b64urlToJson(parts[1]);
  if (payload.exp && payload.exp * 1000 < Date.now() - 30000) throw new Error('jwt expirado');
  const jwk = keys.find((k) => k.kid === header.kid) || keys[0];
  if (!jwk) throw new Error('sem chave JWKS');
  const keyObj = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const data = Buffer.from(parts[0] + '.' + parts[1]);
  const sig = Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  let ok = false;
  if (header.alg === 'RS256') {
    ok = crypto.verify('RSA-SHA256', data, keyObj, sig);
  } else if (header.alg === 'ES256') {
    let der;
    if (sig.length === 64) {
      const r = sig.slice(0, 32);
      const s2 = sig.slice(32);
      const pr = r[0] & 0x80 ? Buffer.from([0]) : Buffer.alloc(0);
      const ps = s2[0] & 0x80 ? Buffer.from([0]) : Buffer.alloc(0);
      const body = Buffer.concat([Buffer.from([0x02, pr.length + r.length]), pr, r, Buffer.from([0x02, ps.length + s2.length]), ps, s2]);
      der = Buffer.concat([Buffer.from([0x30, body.length]), body]);
    } else {
      der = sig;
    }
    ok = crypto.verify('sha256', data, keyObj, der);
  } else if (header.alg === 'HS256') {
    const secret = process.env.SUPABASE_JWT_SECRET || '';
    if (!secret) throw new Error('HS256 sem SUPABASE_JWT_SECRET');
    ok = crypto.createHmac('sha256', secret).update(data).digest('base64url') === parts[2];
  } else {
    throw new Error(`alg ${header.alg} não suportado`);
  }
  if (!ok) throw new Error('assinatura inválida');
  return payload;
}

// Aquece o JWKS no boot e renova a cada 55min (getAuthAccount é síncrono e usa o cache)
getSupabaseJwks().catch((e) => console.warn('[Plasma Auth] JWKS inicial falhou:', e.message));
setInterval(() => getSupabaseJwks().catch(() => {}), 55 * 60000).unref();

function getAuthAccount(req) {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : String(req.headers['x-auth-token'] || '').trim();
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT a.id, a.username, a.display_name, a.role, a.active
       FROM auth_sessions s JOIN accounts a ON a.id = s.account_id
       WHERE s.token = ? AND a.active = 1`
    )
    .get(token);
  if (row) return row;

  // Modo nuvem: JWT do Supabase (login pela nuvem) — sessões locais não o conhecem
  if (token.split('.').length === 3) {
    const cached = sbAuthCache.get(token);
    if (cached && Date.now() - cached.ts < 300000) return cached.account;
    try {
      const keys = sbJwksCache.keys;
      if (!keys) {
        getSupabaseJwks().catch(() => {});
        return null;
      }
      const payload = verifySupabaseJwt(token, keys);
      const email = String(payload.email || '').toLowerCase();
      const username = email.replace(/@plasma\.local$/, '');
      const acc = db
        .prepare('SELECT id, username, display_name, role, active FROM accounts WHERE active = 1 AND (lower(username) = lower(?) OR lower(display_name) = lower(?))')
        .get(username, username);
      if (!acc) {
        console.warn(`[Plasma Auth] JWT Supabase válido mas sem conta local para "${email}"`);
        return null;
      }
      sbAuthCache.set(token, { account: acc, ts: Date.now() });
      if (sbAuthCache.size > 200) sbAuthCache.clear();
      return acc;
    } catch (e) {
      console.warn(`[Plasma Auth] JWT Supabase rejeitado: ${e.message}`);
      return null;
    }
  }
  return null;
}

function checkWaitlistReleasesForAccount(accountId) {
  if (!accountId) return;
  const today = new Date().toISOString().slice(0, 10);
  const items = db
    .prepare(
      `SELECT w.* FROM waitlist w
       JOIN profiles p ON p.id = w.profile_id
       WHERE p.account_id = ? AND w.notified = 0 AND w.release_date != '' AND w.release_date <= ?`
    )
    .all(accountId, today);
  for (const w of items) {
    pushNotification(accountId, 'release', `Lançamento disponível: ${w.title}`, `Chegou a data de lançamento (${w.release_date}) do título da sua lista de espera.`);
    db.prepare('UPDATE waitlist SET notified = 1 WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?').run(
      w.profile_id,
      w.media_type,
      w.tmdb_id
    );
  }
}

if (db.prepare('SELECT COUNT(*) AS c FROM profiles').get().c === 0) {
  db.prepare('INSERT INTO profiles (name, color, avatar, is_master) VALUES (?, ?, ?, 1)').run('Principal', '#8b5cf6', '🎬');
}

// Garantir que sempre exista exatamente 1 perfil Master (o primeiro criado caso nenhum esteja marcado)
if (db.prepare('SELECT COUNT(*) AS c FROM profiles WHERE is_master = 1').get().c === 0) {
  const firstProf = db.prepare('SELECT id FROM profiles ORDER BY id ASC LIMIT 1').get();
  if (firstProf) {
    db.prepare('UPDATE profiles SET is_master = 1 WHERE id = ?').run(firstProf.id);
  }
}

function hashPin(pin) {
  const clean = String(pin || '').trim();
  if (!clean) return '';
  return crypto.createHash('sha256').update(`plasma-pin-v1:${clean}`).digest('hex');
}

function isValidPin(pin) {
  return /^\d{4,6}$/.test(String(pin || '').trim());
}

function formatPublicProfile(row) {
  if (!row) return null;
  let prefs = {};
  try {
    prefs = JSON.parse(row.prefs_json || '{}') || {};
  } catch {
    prefs = {};
  }
  return {
    id: row.id,
    name: row.name,
    color: row.color || '#8b5cf6',
    avatar: row.avatar || '🎬',
    is_kids: Boolean(row.is_kids),
    is_master: Boolean(row.is_master),
    has_pin: Boolean(row.pin_hash),
    max_rating: row.max_rating || (row.is_kids ? '10' : ''),
    prefs,
  };
}

function getMasterProfileRow() {
  return (
    db.prepare('SELECT * FROM profiles WHERE is_master = 1 ORDER BY id ASC LIMIT 1').get() ||
    db.prepare('SELECT * FROM profiles ORDER BY id ASC LIMIT 1').get()
  );
}

function getProfileRow(req) {
  const h = Number(req.headers['x-profile-id'] || 0);
  if (h > 0) {
    const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(h);
    if (row) return row;
  }
  return getMasterProfileRow();
}

function isKidsProfile(req) {
  try {
    return Boolean(getProfileRow(req)?.is_kids);
  } catch {
    return false;
  }
}


function verifyMasterPinFromReq(req, body = {}) {
  const master = getMasterProfileRow();
  if (!master || !master.pin_hash) return true;
  const supplied = String(body.masterPin || req.headers['x-master-pin'] || '').trim();
  return supplied && hashPin(supplied) === master.pin_hash;
}

const activeFileDownloads = new Map();

function sanitizeFileName(name) {
  return String(name || 'video')
    .replace(/[^a-zA-Z0-9À-ÿ._ -]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 90);
}

function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? String(row.value) : fallback;
}

function setSetting(key, value) {
  if (value === '' || value === null || value === undefined) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    return;
  }
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, String(value));
}

function getTmdbKey() {
  return getSetting('tmdb_api_key', '').trim();
}

// ---------- Helpers ----------
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 2 * 1024 * 1024) {
        req.destroy();
        return reject(new Error('Corpo da requisição muito grande.'));
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function getProfileId(req) {
  const h = Number(req.headers['x-profile-id'] || 0);
  if (h > 0) {
    const row = db.prepare('SELECT id FROM profiles WHERE id = ?').get(h);
    if (row) return row.id;
  }
  const first = db.prepare('SELECT id FROM profiles ORDER BY id ASC LIMIT 1').get();
  return first ? first.id : 1;
}

// ---------- TMDB HTTP Fetch with Lightweight Memory Cache ----------
const tmdbCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

function fetchUrl(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5) return reject(new Error('Muitos redirecionamentos'));
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(
      url,
      {
        headers: {
          'User-Agent': 'Plasma/2.0 (Electron Desktop)',
          Accept: 'application/json',
        },
        timeout: 15000,
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const nextUrl = new URL(res.headers.location, url).href;
          res.resume();
          return resolve(fetchUrl(nextUrl, redirectCount + 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Tempo esgotado')));
  });
}

async function fetchTmdbJson(endpointPath, lang = 'pt-BR') {
  const key = getTmdbKey();
  if (!key) throw new Error('NO_TMDB_KEY');

  const cacheKey = `${endpointPath}::${lang}::${key.slice(0, 6)}`;
  const cached = tmdbCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const sep = endpointPath.includes('?') ? '&' : '?';
  const url = `https://api.themoviedb.org/3/${endpointPath}${sep}api_key=${encodeURIComponent(key)}&language=${encodeURIComponent(lang)}`;
  const buf = await fetchUrl(url);
  const data = JSON.parse(buf.toString('utf8'));
  tmdbCache.set(cacheKey, { ts: Date.now(), data });
  if (tmdbCache.size > 120) {
    const firstKey = tmdbCache.keys().next().value;
    tmdbCache.delete(firstKey);
  }
  return data;
}

// ---------- Normalização & Fallback Rápido de Busca (Zero Dependências) ----------
const SEARCH_STOPWORDS = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'e', 'em', 'no', 'na', 'the', 'an', 'of', 'in', 'to', 'and']);

function normalizeSearchText(str = '') {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function damerauDistance(a, b) {
  const la = a.length;
  const lb = b.length;
  if (!la) return lb;
  if (!lb) return la;
  const dp = Array.from({ length: la + 1 }, () => new Uint16Array(lb + 1));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[la][lb];
}

function tokenPairSimilarity(qTok, tTok) {
  if (!qTok || !tTok) return 0;
  if (qTok === tTok) return 1;
  if (tTok.startsWith(qTok) && qTok.length >= 3) return 0.92;
  const maxLen = Math.max(qTok.length, tTok.length);
  if (maxLen > 24 || Math.abs(qTok.length - tTok.length) > Math.ceil(maxLen * 0.5)) return 0;
  return 1 - damerauDistance(qTok, tTok) / maxLen;
}

function fuzzySimilarity(queryNorm, targetNorm) {
  if (!queryNorm || !targetNorm) return 0;
  if (queryNorm === targetNorm) return 1;

  const qCompact = queryNorm.replace(/\s+/g, '');
  const tCompact = targetNorm.replace(/\s+/g, '');
  if (qCompact === tCompact) return 0.99;

  let best = 0;
  if (targetNorm.includes(queryNorm)) {
    best = 0.88 + 0.1 * (queryNorm.length / Math.max(queryNorm.length, targetNorm.length));
  } else if (qCompact.length >= 4 && tCompact.includes(qCompact)) {
    best = 0.84 + 0.1 * (qCompact.length / Math.max(qCompact.length, tCompact.length));
  }

  const maxLen = Math.max(queryNorm.length, targetNorm.length);
  if (maxLen <= 48) {
    best = Math.max(best, 1 - damerauDistance(queryNorm, targetNorm) / maxLen);
  }
  const maxCLen = Math.max(qCompact.length, tCompact.length);
  if (maxCLen <= 48 && Math.abs(qCompact.length - tCompact.length) <= 4) {
    best = Math.max(best, 1 - damerauDistance(qCompact, tCompact) / maxCLen);
  }

  const qTokens = queryNorm.split(' ').filter((w) => w.length >= 2 && !SEARCH_STOPWORDS.has(w));
  const tTokens = targetNorm.split(' ').filter((w) => w.length >= 2 && !SEARCH_STOPWORDS.has(w));
  if (qTokens.length && tTokens.length) {
    let sum = 0;
    for (const qt of qTokens) {
      let tokBest = 0;
      for (const tt of tTokens) {
        const s = tokenPairSimilarity(qt, tt);
        if (s > tokBest) tokBest = s;
      }
      sum += tokBest;
    }
    const tokenScore = sum / qTokens.length;
    const lenPenalty = qTokens.length === 1 && tTokens.length > 4 ? 0.94 : 1;
    best = Math.max(best, tokenScore * lenPenalty);
  }
  return best;
}

function scoreTmdbCandidate(queryNorm, item) {
  const s1 = fuzzySimilarity(queryNorm, normalizeSearchText(item.title || ''));
  const s2 = fuzzySimilarity(queryNorm, normalizeSearchText(item.originalTitle || ''));
  return Math.max(s1, s2);
}

function buildFallbackSearchAttempts(cleanQ) {
  const norm = normalizeSearchText(cleanQ);
  const attempts = [];
  const seen = new Set();
  const add = (q, lang = 'pt-BR') => {
    const trimmed = String(q || '').trim();
    if (!trimmed || trimmed.length < 3) return;
    const key = `${lang}::${trimmed.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    attempts.push({ q: trimmed, lang });
  };

  if (norm && norm !== cleanQ.toLowerCase()) add(norm, 'pt-BR');
  add(cleanQ, 'en-US');
  if (norm && norm !== cleanQ.toLowerCase()) add(norm, 'en-US');

  const words = norm.split(' ').filter(Boolean);
  const meaningful = words.filter((w) => w.length >= 3 && !SEARCH_STOPWORDS.has(w));
  const noLeading = words.length > 1 && SEARCH_STOPWORDS.has(words[0]) ? words.slice(1).join(' ') : '';
  if (noLeading && noLeading !== norm) {
    add(noLeading, 'pt-BR');
  }

  if (meaningful.length >= 2) {
    const longest = [...meaningful].sort((a, b) => b.length - a.length);
    add(longest[0], 'pt-BR');
    if (longest[1]) add(longest[1], 'pt-BR');
    if (meaningful.length >= 3) {
      add(longest.slice(0, 2).join(' '), 'pt-BR');
    }
    const w0 = longest[0];
    if (w0.length >= 5) {
      add(w0.slice(0, Math.max(4, Math.min(5, Math.floor(w0.length * 0.55)))), 'pt-BR');
    }
  } else if (meaningful.length === 1) {
    const w = meaningful[0];
    if (w.length >= 5) {
      add(w.slice(0, Math.max(4, w.length - 2)), 'pt-BR');
      const mid = Math.max(4, Math.min(5, Math.floor(w.length * 0.55)));
      add(w.slice(0, mid), 'pt-BR');
      add(w.slice(0, mid), 'en-US');
    }
    if (w.length >= 6) {
      add(w.slice(Math.floor(w.length * 0.35)), 'pt-BR');
    }
  }

  return attempts.slice(0, 8);
}

function minFallbackScore(queryNorm) {
  const len = queryNorm.replace(/\s+/g, '').length;
  if (len <= 4) return 0.68;
  if (len <= 6) return 0.60;
  return 0.55;
}

const ADULT_CONTENT_RE = /\b(porn|porno|pornografia|xxx|hentai|xvideos|xnxx|pornhub|xhamster|redtube|youporn|brazzers|bangbros|onlyfans|chaturbate|stripchat|bongacams|livejasmin|camsoda|rule34|nhentai|hanime|erotica|nsfw|milf|bukkake|gangbang|bdsm|camgirl|escort|sex\s*tape|hardcore\s*sex|jav\s*uncensored)\b/i;

function isAdultText(text = '') {
  return ADULT_CONTENT_RE.test(String(text || ''));
}

function mapTmdbItem(r, fallbackType = 'movie') {
  const type = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : r.title ? 'movie' : fallbackType;
  const genreIds = Array.isArray(r.genre_ids) ? r.genre_ids.map(Number) : [];
  const origLang = String(r.original_language || '').toLowerCase();
  const isAnime = genreIds.includes(16) && ['ja', 'zh', 'ko'].includes(origLang);
  return {
    tmdbId: Number(r.id),
    type,
    title: r.title || r.name || '',
    originalTitle: r.original_title || r.original_name || '',
    year: r.release_date || r.first_air_date || '',
    poster: r.poster_path ? `https://image.tmdb.org/t/p/w500${r.poster_path}` : '',
    backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w1280${r.backdrop_path}` : '',
    overview: r.overview || '',
    rating: Number(r.vote_average || 0),
    originalLanguage: origLang,
    genreIds,
    isAnime,
  };
}

// ---------- API Router ----------
// --- Legenda ASS/SRT -> WebVTT (para o player nativo do Plasma) ---
function subtitleToVtt(raw) {
  const text = String(raw || '').replace(/^\uFEFF/, '');
  if (/^WEBVTT/.test(text.trim())) return text;
  if (text.includes('-->')) {
    const body = text.replace(/\r/g, '')
      .replace(/^\d+\s*$/gm, '')
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{1,3})/g, '$1.$2');
    return 'WEBVTT\n\n' + body.replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
  const lines = text.replace(/\r/g, '').split('\n');
  let inEvents = false;
  let fmt = null;
  const cues = [];
  const assTime = (t) => {
    const m = String(t || '').trim().match(/^(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/);
    if (!m) return '';
    return `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}:${m[3].padStart(2, '0')}.${m[4].padEnd(3, '0').slice(0, 3)}`;
  };
  for (const line of lines) {
    if (/^\[Events\]/i.test(line)) { inEvents = true; continue; }
    if (/^\[/.test(line)) { inEvents = false; continue; }
    if (!inEvents) continue;
    if (/^Format:/i.test(line)) fmt = line.slice(7).split(',').map((x) => x.trim().toLowerCase());
    else if (/^Dialogue:/i.test(line) && fmt) {
      const parts = line.slice(9).split(',');
      const ti = fmt.indexOf('text');
      if (ti < 0 || parts.length <= ti) continue;
      const start = assTime(parts[fmt.indexOf('start')]);
      const end = assTime(parts[fmt.indexOf('end')]);
      if (!start || !end || start >= end) continue;
      const clean = parts.slice(ti).join(',')
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\N/gi, '\n')
        .replace(/\\h/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (clean) cues.push(`${start} --> ${end}\n${clean}`);
    }
  }
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n';
}

// --- ZIP mínimo (stdlib) para legendas .zip (SubDL) ---
function zipExtractSrt(buf) {
  const findLE = (sig, from, to) => { for (let i = to; i >= from; i--) { if (buf.readUInt32LE(i) === sig) return i; } return -1; };
  const eocd = findLE(0x06054b50, Math.max(0, buf.length - 66000), buf.length - 22);
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < count && off + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const cmtLen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    if (/\.srt$/i.test(name) && csize > 0) {
      const lnLen = buf.readUInt16LE(lho + 26);
      const leLen = buf.readUInt16LE(lho + 28);
      const dataStart = lho + 30 + lnLen + leLen;
      const comp = buf.slice(dataStart, dataStart + csize);
      try {
        const raw = method === 0 ? comp : zlib.inflateRawSync(comp);
        out.push({ name, data: raw });
      } catch {}
    }
    off += 46 + nameLen + extraLen + cmtLen;
  }
  return out.length ? out : null;
}

// Cache de extrações do Kuhi (provider-race frio custa 15-40s)
const kuhiExtractCache = new Map(); // ckey -> { t, body }
const kuhiExtractInflight = new Map(); // ckey -> Promise<body>

async function handleApi(req, res, urlObj) {
  const { pathname } = urlObj;
  const method = req.method;

  // CORS para GitHub Pages / PWA / App Android & iOS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-auth-token, x-profile-id, x-master-pin');
  if (method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  // ===== ReAnime: embed oficial (flixcloud.cc/e/...) para animes cujo HLS direto é encriptado =====
  if (pathname === '/api/reanime/embed' && method === 'GET') {
    const anilistId = String(urlObj.searchParams.get('anilistId') || '').trim();
    const ep = Math.max(1, Number(urlObj.searchParams.get('ep') || 1));
    const type = String(urlObj.searchParams.get('type') || 'sub').toLowerCase() === 'dub' ? 'dub' : 'sub';
    if (!/^\d+$/.test(anilistId)) return sendError(res, 400, 'anilistId inválido.');
    try {
      const up = await fetch(`https://reanime.cz/api/flix/${encodeURIComponent(anilistId)}/${ep}`, {
        headers: { Accept: 'application/json', Referer: 'https://reanime.cz/' },
        signal: AbortSignal.timeout(12000),
      });
      if (!up.ok) return sendError(res, 502, `reanime HTTP ${up.status}`);
      const data = await up.json();
      const all = Array.isArray(data?.servers) ? data.servers : [];
      const matching = all.filter((s) => String(s?.dataType || '').toLowerCase() === type && /^https:\/\//i.test(String(s?.dataLink || '')));
      if (!matching.length) return sendError(res, 404, `ReAnime sem servidor ${type.toUpperCase()} para este episódio.`);
      const chosen =
        matching.find((s) => !s.hardsub && /^HD-1$/i.test(String(s.serverName || ''))) ||
        matching.find((s) => !s.hardsub && /^HD-2$/i.test(String(s.serverName || ''))) ||
        matching.find((s) => !s.hardsub) ||
        matching[0];
      return sendJson(res, 200, {
        anilistId: Number(anilistId),
        ep,
        type,
        url: chosen.dataLink,
        server: chosen.serverName || '',
        hardsub: Boolean(chosen.hardsub),
        servers: matching.map((s) => ({ serverName: s.serverName, dataLink: s.dataLink, hardsub: Boolean(s.hardsub) })),
      });
    } catch (e) {
      return sendError(res, 502, `reanime: ${e.message || e}`);
    }
  }

  // ===== Kuhi: fontes diretas de anime (m3u8 sem iframe, sub/dub) =====
  if (pathname.startsWith('/api/kuhi/')) {
    if (pathname === '/api/kuhi/vtt') {
      const subUrl = urlObj.searchParams.get('url') || '';
      if (!/^https?:\/\//.test(subUrl)) return sendError(res, 400, 'url de legenda inválida.');
      try {
        const up = await fetch(subUrl, { signal: AbortSignal.timeout(30000) });
        if (!up.ok) return sendError(res, 502, `legenda upstream HTTP ${up.status}`);
        const vtt = subtitleToVtt(await up.text());
        res.writeHead(200, { 'Content-Type': 'text/vtt; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
        return res.end(vtt);
      } catch (e) {
        return sendError(res, 502, `legenda: ${e.message || e}`);
      }
    }
    const kuhiPath = pathname.slice('/api/kuhi'.length) + urlObj.search;
    // Cache-hit: resposta em <10ms em vez de 15-40s de provider-race
    if (pathname.startsWith('/api/kuhi/anime/extract/')) {
      const ckey = kuhiPath;
      const hit = kuhiExtractCache.get(ckey);
      if (hit && Date.now() - hit.t < 20 * 60 * 1000) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'X-Kuhi-Cache': 'hit' });
        return res.end(hit.body);
      }
      const inflight = kuhiExtractInflight.get(ckey);
      if (inflight) {
        try {
          const { buf, ct } = await inflight;
          res.writeHead(200, { 'Content-Type': ct, 'Access-Control-Allow-Origin': '*', 'X-Kuhi-Cache': 'shared' });
          return res.end(buf);
        } catch (e) {
          return sendError(res, 502, `kuhi: ${e.message || e}`);
        }
      }
    }
    try {
      const isExtract = pathname.startsWith('/api/kuhi/anime/extract/');
      const doFetch = async () => {
        const upstream = await fetch(`http://127.0.0.1:8000${kuhiPath}`, { signal: AbortSignal.timeout(120000) });
        if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
        return { buf: Buffer.from(await upstream.arrayBuffer()), ct: upstream.headers.get('content-type') || 'application/json' };
      };
      let buf, ct;
      if (isExtract) {
        const ckey = kuhiPath;
        const p = doFetch().then((r) => {
          // Só cacheia por 20min quando houver pelo menos 1 stream válido (evita congelar resposta vazia)
          let hasStreams = false;
          try {
            const parsed = JSON.parse(r.buf.toString('utf8'));
            hasStreams = Array.isArray(parsed?.streams) && parsed.streams.some((x) => x && x.url);
          } catch {}
          if (hasStreams) {
            kuhiExtractCache.set(ckey, { t: Date.now(), body: r.buf });
            if (kuhiExtractCache.size > 400) {
              const oldest = [...kuhiExtractCache.entries()].sort((a, b) => a[1].t - b[1].t).slice(0, 80);
              oldest.forEach(([k2]) => kuhiExtractCache.delete(k2));
            }
          }
          kuhiExtractInflight.delete(ckey);
          return r;
        }).catch((e) => { kuhiExtractInflight.delete(ckey); throw e; });
        kuhiExtractInflight.set(ckey, p);
        ({ buf, ct } = await p);
      } else {
        ({ buf, ct } = await doFetch());
      }
      res.writeHead(200, { 'Content-Type': ct, 'Access-Control-Allow-Origin': '*' });
      return res.end(buf);
    } catch (e) {
      return sendError(res, 502, `Kuhi offline: ${e.message || e}`);
    }
  }

  // ===== SubDL (legendas por nome para títulos raros; chave gratuita em subdl.com) =====
  if (pathname === '/api/online/subdl-file' && method === 'GET') {
    const u = String(urlObj.searchParams.get('u') || '');
    if (!/^https:\/\/dl\.subdl\.com\//.test(u)) return sendError(res, 400, 'URL de download inválida.');
    try {
      const up = await fetchUrl(u);
      const entries = zipExtractSrt(up) || [];
      if (!entries.length) return sendError(res, 404, 'ZIP sem .srt.');
      entries.sort((a, b) => Number(/pt|br|por/i.test(b.name)) - Number(/pt|br|por/i.test(a.name)));
      const vtt = subtitleToVtt(entries[0].data.toString('utf8'));
      res.writeHead(200, { 'Content-Type': 'text/vtt; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      return res.end(vtt);
    } catch (e) {
      return sendError(res, 502, `SubDL: ${e.message || e}`);
    }
  }

  if (pathname === '/api/settings/subdl' && method === 'POST') {
    const body = await readBody(req);
    const apiKey = String(body.apiKey || '').trim();
    if (!apiKey) return sendError(res, 400, 'Informe a chave da SubDL.');
    setSetting('subdl_api_key', apiKey);
    return sendJson(res, 200, { ok: true });
  }

  // ===== Motor de torrent local (streaming progressivo; arquivos grandes vão direto em /file/:idx) =====
  if (pathname.startsWith('/api/torrent/')) {
    if (isKidsProfile(req) && pathname.endsWith('/play')) return sendError(res, 403, 'Torrent indisponível no perfil infantil.');
    const tPath = pathname.slice('/api/torrent'.length) + urlObj.search;
    try {
      const opts = { method, headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(120000) };
      if (method === 'POST') {
        const chunks = [];
        for await (const ch of req) chunks.push(ch);
        const raw = Buffer.concat(chunks).toString('utf8');
        if (raw) opts.body = raw;
      }
      const up = await fetch(`http://127.0.0.1:7017${tPath}`, opts);
      res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json' });
      return res.end(Buffer.from(await up.arrayBuffer()));
    } catch (e) {
      return sendError(res, 502, `motor de torrent offline: ${e.message || e}`);
    }
  }

  // Health check barato de servidores embed (DNS + resposta inicial; cache no client)
  if (pathname === '/api/server-health' && method === 'GET') {
    const host = String(urlObj.searchParams.get('host') || '').trim().toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return sendError(res, 400, 'host inválido.');
    const rootOf = (h) => {
      const p = String(h || '').toLowerCase().replace(/^www\./, '').split('.').filter(Boolean);
      return p.length <= 2 ? p.join('.') : p.slice(-2).join('.');
    };
    try {
      const t0 = Date.now();
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 5000);
      const r = await fetch(`https://${host}/`, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0' } });
      clearTimeout(timer);
      const finalHost = (() => { try { return new URL(r.url).hostname.toLowerCase(); } catch { return host; } })();
      try { r.body?.cancel?.(); } catch {}
      const redirectedAway = Boolean(finalHost && rootOf(finalHost) !== rootOf(host));
      return sendJson(res, 200, {
        ok: r.status < 500 && !redirectedAway,
        status: r.status,
        redirectedAway,
        finalHost,
        ms: Date.now() - t0,
      });
    } catch (e) {
      const msg = String(e?.cause?.code || e?.message || '');
      const dnsFail = /ENOTFOUND|EAI_AGAIN/i.test(msg);
      const timedOut = /abort|timeout|terminate/i.test(msg);
      // Node pode não ter raízes CA recentes (ex.: Let's Encrypt YE2) que o Chromium aceita normalmente
      const tlsWarn = /UNABLE_TO_GET_ISSUER_CERT|SELF_SIGNED|CERT_/i.test(msg);
      return sendJson(res, 200, { ok: tlsWarn, tlsWarn, dnsFail, timedOut, error: msg.slice(0, 80) });
    }
  }

  // Versão publicada no Pages (p/ aviso de atualização dentro do app)
  if (pathname === '/api/app-version' && method === 'GET') {
    try {
      const r = await fetch('https://angelogcc.github.io/Plasma/app-version.json', {
        headers: { 'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return sendJson(res, 200, await r.json());
    } catch (e) {
      return sendJson(res, 200, { version: 0, offline: true, error: String(e.message || e).slice(0, 60) });
    }
  }

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, name: 'Plasma', version: '2.5.0' });
  }

  // ---------- Relay HLS/Mídia para o "Modo Colheita" (CORS opção b) ----------
  // Optamos pela via (b) GET /api/relay em vez de webSecurity: false na BrowserWindow:
  // mantém a segurança da UI Electron intacta, encaminha Referer/Origin/User-Agent exigidos
  // por CDNs de vídeo, segue redirecionamentos 3xx e reescreve URIs internas do .m3u8.
  if (pathname === '/api/relay' && (method === 'GET' || method === 'HEAD')) {
    const rawTarget = String(urlObj.searchParams.get('u') || '').trim();
    const rawRef = String(urlObj.searchParams.get('r') || '').trim();
    if (!rawTarget || !/^https?:\/\//i.test(rawTarget)) {
      return sendError(res, 400, 'URL inválida para relay.');
    }
    const isBlockedHost = (h) => {
      const host = String(h || '').toLowerCase();
      return !host || host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host.startsWith('169.254.');
    };
    let parsedTarget;
    try {
      parsedTarget = new URL(rawTarget);
    } catch {
      return sendError(res, 400, 'URL malformada para relay.');
    }
    if (isBlockedHost(parsedTarget.hostname)) {
      return sendError(res, 403, 'Destino local não permitido.');
    }

    let refHeader = '';
    let originHeader = '';
    if (rawRef && /^https?:\/\//i.test(rawRef)) {
      try {
        const refUrl = new URL(rawRef);
        refHeader = refUrl.href;
        originHeader = refUrl.origin;
      } catch {}
    }

    const doRelay = (targetStr, redirectsLeft = 5) => {
      let cur;
      try {
        cur = new URL(targetStr);
      } catch {
        return sendError(res, 400, 'Redirect inválido.');
      }
      if (!/^https?:$/i.test(cur.protocol) || isBlockedHost(cur.hostname)) {
        return sendError(res, 403, 'Redirect bloqueado.');
      }
      const client = cur.protocol === 'https:' ? https : http;
      const upstreamHeaders = {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
        Accept: '*/*',
        'Accept-Encoding': 'identity',
      };
      if (refHeader) upstreamHeaders.Referer = refHeader;
      if (originHeader) upstreamHeaders.Origin = originHeader;
      if (req.headers.range) upstreamHeaders.Range = req.headers.range;

      const upReq = client.request(cur, { method, headers: upstreamHeaders, timeout: 15000, agent: relayAgents[cur.protocol] }, (upRes) => {
        const status = Number(upRes.statusCode || 502);
        if ([301, 302, 303, 307, 308].includes(status) && upRes.headers.location && redirectsLeft > 0) {
          upRes.resume();
          try {
            const nextUrl = new URL(upRes.headers.location, cur).href;
            return doRelay(nextUrl, redirectsLeft - 1);
          } catch {
            return sendError(res, 502, 'Location inválido no redirect.');
          }
        }

        const cType = String(upRes.headers['content-type'] || '');
        const looksLikeM3u8 =
          /mpegurl|m3u8/i.test(cType) ||
          /\.m3u8(\?|$)/i.test(cur.pathname + cur.search);

        if (looksLikeM3u8 && status >= 200 && status < 300 && method === 'GET') {
          const chunks = [];
          let total = 0;
          upRes.on('data', (chunk) => {
            total += chunk.length;
            if (total <= 8 * 1024 * 1024) chunks.push(chunk);
          });
          upRes.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            // Protege contra playlists criptografadas/ofuscadas (ex.: reanime/flixcloud devolvendo base64 em vez de #EXTM3U)
            if (!text.trimStart().startsWith('#EXTM3U')) {
              return sendError(res, 502, 'Manifesto HLS inválido ou criptografado.');
            }
            const toRelay = (u) => {
              const trimmed = String(u || '').trim();
              if (!trimmed || trimmed.startsWith('data:')) return trimmed;
              try {
                const abs = new URL(trimmed, cur).href;
                const p = new URLSearchParams({ u: abs });
                if (refHeader) p.set('r', refHeader);
                return `/api/relay?${p.toString()}`;
              } catch {
                return trimmed;
              }
            };
            const rewritten = text
              .split(/\r?\n/)
              .map((line) => {
                const t = line.trim();
                if (!t) return line;
                if (t.startsWith('#')) {
                  return line.replace(/URI="([^"]+)"/g, (_m, uri) => `URI="${toRelay(uri)}"`);
                }
                return toRelay(t);
              })
              .join('\n');

            if (!res.headersSent) {
              res.writeHead(status, {
                'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
                'Cache-Control': 'no-store',
                'Access-Control-Allow-Origin': '*',
              });
            }
            res.end(rewritten);
          });
          upRes.on('error', (err) => {
            if (!res.headersSent) sendError(res, 502, `Erro lendo playlist: ${err.message}`);
            else res.end();
          });
          return;
        }

        const respHeaders = {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        };
        const rawCt = String(upRes.headers['content-type'] || '');
        const isDisguisedSegment =
          /\/(?:seg|segment|chunk|frag)[-_][^/?#]+/i.test(cur.pathname) &&
          /\.(ico|jpg|jpeg|png|gif|webp|bmp|html|htm|js|mjs|css|txt|woff2?)(\?|$)/i.test(cur.pathname + cur.search);
        const isMisleadingCt = /^(text\/|image\/|application\/(javascript|x-javascript))/i.test(rawCt);
        if (isDisguisedSegment && isMisleadingCt) {
          respHeaders['Content-Type'] = 'video/mp2t';
        } else if (rawCt) {
          respHeaders['Content-Type'] = rawCt;
        }
        if (upRes.headers['content-length']) respHeaders['Content-Length'] = upRes.headers['content-length'];
        if (upRes.headers['content-range']) respHeaders['Content-Range'] = upRes.headers['content-range'];
        if (upRes.headers['accept-ranges']) respHeaders['Accept-Ranges'] = upRes.headers['accept-ranges'];

        if (!res.headersSent) res.writeHead(status, respHeaders);
        upRes.pipe(res);
      });

      upReq.on('timeout', () => {
        upReq.destroy(new Error('Tempo esgotado ao buscar stream.'));
      });
      upReq.on('error', (err) => {
        if (!res.headersSent) sendError(res, 502, `Falha no relay: ${err.message}`);
        else res.end();
      });
      req.on('close', () => {
        try { upReq.destroy(); } catch {}
      });
      upReq.end();
    };

    return doRelay(rawTarget);
  }

  // ---------- Stremio addons: streams de filmes/séries/desenhos (torrents + diretos) ----------
  function stremioDetectLangs(title) {
    const t = String(title || '');
    const langs = new Set();
    const add = (re, code) => { if (re.test(t)) langs.add(code); };
    add(/\b(eng|english)\b|\bEN\b(?=[\/\s.]|$)/i, 'en');
    add(/\b(ita|italian|italiano)\b/i, 'it');
    add(/\b(fre|french|franc[eê]s)\b|\bFRA\b/i, 'fr');
    add(/\b(ger|german|deutsch|alem[aã]o)\b|\bDEU\b/i, 'de');
    add(/\b(spa|spanish|espanhol|castellano)\b|\bESP\b|\bes-419\b/i, 'es');
    add(/\b(jpn|japanese|japon[eê]s)\b|\bJPN\b/i, 'ja');
    add(/\b(rus[sse]?)\b/i, 'ru');
    add(/\b(kor(ean)?)\b/i, 'ko');
    add(/\b(chi|chinese|mandarim|zho)\b/i, 'zh');
    add(/\bhin(d[ií])?\b/i, 'hi');
    add(/\bpol(ish)?\b/i, 'pl');
    add(/\bukr\b/i, 'uk');
    add(/\btelugu\b|\bTEL\b/i, 'te');
    add(/\btamil\b|\bTAM\b/i, 'ta');
    const isPt = /\b(pob|pt[-. ]?br|portugu[eê]s|portuguese|nacional|naciona)\b/i.test(t) || /\bPT\b(?![-\s.]?PT)/i.test(t);
    if (isPt) langs.add('pt-BR');
    const dubbed = /dublado|dubl\b/i.test(t) || (isPt && /dub/i.test(t) && !/legendado/i.test(t));
    const legendado = /legendado/i.test(t);
    const multi = /\bmulti\b/i.test(t);
    return { langs: [...langs], dubbed, legendado, multi };
  }

  function stremioBuildMagnet(st) {
    if (st.url && /^https?:/i.test(st.url)) return null;
    if (!st.infoHash) return null;
    const trk = (st.sources || [])
      .map((x) => String(x).replace(/^tracker:/, ''))
      .filter((x) => /^(udp|https?):/i.test(x))
      .map((x) => `&tr=${encodeURIComponent(x)}`)
      .join('');
    return `magnet:?xt=urn:btih:${st.infoHash}&dn=${encodeURIComponent(String(st.title || '').split('\n')[0] || 'video')}${trk}`;
  }

  if (pathname === '/api/stremio/streams' && method === 'GET') {
    if (isKidsProfile(req)) return sendError(res, 403, 'Torrent indisponível no perfil infantil.');
    const type = urlObj.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
    const tmdbId = String(urlObj.searchParams.get('tmdbId') || '').trim();
    const season = Math.max(1, Number(urlObj.searchParams.get('season') || 1));
    const episode = Math.max(1, Number(urlObj.searchParams.get('episode') || 1));
    const lang = String(urlObj.searchParams.get('lang') || 'all').toLowerCase();
    if (!/^\d+$/.test(tmdbId)) return sendError(res, 400, 'tmdbId inválido');
    try {
      const ext = await fetchTmdbJson(`${type}/${tmdbId}/external_ids`);
      const imdbId = String(ext?.imdb_id || '').trim();
      if (!imdbId) return sendJson(res, 200, { imdbId: '', streams: [] });
      const addonList = String(getSetting('stremio_addons', 'https://torrentio.strem.fun') || '')
        .split(',').map((x) => x.trim().replace(/\/$/, '')).filter(Boolean).slice(0, 6);
      const path = type === 'tv' ? `series/${imdbId}:${season}:${episode}` : `movie/${imdbId}`;
      const all = [];
      await Promise.all(addonList.map(async (base) => {
        const name = base.replace(/^https?:\/\//, '').split('.')[0];
        try {
          const r = await fetch(`${base}/stream/${path}.json`, { headers: { Accept: 'application/json' } });
          if (!r.ok) return;
          const j = await r.json();
          for (const st of (j.streams || [])) {
            const rawTitle = String(st.title || '');
            const rawName = String(st.name || '');
            const { langs, dubbed, legendado, multi } = stremioDetectLangs(rawTitle);
            const direct = st.url && /^https?:/i.test(st.url) ? String(st.url) : null;
            const magnet = stremioBuildMagnet(st);
            if (!direct && !magnet) continue;
            const seedMatch = rawTitle.match(/👤\s*(\d+)/);
            const seeders = seedMatch ? Number(seedMatch[1]) : (direct ? 999 : 0);
            const qualMatch = `${rawName} ${rawTitle}`.match(/\b(2160p|4k|1080p|720p|480p|bluray|webrip|web-dl|dvdrip|tvrip)\b/i);
            const quality = qualMatch ? qualMatch[1].toUpperCase() : '';
            all.push({
              addon: name,
              title: rawTitle.split('\n')[0].slice(0, 140),
              langs, dubbed, legendado, multi,
              direct, magnet,
              seeders,
              quality,
              size: String(rawTitle.match(/([\d.]+\s*[GM]B)/i)?.[1] || ''),
            });
          }
        } catch {}
      }));
      let streams = all;
      if (lang && lang !== 'all') {
        const base = lang.split('-')[0];
        const scored = all.map((it) => {
          let score = 2;
          if (it.langs.includes(lang)) score = 0;
          else if (it.langs.some((l) => l.split('-')[0] === base)) score = 1;
          else if (it.multi) score = 1.5;
          return { it, score };
        });
        streams = scored
          .sort((a, b) => {
            // Prioriza fontes com seeders > 0 ou diretas, respeitando idioma quando ambos têm seeders
            const aAlive = a.it.direct || (a.it.seeders || 0) > 0 ? 0 : 1;
            const bAlive = b.it.direct || (b.it.seeders || 0) > 0 ? 0 : 1;
            if (aAlive !== bAlive) return aAlive - bAlive;
            if (a.score !== b.score) return a.score - b.score;
            return (b.it.seeders || 0) - (a.it.seeders || 0);
          })
          .map((x) => x.it);
      } else {
        streams = all.slice().sort((a, b) => (b.seeders || 0) - (a.seeders || 0));
      }
      return sendJson(res, 200, { imdbId, lang, addons: addonList, total: streams.length, streams: streams.slice(0, 60) });
    } catch (err) {
      return sendError(res, 502, `Stremio: ${err.message}`);
    }
  }

  // ---------- Login Obrigatório (Apenas Username 10 dígitos + Senha 6 dígitos) ----------
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readBody(req);
    const username = String(body.username || '').trim();
    const password = String(body.password || '').trim();
    if (!username || !password) return sendError(res, 400, 'Informe usuário e senha.');
    const acc = db.prepare('SELECT * FROM accounts WHERE username = ? AND active = 1').get(username);
    if (!acc || acc.password_hash !== hashPassword(password)) {
      return sendError(res, 401, 'Usuário ou senha inválidos.');
    }
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO auth_sessions (token, account_id) VALUES (?, ?)').run(token, acc.id);
    checkWaitlistReleasesForAccount(acc.id);
    return sendJson(res, 200, {
      token,
      account: { id: acc.id, username: acc.username, displayName: acc.display_name || acc.username, role: acc.role },
    });
  }

  // Todas as rotas abaixo exigem sessão autenticada!
  const authAccount = getAuthAccount(req);
  if (!authAccount) {
    return sendJson(res, 401, { error: 'Faça login para continuar.', requireAuth: true });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    checkWaitlistReleasesForAccount(authAccount.id);
    const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE account_id = ? AND is_read = 0').get(authAccount.id).c;
    return sendJson(res, 200, {
      account: {
        id: authAccount.id,
        username: authAccount.username,
        displayName: authAccount.display_name || authAccount.username,
        role: authAccount.role,
      },
      unreadNotifications: unread,
    });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : String(req.headers['x-auth-token'] || '').trim();
    if (token) db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
    return sendJson(res, 200, { ok: true });
  }

  // ---------- Painel Administrador (Apenas role = 'admin') ----------
  if (pathname.startsWith('/api/admin/')) {
    if (authAccount.role !== 'admin') return sendError(res, 403, 'Acesso restrito ao administrador.');

    if (pathname === '/api/admin/accounts/generate' && method === 'GET') {
      return sendJson(res, 200, { username: randomDigits(10), password: randomDigits(6) });
    }

    if (pathname === '/api/admin/accounts' && method === 'GET') {
      const rows = db
        .prepare('SELECT id, username, password_plain_hint AS password, display_name AS displayName, role, active, created_at AS createdAt FROM accounts ORDER BY id ASC')
        .all();
      return sendJson(res, 200, rows);
    }

    if (pathname === '/api/admin/accounts' && method === 'POST') {
      const b = await readBody(req);
      const username = String(b.username || randomDigits(10)).trim();
      const password = String(b.password || randomDigits(6)).trim();
      const displayName = String(b.displayName || '').trim().slice(0, 40);
      const role = b.role === 'admin' ? 'admin' : 'user';
      if (!/^\d{10}$/.test(username)) return sendError(res, 400, 'O username deve ter exatamente 10 dígitos numéricos.');
      if (!/^\d{6}$/.test(password)) return sendError(res, 400, 'A senha deve ter exatamente 6 dígitos numéricos.');
      try {
        const info = db
          .prepare('INSERT INTO accounts (username, password_hash, password_plain_hint, display_name, role, active) VALUES (?, ?, ?, ?, ?, 1)')
          .run(username, hashPassword(password), password, displayName || username, role);
        // Cria um perfil inicial Master para essa nova conta
        db.prepare('INSERT INTO profiles (account_id, name, color, avatar, is_master) VALUES (?, ?, ?, ?, 1)').run(
          info.lastInsertRowid,
          displayName || 'Principal',
          '#8b5cf6',
          '🎬'
        );
        return sendJson(res, 201, { ok: true, id: Number(info.lastInsertRowid), username, password });
      } catch {
        return sendError(res, 409, 'Este username já está em uso.');
      }
    }

    const adminAccMatch = pathname.match(/^\/api\/admin\/accounts\/(\d+)$/);
    if (adminAccMatch && method === 'PUT') {
      const id = Number(adminAccMatch[1]);
      const target = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
      if (!target) return sendError(res, 404, 'Conta não encontrada.');
      const b = await readBody(req);
      const displayName = b.displayName !== undefined ? String(b.displayName).trim().slice(0, 40) : target.display_name;
      const active = b.active !== undefined ? (b.active ? 1 : 0) : target.active;
      const role = target.id === authAccount.id ? 'admin' : b.role === 'admin' ? 'admin' : target.role;
      let pwHash = target.password_hash;
      let pwHint = target.password_plain_hint;
      if (b.password && String(b.password).trim()) {
        const pw = String(b.password).trim();
        if (!/^\d{6}$/.test(pw)) return sendError(res, 400, 'A senha deve ter 6 dígitos.');
        pwHash = hashPassword(pw);
        pwHint = pw;
      }
      db.prepare('UPDATE accounts SET display_name = ?, role = ?, active = ?, password_hash = ?, password_plain_hint = ? WHERE id = ?').run(
        displayName,
        role,
        active,
        pwHash,
        pwHint,
        id
      );
      if (!active) db.prepare('DELETE FROM auth_sessions WHERE account_id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }

    if (adminAccMatch && method === 'DELETE') {
      const id = Number(adminAccMatch[1]);
      if (id === authAccount.id) return sendError(res, 400, 'Você não pode excluir sua própria conta Admin.');
      db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/suggestions' && method === 'GET') {
      const rows = db.prepare('SELECT * FROM suggestions ORDER BY id DESC').all();
      return sendJson(res, 200, rows);
    }

    const sugDoneMatch = pathname.match(/^\/api\/admin\/suggestions\/(\d+)\/done$/);
    if (sugDoneMatch && method === 'POST') {
      db.prepare("UPDATE suggestions SET status = 'done' WHERE id = ?").run(Number(sugDoneMatch[1]));
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/submissions' && method === 'GET') {
      const repos = db.prepare("SELECT * FROM custom_repos WHERE status = 'pending' ORDER BY id DESC").all();
      const items = db.prepare("SELECT * FROM custom_items WHERE status = 'pending' AND repo_id IS NULL ORDER BY id DESC").all();
      return sendJson(res, 200, { repos, items });
    }

    const subActionMatch = pathname.match(/^\/api\/admin\/submissions\/(repo|item)\/(\d+)$/);
    if (subActionMatch && method === 'POST') {
      const [, kind, idStr] = subActionMatch;
      const id = Number(idStr);
      const b = await readBody(req);
      const decision = b.decision === 'reject' ? 'rejected' : 'approved';
      const table = kind === 'repo' ? 'custom_repos' : 'custom_items';
      const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
      if (!row) return sendError(res, 404, 'Envio não encontrado.');
      db.prepare(`UPDATE ${table} SET status = ? WHERE id = ?`).run(decision, id);
      if (kind === 'repo') {
        db.prepare('UPDATE custom_items SET status = ? WHERE repo_id = ?').run(decision, id);
      }
      if (row.owner_account_id) {
        pushNotification(
          row.owner_account_id,
          'approval',
          decision === 'approved' ? `Aprovado: ${row.name || row.title}` : `Recusado: ${row.name || row.title}`,
          decision === 'approved'
            ? 'Seu repositório/link agora está publicado para todas as contas.'
            : 'O administrador manteve este item apenas na sua conta.'
        );
      }
      return sendJson(res, 200, { ok: true, status: decision });
    }
  }

  // ---------- Sugestões & Notificações ----------
  if (pathname === '/api/suggestions' && method === 'POST') {
    const b = await readBody(req);
    const message = String(b.message || '').trim().slice(0, 1000);
    if (!message) return sendError(res, 400, 'Escreva sua sugestão.');
    db.prepare('INSERT INTO suggestions (account_id, username, message) VALUES (?, ?, ?)').run(
      authAccount.id,
      authAccount.username,
      message
    );
    notifyAdmins('suggestion', `Nova sugestão de ${authAccount.display_name || authAccount.username}`, message.slice(0, 140));
    return sendJson(res, 201, { ok: true });
  }

  if (pathname === '/api/notifications' && method === 'GET') {
    checkWaitlistReleasesForAccount(authAccount.id);
    const rows = db
      .prepare('SELECT id, type, title, body, is_read AS isRead, created_at AS createdAt FROM notifications WHERE account_id = ? ORDER BY id DESC LIMIT 40')
      .all(authAccount.id);
    return sendJson(res, 200, {
      unread: rows.filter((r) => !r.isRead).length,
      items: rows,
    });
  }

  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE account_id = ?').run(authAccount.id);
    return sendJson(res, 200, { ok: true });
  }

  // ---------- Favoritos, Lista de Espera e Notas Pessoais (0.0 a 5.0) ----------
  if (pathname === '/api/online/favorites' && method === 'GET') {
    const profileId = getProfileId(req);
    const rows = db
      .prepare(
        `SELECT tmdb_id AS tmdbId, media_type AS type, title, year, poster, backdrop, overview, rating
         FROM favorites WHERE profile_id = ? ORDER BY created_at DESC`
      )
      .all(profileId);
    return sendJson(res, 200, rows);
  }

  if (pathname === '/api/online/favorites/toggle' && method === 'POST') {
    const profileId = getProfileId(req);
    const b = await readBody(req);
    const tmdbId = Number(b.tmdbId || 0);
    const type = b.type === 'tv' ? 'tv' : 'movie';
    if (!tmdbId) return sendError(res, 400, 'tmdbId obrigatório.');
    const existing = db.prepare('SELECT 1 FROM favorites WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?').get(profileId, type, tmdbId);
    if (existing) {
      db.prepare('DELETE FROM favorites WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?').run(profileId, type, tmdbId);
      return sendJson(res, 200, { active: false });
    }
    db.prepare(
      'INSERT INTO favorites (profile_id, tmdb_id, media_type, title, year, poster, backdrop, overview, rating) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(profileId, tmdbId, type, String(b.title || ''), String(b.year || ''), String(b.poster || ''), String(b.backdrop || ''), String(b.overview || ''), Number(b.rating || 0));
    return sendJson(res, 200, { active: true });
  }

  if (pathname === '/api/online/waitlist' && method === 'GET') {
    const profileId = getProfileId(req);
    const rows = db
      .prepare(
        `SELECT tmdb_id AS tmdbId, media_type AS type, title, year, release_date AS releaseDate, poster, backdrop, overview, rating, notified
         FROM waitlist WHERE profile_id = ? ORDER BY created_at DESC`
      )
      .all(profileId);
    return sendJson(res, 200, rows);
  }

  if (pathname === '/api/online/waitlist/toggle' && method === 'POST') {
    const profileId = getProfileId(req);
    const b = await readBody(req);
    const tmdbId = Number(b.tmdbId || 0);
    const type = b.type === 'tv' ? 'tv' : 'movie';
    if (!tmdbId) return sendError(res, 400, 'tmdbId obrigatório.');
    const existing = db.prepare('SELECT 1 FROM waitlist WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?').get(profileId, type, tmdbId);
    if (existing) {
      db.prepare('DELETE FROM waitlist WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?').run(profileId, type, tmdbId);
      return sendJson(res, 200, { active: false });
    }
    db.prepare(
      'INSERT INTO waitlist (profile_id, tmdb_id, media_type, title, year, release_date, poster, backdrop, overview, rating) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      profileId,
      tmdbId,
      type,
      String(b.title || ''),
      String(b.year || ''),
      String(b.releaseDate || b.year || ''),
      String(b.poster || ''),
      String(b.backdrop || ''),
      String(b.overview || ''),
      Number(b.rating || 0)
    );
    return sendJson(res, 200, { active: true });
  }

  if (pathname === '/api/online/ratings' && method === 'GET') {
    const profileId = getProfileId(req);
    const rows = db
      .prepare('SELECT tmdb_id AS tmdbId, media_type AS type, score FROM user_ratings WHERE profile_id = ?')
      .all(profileId);
    return sendJson(res, 200, rows);
  }

  if (pathname === '/api/online/ratings' && method === 'POST') {
    const profileId = getProfileId(req);
    const b = await readBody(req);
    const tmdbId = Number(b.tmdbId || 0);
    const type = b.type === 'tv' ? 'tv' : 'movie';
    const score = Math.round(Math.max(0, Math.min(5, Number(b.score || 0))) * 10) / 10;
    if (!tmdbId) return sendError(res, 400, 'tmdbId obrigatório.');
    db.prepare(
      `INSERT INTO user_ratings (profile_id, tmdb_id, media_type, score, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(profile_id, media_type, tmdb_id) DO UPDATE SET score = excluded.score, updated_at = datetime('now')`
    ).run(profileId, tmdbId, type, score);
    return sendJson(res, 200, { ok: true, score });
  }

  // Fontes extras de servidor disponíveis para qualquer título (Repositórios aprovados + do próprio usuário)
  if (pathname === '/api/player/sources' && method === 'GET') {
    const repos = db
      .prepare("SELECT id, name, kind, status, owner_account_id AS ownerAccountId FROM custom_repos WHERE status = 'approved' OR owner_account_id = ? ORDER BY id ASC")
      .all(authAccount.id);
    return sendJson(res, 200, { repos });
  }

  if (pathname === '/api/info' && method === 'GET') {
    const key = getTmdbKey();
    return sendJson(res, 200, {
      name: 'Plasma',
      version: '2.0.0',
      hasTmdbKey: Boolean(key),
      tmdbKeyHint: key ? `${key.slice(0, 4)}...${key.slice(-4)}` : '',
    });
  }

  // Profiles (Master + PIN obrigatório ao criar o 2º perfil + Modo Infantil)
  if (pathname === '/api/profiles' && method === 'GET') {
    const rows = db.prepare('SELECT * FROM profiles ORDER BY is_master DESC, id ASC').all();
    return sendJson(res, 200, rows.map(formatPublicProfile));
  }

  if (pathname === '/api/profiles' && method === 'POST') {
    const body = await readBody(req);
    const name = String(body.name || '').trim().slice(0, 24);
    if (!name) return sendError(res, 400, 'Informe o nome do perfil.');

    const master = getMasterProfileRow();
    const total = db.prepare('SELECT COUNT(*) AS c FROM profiles').get().c;

    // Regra obrigatória: ao criar o 2º perfil, o Master precisa definir um PIN caso ainda não tenha!
    if (total >= 1 && master && !master.pin_hash) {
      const newMasterPin = String(body.newMasterPin || '').trim();
      if (!isValidPin(newMasterPin)) {
        return sendJson(res, 400, {
          error: 'Crie um PIN de 4 a 6 dígitos para o seu perfil Master antes de criar outro perfil.',
          requireMasterPinSetup: true,
        });
      }
      db.prepare('UPDATE profiles SET pin_hash = ? WHERE id = ?').run(hashPin(newMasterPin), master.id);
    } else if (master && master.pin_hash) {
      if (!verifyMasterPinFromReq(req, body)) {
        return sendJson(res, 403, { error: 'PIN do perfil Master inválido.', requireMasterPin: true });
      }
    }

    const color = String(body.color || '#8b5cf6').slice(0, 20);
    const avatar = String(body.avatar || '🎬').slice(0, 8);
    const isKids = body.is_kids ? 1 : 0;
    const maxRating = isKids ? String(body.max_rating || '10') : String(body.max_rating || '');
    const childPin = String(body.pin || '').trim();
    if (childPin && !isValidPin(childPin)) {
      return sendError(res, 400, 'O PIN do perfil deve ter de 4 a 6 dígitos numéricos.');
    }

    const info = db
      .prepare('INSERT INTO profiles (name, color, avatar, is_kids, is_master, pin_hash, max_rating) VALUES (?, ?, ?, ?, 0, ?, ?)')
      .run(name, color, avatar, isKids, childPin ? hashPin(childPin) : '', maxRating);
    const created = db.prepare('SELECT * FROM profiles WHERE id = ?').get(info.lastInsertRowid);
    return sendJson(res, 201, formatPublicProfile(created));
  }

  if (pathname === '/api/profiles/switch-pin' && method === 'GET') {
    return sendJson(res, 200, { required: String(getSetting('profile_switch_pin_required', '0') || '0') === '1' });
  }

  if (pathname === '/api/profiles/switch-pin' && method === 'POST') {
    const body = await readBody(req);
    if (!verifyMasterPinFromReq(req, body)) {
      return sendJson(res, 403, { error: 'PIN do perfil Master inválido.', requireMasterPin: true });
    }
    const required = body.required ? '1' : '0';
    setSetting('profile_switch_pin_required', required);
    return sendJson(res, 200, { ok: true, required: required === '1' });
  }

  const verifyPinMatch = pathname.match(/^\/api\/profiles\/(\d+)\/verify-pin$/);
  if (verifyPinMatch && method === 'POST') {
    const id = Number(verifyPinMatch[1]);
    const body = await readBody(req);
    const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id);
    if (!row) return sendError(res, 404, 'Perfil não encontrado.');
    if (!row.pin_hash) return sendJson(res, 200, { ok: true, profile: formatPublicProfile(row) });
    const pin = String(body.pin || '').trim();
    if (hashPin(pin) !== row.pin_hash) return sendError(res, 403, 'PIN incorreto.');
    return sendJson(res, 200, { ok: true, profile: formatPublicProfile(row) });
  }

  const updateProfileMatch = pathname.match(/^\/api\/profiles\/(\d+)$/);
  if (updateProfileMatch && method === 'PUT') {
    const id = Number(updateProfileMatch[1]);
    const body = await readBody(req);
    const target = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id);
    if (!target) return sendError(res, 404, 'Perfil não encontrado.');

    if (!verifyMasterPinFromReq(req, body)) {
      return sendJson(res, 403, { error: 'PIN do perfil Master inválido.', requireMasterPin: true });
    }

    const name = body.name !== undefined ? String(body.name).trim().slice(0, 24) : target.name;
    if (!name) return sendError(res, 400, 'Informe o nome do perfil.');
    const color = body.color !== undefined ? String(body.color).slice(0, 20) : target.color;
    const avatar = body.avatar !== undefined ? String(body.avatar).slice(0, 8) : target.avatar;
    const isKids = target.is_master ? 0 : body.is_kids !== undefined ? (body.is_kids ? 1 : 0) : target.is_kids;
    const maxRating = isKids ? String(body.max_rating || '10') : target.is_master ? '' : String(body.max_rating ?? target.max_rating ?? '');

    let pinHash = target.pin_hash;
    if (body.clearPin && !target.is_master) {
      pinHash = '';
    } else if (body.clearPin && target.is_master) {
      const total = db.prepare('SELECT COUNT(*) AS c FROM profiles').get().c;
      if (total > 1) return sendError(res, 400, 'O perfil Master precisa manter um PIN enquanto houver outros perfis.');
      pinHash = '';
    } else if (body.pin !== undefined && String(body.pin).trim() !== '') {
      const newPin = String(body.pin).trim();
      if (!isValidPin(newPin)) return sendError(res, 400, 'O PIN deve ter de 4 a 6 dígitos numéricos.');
      pinHash = hashPin(newPin);
    }

    db.prepare('UPDATE profiles SET name = ?, color = ?, avatar = ?, is_kids = ?, max_rating = ?, pin_hash = ? WHERE id = ?').run(
      name,
      color,
      avatar,
      isKids,
      maxRating,
      pinHash,
      id
    );
    const updated = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id);
    return sendJson(res, 200, formatPublicProfile(updated));
  }

  const delProfileMatch = pathname.match(/^\/api\/profiles\/(\d+)$/);
  if (delProfileMatch && method === 'DELETE') {
    const id = Number(delProfileMatch[1]);
    const target = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id);
    if (!target) return sendError(res, 404, 'Perfil não encontrado.');
    if (target.is_master) return sendError(res, 400, 'O perfil Master não pode ser excluído.');
    const body = await readBody(req).catch(() => ({}));
    if (!verifyMasterPinFromReq(req, body)) {
      return sendJson(res, 403, { error: 'PIN do perfil Master inválido.', requireMasterPin: true });
    }
    db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  // Preferências individuais por perfil (personalização de legendas, reprodução contínua, etc.)
  if (pathname === '/api/profile/prefs' && method === 'GET') {
    const row = getProfileRow(req);
    return sendJson(res, 200, formatPublicProfile(row)?.prefs || {});
  }

  if (pathname === '/api/profile/prefs' && method === 'POST') {
    const row = getProfileRow(req);
    const body = await readBody(req);
    let current = {};
    try { current = JSON.parse(row.prefs_json || '{}') || {}; } catch {}
    const merged = { ...current, ...body };
    db.prepare('UPDATE profiles SET prefs_json = ? WHERE id = ?').run(JSON.stringify(merged), row.id);
    return sendJson(res, 200, { ok: true, prefs: merged });
  }

  // Settings (TMDB Key)
  if (pathname === '/api/settings/tmdb' && method === 'POST') {
    const body = await readBody(req);
    const apiKey = String(body.apiKey || '').trim();
    setSetting('tmdb_api_key', apiKey);
    tmdbCache.clear();
    return sendJson(res, 200, { ok: true, hasTmdbKey: Boolean(apiKey) });
  }

  // Online Catalog Rows
  if (pathname === '/api/online/row' && method === 'GET') {
    const kind = String(urlObj.searchParams.get('kind') || 'trending');
    const page = Math.max(1, Math.min(20, Number(urlObj.searchParams.get('page')) || 1));
    if (!getTmdbKey()) return sendJson(res, 200, { results: [], hasKey: false });

    const today = new Date().toISOString().slice(0, 10);
    const endpoints = {
      trending: { ep: `trending/all/week?page=${page}`, fallback: 'movie' },
      movies: { ep: `discover/movie?sort_by=popularity.desc&page=${page}`, fallback: 'movie' },
      series: { ep: `discover/tv?sort_by=popularity.desc&page=${page}`, fallback: 'tv' },
      anime: { ep: `discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc&page=${page}`, fallback: 'tv' },
      airing: { ep: `discover/tv?with_genres=16&with_original_language=ja&air_date.lte=${today}&sort_by=popularity.desc&page=${page}`, fallback: 'tv' },
      toprated: { ep: `movie/top_rated?page=${page}`, fallback: 'movie' },
      topseries: { ep: `tv/top_rated?page=${page}`, fallback: 'tv' },
      action: { ep: `discover/movie?with_genres=28&sort_by=popularity.desc&page=${page}`, fallback: 'movie' },
      scifi: { ep: `discover/movie?with_genres=878&sort_by=popularity.desc&page=${page}`, fallback: 'movie' },
      docs: { ep: `discover/movie?with_genres=99&sort_by=popularity.desc&page=${page}`, fallback: 'movie' },
    };
    const cfg = endpoints[kind];
    if (!cfg) return sendError(res, 400, 'Categoria inválida.');

    try {
      const data = await fetchTmdbJson(cfg.ep);
      const results = (data.results || [])
        .filter((r) => !r.adult && r.media_type !== 'person' && (r.poster_path || r.backdrop_path) && !isAdultText(`${r.title || r.name || ''} ${r.original_title || r.original_name || ''}`))
        .slice(0, 20)
        .map((r) => mapTmdbItem(r, cfg.fallback));
      return sendJson(res, 200, { results, hasKey: true, page, kind });
    } catch (err) {
      return sendError(res, 502, `Erro TMDB: ${err.message}`);
    }
  }

  // Online Discover (catálogo completo paginado com filtros de idioma, ano, classificação e modo infantil)
  if (pathname === '/api/online/discover' && method === 'GET') {
    const profile = getProfileRow(req);
    const category = String(urlObj.searchParams.get('category') || 'movies');
    const sub = String(urlObj.searchParams.get('sub') || 'all');
    const sortReq = String(urlObj.searchParams.get('sort') || 'popularity.desc');
    const langFilter = String(urlObj.searchParams.get('lang') || '').trim();
    const yearFilter = String(urlObj.searchParams.get('year') || '').trim();
    let certFilter = String(urlObj.searchParams.get('cert') || '').trim();
    const page = Math.max(1, Math.min(500, Number(urlObj.searchParams.get('page')) || 1));
    if (!getTmdbKey()) return sendJson(res, 200, { results: [], hasKey: false, page: 1, totalPages: 0, totalResults: 0 });

    // Modo infantil rigoroso imposto pelo servidor para perfis infantis
    if (profile && profile.is_kids) {
      const maxR = String(profile.max_rating || '10');
      const allowedOrder = ['L', '10', '12'];
      if (!certFilter || !allowedOrder.includes(certFilter) || allowedOrder.indexOf(certFilter) > allowedOrder.indexOf(maxR)) {
        certFilter = allowedOrder.includes(maxR) ? maxR : '10';
      }
    }

    const today = new Date().toISOString().slice(0, 10);
    const sixMonthsAgo = new Date(Date.now() - 180 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const isMovie = category === 'movies' || (category === 'anime' && sub === 'anime_movies');
    const mediaEndpoint = isMovie ? 'discover/movie' : 'discover/tv';
    const fallbackType = isMovie ? 'movie' : 'tv';

    const sortMap = {
      'popularity.desc': 'popularity.desc',
      'vote_average.desc': 'vote_average.desc',
      'date.desc': isMovie ? 'primary_release_date.desc' : 'first_air_date.desc',
      'vote_count.desc': 'vote_count.desc',
    };
    const sortBy = sortMap[sortReq] || 'popularity.desc';

    let endpoint = '';
    const params = new URLSearchParams();
    params.set('include_adult', 'false');
    params.set('page', String(page));
    params.set('sort_by', sortBy);

    if (langFilter && /^[a-z]{2}$/.test(langFilter)) {
      params.set('with_original_language', langFilter);
    }
    if (yearFilter && /^\d{4}$/.test(yearFilter)) {
      params.set(isMovie ? 'primary_release_year' : 'first_air_date_year', yearFilter);
    }
    if (certFilter && isMovie) {
      params.set('certification_country', 'BR');
      params.set('certification.lte', certFilter);
    } else if (profile && profile.is_kids && !isMovie) {
      params.set('without_genres', '27,53,80,10768'); // Remove Terror, Suspense, Crime e Guerra no modo infantil
    }

    if (sortBy === 'vote_average.desc') {
      params.set('vote_count.gte', category === 'anime' ? '80' : '250');
    }
    if (sortBy.includes('date.desc')) {
      params.set(isMovie ? 'primary_release_date.lte' : 'first_air_date.lte', today);
      params.set('vote_count.gte', '15');
    }

    if (category === 'movies') {
      const MOVIE_GENRES = {
        action: '28',
        adventure: '12',
        animation: '16',
        comedy: '35',
        crime: '80',
        documentary: '99',
        drama: '18',
        family: '10751',
        fantasy: '14',
        history: '36',
        horror: '27',
        music: '10402',
        mystery: '9648',
        romance: '10749',
        scifi: '878',
        thriller: '53',
        war: '10752',
        western: '37',
      };
      if (sub === 'trending') {
        endpoint = `trending/movie/week?page=${page}`;
      } else if (sub === 'now_playing') {
        params.set('primary_release_date.gte', sixMonthsAgo);
        params.set('primary_release_date.lte', today);
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      } else if (sub === 'top_rated') {
        params.set('sort_by', 'vote_average.desc');
        params.set('vote_count.gte', '400');
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      } else if (sub === 'classic') {
        params.set('primary_release_date.lte', '1999-12-31');
        params.set('vote_count.gte', '200');
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      } else if (sub === 'br') {
        params.set('with_original_language', 'pt');
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      } else {
        if (MOVIE_GENRES[sub]) params.set('with_genres', MOVIE_GENRES[sub]);
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      }
    } else if (category === 'series') {
      const TV_GENRES = {
        action_adventure: '10759',
        animation: '16',
        comedy: '35',
        crime: '80',
        documentary: '99',
        drama: '18',
        family: '10751',
        kids: '10762',
        mystery: '9648',
        reality: '10764',
        scifi_fantasy: '10765',
        war_politics: '10768',
        western: '37',
      };
      if (sub === 'trending') {
        endpoint = `trending/tv/week?page=${page}`;
      } else if (sub === 'on_the_air') {
        params.set('air_date.gte', sixMonthsAgo);
        params.set('air_date.lte', today);
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      } else if (sub === 'top_rated') {
        params.set('sort_by', 'vote_average.desc');
        params.set('vote_count.gte', '250');
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      } else if (sub === 'kdrama') {
        params.set('with_original_language', 'ko');
        params.set('without_genres', '16');
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      } else if (sub === 'br') {
        params.set('with_original_language', 'pt');
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      } else {
        if (TV_GENRES[sub]) params.set('with_genres', TV_GENRES[sub]);
        endpoint = `${mediaEndpoint}?${params.toString()}`;
      }
    } else if (category === 'anime') {
      params.set('with_original_language', 'ja');
      const ANIME_SUB_GENRES = {
        action: '16,10759',
        scifi_fantasy: '16,10765',
        comedy: '16,35',
        drama: '16,18',
        mystery: '16,9648',
        crime: '16,80',
        family: '16,10751',
        kids: '16,10762',
        war: '16,10768',
      };
      if (sub === 'anime_movies') {
        params.set('with_genres', '16');
      } else if (sub === 'airing') {
        params.set('with_genres', '16');
        params.set('air_date.gte', sixMonthsAgo);
        params.set('air_date.lte', today);
      } else if (sub === 'top_rated') {
        params.set('with_genres', '16');
        params.set('sort_by', 'vote_average.desc');
        params.set('vote_count.gte', '120');
      } else if (sub === 'romance') {
        params.set('with_genres', '16,18');
        params.set('with_keywords', '210024|9840');
      } else if (sub === 'dark') {
        params.set('with_genres', '16,9648');
      } else if (ANIME_SUB_GENRES[sub]) {
        params.set('with_genres', ANIME_SUB_GENRES[sub]);
      } else {
        params.set('with_genres', '16');
      }
      endpoint = `${mediaEndpoint}?${params.toString()}`;
    } else {
      endpoint = `${mediaEndpoint}?${params.toString()}`;
    }

    try {
      const data = await fetchTmdbJson(endpoint);
      const results = (data.results || [])
        .filter((r) => !r.adult && r.media_type !== 'person' && (r.poster_path || r.backdrop_path) && !isAdultText(`${r.title || r.name || ''} ${r.original_title || r.original_name || ''}`))
        .map((r) => mapTmdbItem(r, fallbackType));
      return sendJson(res, 200, {
        results,
        hasKey: true,
        page: Number(data.page || page),
        totalPages: Math.min(500, Number(data.total_pages || 1)),
        totalResults: Number(data.total_results || results.length),
      });
    } catch (err) {
      return sendError(res, 502, `Erro TMDB discover: ${err.message}`);
    }
  }

  // Online Search Avançada: título, ator/diretor, ano, tipo, gênero, nota mínima + correspondência exata com "aspas"
  if (pathname === '/api/online/search' && method === 'GET') {
    const rawQ = String(urlObj.searchParams.get('q') || '').trim();
    const scope = String(urlObj.searchParams.get('scope') || 'all'); // all | title | person
    const mediaFilter = String(urlObj.searchParams.get('media') || 'all'); // all | movie | tv | anime
    const yearParam = String(urlObj.searchParams.get('year') || '').trim();
    const genreParam = String(urlObj.searchParams.get('genre') || '').trim();
    const minRating = Number(urlObj.searchParams.get('minRating') || 0);
    const page = Math.max(1, Math.min(100, Number(urlObj.searchParams.get('page')) || 1));

    const quotedMatch = rawQ.match(/^["'“”](.+)["'“”]$/);
    const exactMode = Boolean(quotedMatch);
    const cleanQ = (quotedMatch ? quotedMatch[1] : rawQ).trim();

    if (isAdultText(cleanQ)) {
      return sendJson(res, 200, { results: [], people: [], exactMode, hasKey: Boolean(getTmdbKey()), page: 1, totalPages: 0, totalResults: 0, fallbackUsed: false, correctedFrom: null, effectiveQuery: null });
    }

    if (!cleanQ && !yearParam && !genreParam) {
      return sendJson(res, 200, { results: [], people: [], exactMode, hasKey: Boolean(getTmdbKey()), page: 1, totalPages: 0, totalResults: 0, fallbackUsed: false, correctedFrom: null, effectiveQuery: null });
    }
    if (!getTmdbKey()) {
      return sendJson(res, 200, { results: [], people: [], exactMode, hasKey: false, page: 1, totalPages: 0, totalResults: 0, fallbackUsed: false, correctedFrom: null, effectiveQuery: null });
    }

    const exactNeedle = cleanQ.toLowerCase();
    const matchesExact = (str) => String(str || '').toLowerCase().includes(exactNeedle);
    const queryNorm = normalizeSearchText(cleanQ);

    // Detecta busca pura por ano (ex.: "1994" ou "2026")
    const isPureYear = !exactMode && /^\d{4}$/.test(cleanQ) && Number(cleanQ) >= 1888 && Number(cleanQ) <= 2035;
    const effectiveYear = yearParam || (isPureYear ? cleanQ : '');

    try {
      let results = [];
      const seen = new Set();
      let people = [];
      let totalPages = 1;
      let totalResults = 0;
      let fallbackUsed = false;
      let correctedFrom = null;
      let effectiveQuery = null;

      const pushItem = (it) => {
        if (!it || !it.tmdbId) return;
        const key = `${it.type}:${it.tmdbId}`;
        if (seen.has(key)) return;
        if (mediaFilter === 'movie' && it.type !== 'movie') return;
        if (mediaFilter === 'tv' && it.type !== 'tv') return;
        if (effectiveYear && String(it.year || '').slice(0, 4) !== effectiveYear) return;
        if (minRating > 0 && Number(it.rating || 0) < minRating) return;
        seen.add(key);
        results.push(it);
      };

      const fetchPrimaryCredits = async (personId) => {
        try {
          const cr = await fetchTmdbJson(`person/${personId}/combined_credits`);
          const works = [
            ...(cr.cast || []),
            ...(cr.crew || []).filter((c) => ['Director', 'Creator', 'Writer'].includes(c.job)),
          ].sort((a, b) => Number(b.popularity || 0) - Number(a.popularity || 0));
          for (const w of works.slice(0, 30)) {
            if (w.media_type === 'movie' || w.media_type === 'tv') pushItem(mapTmdbItem(w));
          }
        } catch {}
      };

      // Caso 1: busca por ano puro ou filtros sem texto -> discover TMDB
      if ((!cleanQ || isPureYear) && (effectiveYear || genreParam)) {
        const calls = [];
        if (mediaFilter === 'all' || mediaFilter === 'movie') {
          const p = new URLSearchParams({ include_adult: 'false', sort_by: 'popularity.desc', page: String(page) });
          if (effectiveYear) p.set('primary_release_year', effectiveYear);
          if (genreParam) p.set('with_genres', genreParam);
          calls.push(fetchTmdbJson(`discover/movie?${p.toString()}`).then((d) => ({ d, fb: 'movie' })));
        }
        if (mediaFilter === 'all' || mediaFilter === 'tv' || mediaFilter === 'anime') {
          const p = new URLSearchParams({ include_adult: 'false', sort_by: 'popularity.desc', page: String(page) });
          if (effectiveYear) p.set('first_air_date_year', effectiveYear);
          if (mediaFilter === 'anime') {
            p.set('with_genres', genreParam ? `16,${genreParam}` : '16');
            p.set('with_original_language', 'ja');
          } else if (genreParam) {
            p.set('with_genres', genreParam);
          }
          calls.push(fetchTmdbJson(`discover/tv?${p.toString()}`).then((d) => ({ d, fb: 'tv' })));
        }
        const resolved = await Promise.all(calls);
        for (const { d, fb } of resolved) {
          totalPages = Math.max(totalPages, Math.min(100, Number(d.total_pages || 1)));
          totalResults += Number(d.total_results || 0);
          for (const r of d.results || []) pushItem(mapTmdbItem(r, fb));
        }
      } else if (scope === 'person') {
        // Caso 2: busca dedicada por ator / diretor
        const pData = await fetchTmdbJson(`search/person?include_adult=false&page=${page}&query=${encodeURIComponent(cleanQ)}`);
        totalPages = Math.min(20, Number(pData.total_pages || 1));
        const rawPeople = (pData.results || []).filter((p) => !exactMode || matchesExact(p.name));
        people = rawPeople.slice(0, 12).map((p) => ({
          id: p.id,
          name: p.name || '',
          department: p.known_for_department || '',
          photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
        }));

        // Fallback rápido para nomes de atores/diretores com erro de digitação
        if (page === 1 && !exactMode && queryNorm.length >= 3 && people.length === 0) {
          const attempts = buildFallbackSearchAttempts(cleanQ);
          const candidateMap = new Map();
          for (let i = 0; i < attempts.length; i += 3) {
            const batch = attempts.slice(i, i + 3);
            const responses = await Promise.all(
              batch.map((a) => fetchTmdbJson(`search/person?include_adult=false&page=1&query=${encodeURIComponent(a.q)}`, a.lang).catch(() => ({ results: [] })))
            );
            for (const resp of responses) {
              for (const p of resp.results || []) {
                if (!p || !p.id || candidateMap.has(p.id)) continue;
                const score = fuzzySimilarity(queryNorm, normalizeSearchText(p.name || ''));
                if (score >= minFallbackScore(queryNorm)) {
                  candidateMap.set(p.id, { p, score });
                }
              }
            }
            const best = [...candidateMap.values()].sort((a, b) => b.score - a.score)[0];
            if (best && best.score >= 0.72) break;
          }
          const ranked = [...candidateMap.values()].sort((a, b) => b.score - a.score || Number(b.p.popularity || 0) - Number(a.p.popularity || 0));
          if (ranked.length) {
            people = ranked.slice(0, 12).map(({ p }) => ({
              id: p.id,
              name: p.name || '',
              department: p.known_for_department || '',
              photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
            }));
            fallbackUsed = true;
            correctedFrom = cleanQ;
            effectiveQuery = people[0].name;
            totalPages = 1;
          }
        }

        if (page === 1 && people.length) {
          const topCredits = await Promise.all(
            people.slice(0, 3).map((p) => fetchTmdbJson(`person/${p.id}/combined_credits`).catch(() => ({ cast: [], crew: [] })))
          );
          const merged = [];
          for (const cr of topCredits) {
            for (const c of cr.cast || []) merged.push(c);
            for (const c of cr.crew || []) {
              if (['Director', 'Creator', 'Writer', 'Producer', 'Executive Producer'].includes(c.job)) merged.push(c);
            }
          }
          merged.sort((a, b) => Number(b.popularity || 0) - Number(a.popularity || 0));
          for (const r of merged) {
            if (r.media_type === 'movie' || r.media_type === 'tv') pushItem(mapTmdbItem(r));
          }
        }
        totalResults = results.length;
      } else {
        // Caso 3: busca geral (títulos + pessoas/diretores)
        const multiData = await fetchTmdbJson(`search/multi?include_adult=false&page=${page}&query=${encodeURIComponent(cleanQ)}`);
        totalPages = Math.min(100, Number(multiData.total_pages || 1));
        totalResults = Number(multiData.total_results || 0);

        const matchedPeople = [];
        for (const r of multiData.results || []) {
          if (r.media_type === 'person') {
            if (scope !== 'title' && (!exactMode || matchesExact(r.name))) {
              matchedPeople.push(r);
            }
            continue;
          }
          if (r.media_type === 'movie' || r.media_type === 'tv') {
            const item = mapTmdbItem(r);
            if (exactMode && !matchesExact(item.title) && !matchesExact(item.originalTitle)) continue;
            pushItem(item);
          }
        }

        people = matchedPeople.slice(0, 10).map((p) => ({
          id: p.id,
          name: p.name || '',
          department: p.known_for_department || '',
          photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
        }));

        // Fallback rápido: normalização, en-US e prefixo/tokens com re-ranking fuzzy (Damerau-Levenshtein)
        if (page === 1 && !exactMode && queryNorm.length >= 3 && people.length === 0) {
          const primaryBestScore = results.reduce((mx, it) => Math.max(mx, scoreTmdbCandidate(queryNorm, it)), 0);
          if (results.length === 0 || primaryBestScore < 0.52) {
            const threshold = minFallbackScore(queryNorm);
            const attempts = buildFallbackSearchAttempts(cleanQ);
            const fallbackItems = new Map();
            const fallbackPeople = new Map();
            const primaryItemsByKey = new Map(results.map((it) => [`${it.type}:${it.tmdbId}`, { item: it, score: scoreTmdbCandidate(queryNorm, it) }]));

            for (let i = 0; i < attempts.length; i += 3) {
              const batch = attempts.slice(i, i + 3);
              const responses = await Promise.all(
                batch.map((a) => fetchTmdbJson(`search/multi?include_adult=false&page=1&query=${encodeURIComponent(a.q)}`, a.lang).then((d) => ({ d, lang: a.lang })).catch(() => ({ d: { results: [] }, lang: a.lang })))
              );
              for (const { d, lang } of responses) {
                for (const r of d.results || []) {
                  if (!r || r.adult) continue;
                  if (r.media_type === 'person' && scope === 'all') {
                    const score = fuzzySimilarity(queryNorm, normalizeSearchText(r.name || ''));
                    if (score >= threshold && !fallbackPeople.has(r.id)) {
                      fallbackPeople.set(r.id, { p: r, score });
                    }
                    continue;
                  }
                  if (r.media_type === 'movie' || r.media_type === 'tv') {
                    const item = mapTmdbItem(r);
                    if (!item.tmdbId) continue;
                    if (mediaFilter === 'movie' && item.type !== 'movie') continue;
                    if (mediaFilter === 'tv' && item.type !== 'tv') continue;
                    if (effectiveYear && String(item.year || '').slice(0, 4) !== effectiveYear) continue;
                    if (minRating > 0 && Number(item.rating || 0) < minRating) continue;
                    const key = `${item.type}:${item.tmdbId}`;
                    const score = scoreTmdbCandidate(queryNorm, item);
                    if (score < threshold) continue;
                    const prev = fallbackItems.get(key);
                    const pop = Number(r.popularity || 0);
                    if (!prev || score > prev.score || (score === prev.score && lang === 'pt-BR' && prev.lang !== 'pt-BR')) {
                      fallbackItems.set(key, { item, score, lang, pop });
                    }
                  }
                }
              }
              const topItem = [...fallbackItems.values()].sort((a, b) => b.score - a.score)[0];
              const topPerson = [...fallbackPeople.values()].sort((a, b) => b.score - a.score)[0];
              if ((topItem && topItem.score >= 0.72) || (topPerson && topPerson.score >= 0.78)) break;
            }

            if (fallbackItems.size > 0 || fallbackPeople.size > 0) {
              for (const [k, v] of primaryItemsByKey) {
                if (!fallbackItems.has(k) && v.score >= threshold) fallbackItems.set(k, { ...v, lang: 'pt-BR', pop: 0 });
              }
              const rankedItems = [...fallbackItems.values()].sort((a, b) => (b.score - a.score) || (b.pop - a.pop) || (Number(b.item.rating || 0) - Number(a.item.rating || 0)));
              const rankedPeople = [...fallbackPeople.values()].sort((a, b) => (b.score - a.score) || (Number(b.p.popularity || 0) - Number(a.p.popularity || 0)));

              const bestItemScore = rankedItems[0]?.score || 0;
              const bestPersonScore = rankedPeople[0]?.score || 0;
              if (bestItemScore > primaryBestScore || bestPersonScore >= threshold) {
                results = rankedItems.map((x) => x.item);
                seen.clear();
                for (const it of results) seen.add(`${it.type}:${it.tmdbId}`);
                if (rankedPeople.length && (bestPersonScore >= 0.72 || bestPersonScore >= bestItemScore - 0.15)) {
                  people = rankedPeople.slice(0, 10).map(({ p }) => ({
                    id: p.id,
                    name: p.name || '',
                    department: p.known_for_department || '',
                    photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
                  }));
                }
                fallbackUsed = true;
                correctedFrom = cleanQ;
                effectiveQuery = bestPersonScore > bestItemScore && people[0] ? people[0].name : (results[0]?.title || people[0]?.name || null);
                totalPages = 1;
                totalResults = results.length;
              }
            }
          }
        }

        // Na página 1, se o termo bateu com um ator/diretor (e scope === 'all'), traz também a filmografia principal dele
        if (page === 1 && scope === 'all' && people.length) {
          await fetchPrimaryCredits(people[0].id);
          if (fallbackUsed) totalResults = results.length;
        }

        if (exactMode) {
          totalResults = results.length;
        }
      }

      return sendJson(res, 200, {
        results,
        people,
        exactMode,
        hasKey: true,
        page,
        totalPages,
        totalResults,
        fallbackUsed,
        correctedFrom,
        effectiveQuery,
      });
    } catch (err) {
      return sendError(res, 502, `Erro na busca TMDB: ${err.message}`);
    }
  }

  // Filmografia completa de um Ator ou Diretor (clicável no elenco abaixo do player ou nos resultados de busca)
  if (pathname === '/api/online/person' && method === 'GET') {
    const id = String(urlObj.searchParams.get('id') || '').trim();
    if (!id || !/^\d+$/.test(id)) return sendError(res, 400, 'ID da pessoa inválido.');
    if (!getTmdbKey()) return sendError(res, 400, 'Chave TMDB obrigatória.');
    try {
      const [person, credits] = await Promise.all([
        fetchTmdbJson(`person/${id}`),
        fetchTmdbJson(`person/${id}/combined_credits`),
      ]);
      const seen = new Set();
      const allWorks = [
        ...(credits.cast || []),
        ...(credits.crew || []).filter((c) => ['Director', 'Creator', 'Writer', 'Producer'].includes(c.job)),
      ]
        .filter((w) => (w.media_type === 'movie' || w.media_type === 'tv') && (w.poster_path || w.backdrop_path))
        .sort((a, b) => Number(b.popularity || 0) - Number(a.popularity || 0));

      const results = [];
      for (const w of allWorks) {
        const key = `${w.media_type}:${w.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push(mapTmdbItem(w));
      }
      return sendJson(res, 200, {
        person: {
          id: person.id,
          name: person.name || '',
          department: person.known_for_department || '',
          birthday: person.birthday || '',
          placeOfBirth: person.place_of_birth || '',
          biography: person.biography || '',
          photo: person.profile_path ? `https://image.tmdb.org/t/p/w300${person.profile_path}` : '',
        },
        results,
      });
    } catch (err) {
      return sendError(res, 502, `Erro ao carregar filmografia: ${err.message}`);
    }
  }

  // TV Seasons
  if (pathname === '/api/stremio/addons' && method === 'GET') {
    return sendJson(res, 200, { addons: String(getSetting('stremio_addons', 'https://torrentio.strem.fun') || '') });
  }
  if (pathname === '/api/stremio/addons' && method === 'POST') {
    const body = await readBody(req);
    const list = String(body.addons || '').trim();
    if (!list) return sendError(res, 400, 'Informe ao menos um add-on (URL do manifest).');
    setSetting('stremio_addons', list);
    return sendJson(res, 200, { ok: true, addons: list });
  }

  if (pathname === '/api/online/tv' && method === 'GET') {
    const tmdbId = String(urlObj.searchParams.get('tmdbId') || '').trim();
    if (!tmdbId || !/^\d+$/.test(tmdbId)) return sendError(res, 400, 'tmdbId inválido.');
    if (!getTmdbKey()) return sendError(res, 400, 'Chave TMDB obrigatória.');
    try {
      const data = await fetchTmdbJson(`tv/${tmdbId}`);
      return sendJson(res, 200, {
        name: data.name || '',
        overview: data.overview || '',
        seasons: (data.seasons || [])
          .filter((s) => s.season_number > 0)
          .map((s) => ({
            season: s.season_number,
            name: s.name || `Temporada ${s.season_number}`,
            episodes: s.episode_count || 1,
          })),
      });
    } catch (err) {
      return sendError(res, 502, `Erro ao carregar série: ${err.message}`);
    }
  }

  // TV Season Episodes
  if (pathname === '/api/online/tv/season' && method === 'GET') {
    const tmdbId = String(urlObj.searchParams.get('tmdbId') || '').trim();
    const season = Math.max(1, Number(urlObj.searchParams.get('season') || 1));
    if (!tmdbId || !/^\d+$/.test(tmdbId)) return sendError(res, 400, 'tmdbId inválido.');
    if (!getTmdbKey()) return sendError(res, 400, 'Chave TMDB obrigatória.');
    try {
      const data = await fetchTmdbJson(`tv/${tmdbId}/season/${season}`);
      return sendJson(res, 200, {
        season,
        episodes: (data.episodes || []).map((ep) => ({
          episode: ep.episode_number,
          name: ep.name || `Episódio ${ep.episode_number}`,
          overview: ep.overview || '',
          still: ep.still_path ? `https://image.tmdb.org/t/p/w300${ep.still_path}` : '',
          runtime: ep.runtime || 0,
        })),
      });
    } catch (err) {
      return sendError(res, 502, `Erro ao carregar episódios: ${err.message}`);
    }
  }

  // Media Details + Credits (Sinopse, elenco, estrelas, gêneros, duração, direção)
  if (pathname === '/api/online/details' && method === 'GET') {
    const type = urlObj.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
    const tmdbId = String(urlObj.searchParams.get('tmdbId') || '').trim();
    if (!tmdbId || !/^\d+$/.test(tmdbId)) return sendError(res, 400, 'tmdbId inválido.');
    if (!getTmdbKey()) return sendError(res, 400, 'Chave TMDB obrigatória.');
    try {
      const data = await fetchTmdbJson(`${type}/${tmdbId}?append_to_response=credits,recommendations,similar,keywords,translations,alternative_titles`);
      const crew = Array.isArray(data.credits?.crew) ? data.credits.crew : [];
      const directors =
        type === 'movie'
          ? crew.filter((c) => c.job === 'Director').map((c) => ({ id: c.id, name: c.name }))
          : (data.created_by || []).map((c) => ({ id: c.id, name: c.name }));
      const uniqueDirectors = [];
      const seenDir = new Set();
      for (const d of directors) {
        if (!d.name || seenDir.has(d.name)) continue;
        seenDir.add(d.name);
        uniqueDirectors.push(d);
      }
      const cast = (data.credits?.cast || []).slice(0, 14).map((p) => ({
        id: p.id,
        name: p.name || '',
        character: p.character || '',
        photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
      }));
      const runtime =
        type === 'movie'
          ? Number(data.runtime || 0)
          : Array.isArray(data.episode_run_time) && data.episode_run_time.length
            ? Number(data.episode_run_time[0] || 0)
            : Number(data.last_episode_to_air?.runtime || 0);

      // ----- Relacionados em 3 camadas: Franquia -> Interseção Rec∩Sim -> Fallback DNA (keywords/gênero/idioma) -----
      const reqProfile = getProfileRow(req);
      const isKidsReq = Boolean(reqProfile?.is_kids);
      const hiddenKeys = reqProfile
        ? new Set(
            db
              .prepare("SELECT media_type || ':' || tmdb_id AS k FROM profile_title_flags WHERE profile_id = ? AND flag = 'hidden'")
              .all(reqProfile.id)
              .map((r) => r.k)
          )
        : new Set();
      const selfKey = `${type}:${data.id}`;
      const baseGenreIds = new Set((data.genres || []).map((g) => Number(g.id)).filter(Boolean));
      const baseLang = String(data.original_language || '').toLowerCase();
      const rawKw = type === 'movie' ? data.keywords?.keywords : data.keywords?.results;
      const keywords = (Array.isArray(rawKw) ? rawKw : []).slice(0, 8).map((k) => ({ id: Number(k.id), name: k.name || '' })).filter((k) => k.id && k.name);

      const okRelated = (r, fallbackType) => {
        if (!r || !r.id || r.adult) return false;
        if (!r.poster_path && !r.backdrop_path) return false;
        const mType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : fallbackType;
        if (`${mType}:${r.id}` === selfKey) return false;
        if (hiddenKeys.has(`${mType}:${r.id}`)) return false;
        if (isAdultText(`${r.title || r.name || ''} ${r.original_title || r.original_name || ''}`)) return false;
        if (isKidsReq && (r.genre_ids || []).some((gid) => [27, 80, 53].includes(Number(gid)))) return false;
        return true;
      };

      const relMap = new Map();
      const addRel = (r, fallbackType, baseScore, reasonTag) => {
        if (!okRelated(r, fallbackType)) return;
        const mType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : fallbackType;
        const k = `${mType}:${r.id}`;
        const gOverlap = (r.genre_ids || []).filter((gid) => baseGenreIds.has(Number(gid))).length;
        const langMatch = baseLang && String(r.original_language || '').toLowerCase() === baseLang ? 0.8 : 0;
        const qual = (Number(r.vote_average || 0) / 10) * Math.min(2.0, Math.log10((Number(r.vote_count || 0) || 1) + 1) * 0.6);
        const total = baseScore + gOverlap * 0.55 + langMatch + qual;
        const prev = relMap.get(k);
        if (prev) {
          prev.score += baseScore * 0.9;
          if (reasonTag === 'Franquia' || prev.reasonTag === 'Franquia') prev.reasonTag = 'Franquia';
          else if ((prev.source === 'rec' && reasonTag === 'Similar') || (prev.source === 'sim' && reasonTag === 'Recomendado')) {
            prev.reasonTag = 'Alta afinidade';
          }
        } else {
          relMap.set(k, {
            item: { ...mapTmdbItem(r, mType), relatedReason: reasonTag },
            score: total,
            source: reasonTag === 'Recomendado' ? 'rec' : reasonTag === 'Similar' ? 'sim' : 'other',
            reasonTag,
          });
        }
      };

      // Camada 1: Coleção / Franquia (filmes)
      let collection = null;
      if (type === 'movie' && data.belongs_to_collection?.id) {
        try {
          const col = await fetchTmdbJson(`collection/${data.belongs_to_collection.id}`);
          collection = { id: Number(col.id), name: col.name || '' };
          (col.parts || []).forEach((p) => addRel(p, 'movie', 12, 'Franquia'));
        } catch {}
      }

      // Camada 2: Interseção recommendations ∩ similar
      (data.recommendations?.results || []).slice(0, 20).forEach((r, idx) => addRel(r, type, 4.0 - idx * 0.08, 'Recomendado'));
      (data.similar?.results || []).slice(0, 20).forEach((r, idx) => addRel(r, type, 2.8 - idx * 0.06, 'Similar'));

      // Camada 3: Fallback DNA (keywords + gênero + idioma) quando houver poucos relacionados
      if (relMap.size < 8) {
        try {
          const qp = new URLSearchParams({ sort_by: 'popularity.desc', 'vote_count.gte': '40', include_adult: 'false', page: '1' });
          if (keywords.length >= 1) qp.set('with_keywords', keywords.slice(0, 2).map((k) => k.id).join('|'));
          if (baseGenreIds.size) qp.set('with_genres', [...baseGenreIds].slice(0, 2).join(','));
          if (baseLang && baseLang !== 'en') qp.set('with_original_language', baseLang);
          if (isKidsReq) qp.set('without_genres', '27,80,53');
          const dna = await fetchTmdbJson(`discover/${type}?${qp.toString()}`);
          (dna.results || []).slice(0, 14).forEach((r, idx) => addRel(r, type, 2.0 - idx * 0.05, 'DNA parecido'));
        } catch {}
      }

      const related = [...relMap.values()]
        .sort((a, b) => b.score - a.score)
        .slice(0, 18)
        .map((e) => ({ ...e.item, relatedReason: e.reasonTag }));

      const trList = Array.isArray(data.translations?.translations) ? data.translations.translations : [];
      const enTr = trList.find((t) => t.iso_639_1 === 'en' && (t.data?.name || t.data?.title));
      const englishTitle = String(enTr?.data?.name || enTr?.data?.title || '').trim();
      const rawAltList = Array.isArray(data.alternative_titles?.results)
        ? data.alternative_titles.results
        : (Array.isArray(data.alternative_titles?.titles) ? data.alternative_titles.titles : []);
      const altTitles = [...new Set(
        rawAltList
          .filter((x) => ['JP', 'US', 'GB', 'EN'].includes(String(x.iso_3166_1 || '').toUpperCase()))
          .map((x) => String(x.title || x.name || '').trim())
          .filter(Boolean)
      )].slice(0, 8);

      return sendJson(res, 200, {
        tmdbId: Number(data.id),
        type,
        title: data.title || data.name || '',
        originalTitle: data.original_title || data.original_name || '',
        englishTitle,
        altTitles,
        tagline: data.tagline || '',
        overview: data.overview || '',
        rating: Number(data.vote_average || 0),
        voteCount: Number(data.vote_count || 0),
        year: String(data.release_date || data.first_air_date || '').slice(0, 4),
        releaseDate: data.release_date || data.first_air_date || '',
        runtime,
        seasonsCount: Number(data.number_of_seasons || 0),
        episodesCount: Number(data.number_of_episodes || 0),
        status: data.status || '',
        genres: (data.genres || []).map((g) => g.name).filter(Boolean),
        genreIds: [...baseGenreIds],
        originalLanguage: baseLang,
        keywords: keywords.map((k) => k.name),
        collection,
        directors: uniqueDirectors.slice(0, 3),
        poster: data.poster_path ? `https://image.tmdb.org/t/p/w342${data.poster_path}` : '',
        backdrop: data.backdrop_path ? `https://image.tmdb.org/t/p/w1280${data.backdrop_path}` : '',
        cast,
        related,
      });
    } catch (err) {
      return sendError(res, 502, `Erro ao carregar detalhes: ${err.message}`);
    }
  }

  // External Subtitles (TMDB -> IMDb -> OpenSubtitles v3 public API)
  if (pathname === '/api/online/subtitles' && method === 'GET') {
    const type = urlObj.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
    const tmdbId = String(urlObj.searchParams.get('tmdbId') || '').trim();
    const season = Math.max(1, Number(urlObj.searchParams.get('season') || 1));
    const episode = Math.max(1, Number(urlObj.searchParams.get('episode') || 1));
    if (!tmdbId || !/^\d+$/.test(tmdbId)) return sendError(res, 400, 'tmdbId inválido.');
    if (!getTmdbKey()) return sendJson(res, 200, { imdbId: '', subtitles: [] });

    const subCacheKey = `subs:${type}:${tmdbId}:${season}:${episode}`;
    const cachedSubs = tmdbCache.get(subCacheKey);
    if (cachedSubs && Date.now() - cachedSubs.ts < CACHE_TTL_MS) {
      return sendJson(res, 200, cachedSubs.data);
    }

    const LANG_NAMES = {
      pob: { code: 'pt-BR', label: 'Portuguese (Brazil)' },
      por: { code: 'pt', label: 'Portuguese' },
      eng: { code: 'en', label: 'English' },
      spa: { code: 'es', label: 'Spanish' },
      spl: { code: 'es-419', label: 'Spanish (Latin America)' },
      fre: { code: 'fr', label: 'French' },
      fra: { code: 'fr', label: 'French' },
      ger: { code: 'de', label: 'German' },
      deu: { code: 'de', label: 'German' },
      ita: { code: 'it', label: 'Italian' },
      ara: { code: 'ar', label: 'Arabic' },
      ind: { code: 'id', label: 'Indonesian' },
      rus: { code: 'ru', label: 'Russian' },
      tha: { code: 'th', label: 'Thai' },
      jpn: { code: 'ja', label: 'Japanese' },
      kor: { code: 'ko', label: 'Korean' },
      hin: { code: 'hi', label: 'Hindi' },
      tam: { code: 'ta', label: 'Tamil' },
      tel: { code: 'te', label: 'Telugu' },
      chi: { code: 'zh', label: 'Chinese' },
      zho: { code: 'zh', label: 'Chinese' },
      dut: { code: 'nl', label: 'Dutch' },
      nld: { code: 'nl', label: 'Dutch' },
      pol: { code: 'pl', label: 'Polish' },
      tur: { code: 'tr', label: 'Turkish' },
      vie: { code: 'vi', label: 'Vietnamese' },
    };

    try {
      const extIds = await fetchTmdbJson(`${type}/${tmdbId}/external_ids`);
      const imdbId = String(extIds.imdb_id || '').trim();
      if (!imdbId) return sendJson(res, 200, { imdbId: '', subtitles: [] });

      const osUrl =
        type === 'movie'
          ? `https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(imdbId)}.json`
          : `https://opensubtitles-v3.strem.io/subtitles/series/${encodeURIComponent(imdbId)}:${season}:${episode}.json`;

      const buf = await fetchUrl(osUrl);
      const raw = JSON.parse(buf.toString('utf8'));
      const list = Array.isArray(raw.subtitles) ? raw.subtitles : [];

      // Mantém até 2 opções por idioma para o menu ficar limpo como nos prints
      const perLangCount = new Map();
      const normalized = [];
      for (const s of list) {
        if (!s || !s.url) continue;
        const langKey = String(s.lang || '').toLowerCase();
        const mapped = LANG_NAMES[langKey];
        if (!mapped) continue;
        const count = (perLangCount.get(mapped.label) || 0) + 1;
        if (count > 2) continue;
        perLangCount.set(mapped.label, count);
        normalized.push({
          id: String(s.id || `${langKey}-${count}`),
          code: mapped.code,
          baseLabel: mapped.label,
          label: count > 1 ? `${mapped.label} (${count})` : mapped.label,
          url: String(s.url),
        });
      }

      // SubDL (opcional): títulos raros por NOME — chave gratuita de subdl.com em Configurações
      const subdlKey = String(getSetting('subdl_api_key', '') || '').trim();
      const qTitle = String(urlObj.searchParams.get('title') || '').trim();
      if (subdlKey && qTitle && normalized.filter((x) => String(x.code || '').startsWith('pt')).length === 0) {
        try {
          const sdq = new URLSearchParams({ api_key: subdlKey, film_name: qTitle, type: type === 'tv' ? 'tv' : 'movie' });
          if (type === 'tv') sdq.set('season', String(season));
          const sdRes = await (await fetch(`https://api.subdl.com/api/v1/subtitles?${sdq}`, { signal: AbortSignal.timeout(15000) })).json();
          const sdList = Array.isArray(sdRes?.subtitles) ? sdRes.subtitles : [];
          let sdCount = 0;
          for (const e of sdList) {
            if (sdCount >= 4) break;
            const lang = String(e?.language || '');
            if (!/brazil|portugu|english/i.test(lang)) continue;
            const dl = String(e?.url || '');
            if (!/^https:\/\/dl\.subdl\.com\//.test(dl)) continue;
            sdCount += 1;
            normalized.push({
              id: `subdl-${sdCount}`,
              code: /brazil/i.test(lang) ? 'pt-BR' : /english/i.test(lang) ? 'en' : 'pt',
              baseLabel: 'SubDL',
              label: `SubDL · ${String(e.release_name || e.name || 'legenda').slice(0, 60)}`,
              url: `/api/online/subdl-file?u=${encodeURIComponent(dl)}`,
            });
          }
          if (sdCount) console.log(`[Plasma SubDL] ${qTitle}: ${sdCount} legenda(s) extra`);
        } catch {}
      }

      // Ordena alfabeticamente, mantendo Português (Brasil) e English fáceis de achar
      normalized.sort((a, b) => a.label.localeCompare(b.label));
      const payload = { imdbId, subtitles: normalized };
      tmdbCache.set(subCacheKey, { ts: Date.now(), data: payload });
      return sendJson(res, 200, payload);
    } catch {
      return sendJson(res, 200, { imdbId: '', subtitles: [] });
    }
  }

  // Baixa legenda remota (.srt/.vtt) e converte para WebVTT UTF-8
  if (pathname === '/api/online/subtitle-vtt' && method === 'GET') {
    const rawUrl = String(urlObj.searchParams.get('url') || '').trim();
    if (!/^https:\/\/[a-z0-9.-]*(strem\.io|opensubtitles|wyzie|archive\.org)/i.test(rawUrl)) {
      return sendError(res, 400, 'URL de legenda não permitida.');
    }
    try {
      const buf = await fetchUrl(rawUrl);
      let text = buf.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      if (!/^WEBVTT/i.test(text.trimStart())) {
        // Converte SRT -> WebVTT
        text =
          'WEBVTT\n\n' +
          text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2 --> $3.$4');
      }
      res.writeHead(200, {
        'Content-Type': 'text/vtt; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      return res.end(text);
    } catch (err) {
      return sendError(res, 502, `Erro ao baixar legenda: ${err.message}`);
    }
  }

  // ---------- Internet Archive (Busca, Correspondência Exata & Resolução de Streams Diretos) ----------
  const ARCHIVE_JUNK_RE = /\b(trailer|teaser|preview|promo|review|reaction|podcast|soundtrack|ost|gameplay|speedrun|walkthrough|playthrough|let'?s play|making of|behind the scenes|interview|commercial|tv spot|audiobook|audio book|radio drama|radio show|music video|karaoke|unboxing|lecture|sermon|homily|book report|stock video|stock footage)\b/i;

  function archiveNormTitle(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/['’`´]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function archiveStripArticle(norm) {
    return String(norm || '').replace(/^(the|a|an|o|os|as|um|uma|le|la|les|el|il|der|die|das)\s+/i, '').trim();
  }

  function archiveCleanDocTitle(raw) {
    return String(raw || '')
      .replace(/\s*\(\s*(?:18|19|20)\d{2}[^)]*\)/g, ' ')
      .replace(/\s*\[[^\]]*\]/g, ' ')
      .replace(/\s*\|\s*.*$/g, ' ')
      .replace(/\b(1080p|720p|480p|bluray|blu-ray|dvdrip|webrip|web-dl|full movie|hd|remastered|restored|eng|english|subtitled|subtitles|documentary|cliffhanger serial|serial)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function archiveParseDurationSec(val) {
    const s = String(val || '').trim();
    if (!s) return 0;
    if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s) || 0;
    const parts = s.split(':').map((x) => Number(x));
    if (parts.some((n) => !Number.isFinite(n))) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return 0;
  }

  function archiveExtractYears(text) {
    const out = new Set();
    const matches = String(text || '').matchAll(/\b(189\d|19\d{2}|20[0-2]\d)\b/g);
    for (const m of matches) out.add(Number(m[1]));
    return [...out];
  }

  function archiveExtractVideosAndSubs(identifier, files) {
    const list = Array.isArray(files) ? files : [];
    const videoExts = ['.mp4', '.m4v', '.webm', '.ogv'];
    const rawVids = list.filter((f) => {
      const name = String(f.name || '');
      const ext = path.extname(name).toLowerCase();
      if (!videoExts.includes(ext)) return false;
      if (/(_thumb|sample)/i.test(name)) return false;
      if (/\.ia\.mp4$/i.test(name) && list.some((x) => x.name && x.name.toLowerCase() === name.toLowerCase().replace(/\.ia\.mp4$/i, '.mp4'))) {
        return false;
      }
      return true;
    });
    // Deduplica formatos alternativos (.ogv/.webm) quando já existe .mp4 com o mesmo nome-base
    const mp4Bases = new Set(
      rawVids
        .filter((f) => path.extname(String(f.name || '')).toLowerCase() === '.mp4')
        .map((f) => String(f.name || '').replace(/\.mp4$/i, '').toLowerCase())
    );
    const dedupVids = rawVids.filter((f) => {
      const name = String(f.name || '');
      const ext = path.extname(name).toLowerCase();
      if (ext === '.mp4') return true;
      const base = name.slice(0, -ext.length).toLowerCase();
      return !mp4Bases.has(base);
    });
    const videos = dedupVids
      .map((f) => {
        const name = String(f.name);
        const encodedName = name.split('/').map(encodeURIComponent).join('/');
        return {
          name: path.basename(name, path.extname(name)).replace(/[_]+/g, ' '),
          fileName: name,
          size: Number(f.size || 0),
          length: String(f.length || ''),
          durationSec: archiveParseDurationSec(f.length),
          ext: path.extname(name).toLowerCase(),
          url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedName}`,
        };
      })
      .sort((a, b) => {
        const mp4Diff = (b.ext === '.mp4' ? 1 : 0) - (a.ext === '.mp4' ? 1 : 0);
        if (mp4Diff !== 0 && dedupVids.length < 15) return mp4Diff;
        return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
      });

    const subtitles = list
      .filter((f) => /\.(srt|vtt)$/i.test(String(f.name || '')))
      .map((f) => {
        const name = String(f.name);
        const encodedName = name.split('/').map(encodeURIComponent).join('/');
        return {
          label: path.basename(name),
          url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedName}`,
        };
      });

    const totalDurationSec = videos.reduce((sum, v) => sum + (v.durationSec || 0), 0);
    return { videos, subtitles, totalDurationSec };
  }

  async function resolveArchiveMatch({ title = '', originalTitle = '', altTitles = [], type = 'movie', year = '', runtime = 0 } = {}) {
    const isTv = type === 'tv';
    const rawTargets = [];
    const pushTarget = (t) => {
      const clean = String(t || '').replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim();
      if (clean && !rawTargets.some((x) => x.toLowerCase() === clean.toLowerCase())) rawTargets.push(clean);
    };
    pushTarget(originalTitle);
    pushTarget(title);
    // Coloca altTitles mais específicos primeiro (evita que "Robin Hood" genérico abafe "Robin Hood no Daibouken")
    const sortedAlts = (Array.isArray(altTitles) ? altTitles : [])
      .map((x) => String(x || '').trim())
      .filter((x) => x.length >= 3)
      .sort((a, b) => b.length - a.length);
    for (const at of sortedAlts) {
      if (rawTargets.length >= 6) break;
      pushTarget(at);
    }
    const targetYear = /^\d{4}/.test(String(year || '')) ? Number(String(year).slice(0, 4)) : 0;
    const SEQUEL_SUBTITLE_RE = /\b(part|parte|chapter|cap[ií]tulo|vol|volume|episode|epis[oó]dio|book|livro|\d+|ii|iii|iv|v|vi|returns|reloaded|revolutions|resurrection|forever|begins|rises|revenge|awakens|strikes)\b/i;
    for (const base of [...rawTargets]) {
      const noArt = base.replace(/^(the|a|an)\s+/i, '').trim();
      if (noArt && noArt.length >= 3) pushTarget(noArt);
      if (base.includes(':')) {
        const [head, tail] = base.split(/:(.*)/s).map((s) => String(s || '').trim());
        // Nunca reduz sequências (ex.: "Dune: Part Three" -> "Dune") para não confundir com o filme original de outro ano
        if (head.length >= 5 && (!targetYear || targetYear <= 1985) && !SEQUEL_SUBTITLE_RE.test(tail)) {
          pushTarget(head);
        }
      }
    }
    if (!rawTargets.length) return { best: null, candidates: [] };
    if (rawTargets.some((t) => isAdultText(t))) return { best: null, candidates: [] };

    const normTargets = [...new Set(rawTargets.map((t) => archiveNormTitle(t)).filter(Boolean))];
    const strippedTargets = [...new Set(normTargets.map((t) => archiveStripArticle(t)).filter(Boolean))];

    const baseParts = [
      'mediatype:(movies)',
      'NOT collection:(adult* OR erotica* OR xxx* OR porn* OR nsfw* OR stag_films)',
      'NOT subject:(porn* OR erotica OR xxx OR nsfw OR hentai)',
    ];
    const phraseTerms = rawTargets.slice(0, 6).map((t) => `title:("${t.replace(/"/g, ' ')}")`);
    const titleClause = `(${phraseTerms.join(' OR ')})`;

    const runQuery = async (extraParts, rows = 16) => {
      const q = [...baseParts, ...extraParts].join(' AND ');
      const u = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=creator&fl[]=description&fl[]=downloads&sort[]=downloads+desc&rows=${rows}&page=1&output=json`;
      try {
        const buf = await fetchUrl(u);
        const j = JSON.parse(buf.toString('utf8'));
        return Array.isArray(j.response?.docs) ? j.response.docs : [];
      } catch {
        return [];
      }
    };

    const docMap = new Map();
    const addDocs = (arr) => {
      for (const d of arr || []) {
        if (d?.identifier && !docMap.has(d.identifier)) docMap.set(d.identifier, d);
      }
    };

    if (targetYear > 0) {
      const yearClause = `(year:[${targetYear - 1} TO ${targetYear + 1}] OR title:(${targetYear}) OR description:(${targetYear}))`;
      addDocs(await runQuery([titleClause, yearClause], 16));
    }
    if (docMap.size < 4) {
      addDocs(await runQuery([titleClause], 16));
    }
    if (docMap.size < 2) {
      const noApos = [...new Set(rawTargets.map((t) => t.replace(/['’]/g, '')).filter((t) => t.length >= 3))].slice(0, 3);
      if (noApos.length) {
        const altClause = `(${noApos.map((t) => `title:("${t.replace(/"/g, ' ')}")`).join(' OR ')})`;
        if (targetYear > 0) {
          addDocs(await runQuery([altClause, `(year:[${targetYear - 1} TO ${targetYear + 1}] OR title:(${targetYear}) OR description:(${targetYear}))`], 12));
        }
        if (docMap.size < 2) addDocs(await runQuery([altClause], 12));
      }
    }

    const scoredDocs = [];
    for (const d of docMap.values()) {
      const id = String(d.identifier || '');
      const docTitle = Array.isArray(d.title) ? d.title.join(' ') : String(d.title || id);
      const desc = Array.isArray(d.description) ? d.description.join(' ') : String(d.description || '');
      const cleanDesc = desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const creator = Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || '');
      if (isAdultText(`${docTitle} ${cleanDesc}`)) continue;
      if (ARCHIVE_JUNK_RE.test(`${docTitle} ${id}`)) continue;

      const normFull = archiveNormTitle(docTitle);
      const normClean = archiveNormTitle(archiveCleanDocTitle(docTitle));
      const stripFull = archiveStripArticle(normFull);
      const stripClean = archiveStripArticle(normClean);
      const pipeSegments = docTitle.includes('|')
        ? docTitle.split('|').map((seg) => archiveNormTitle(archiveCleanDocTitle(seg))).filter(Boolean)
        : [];
      const pipeStripped = pipeSegments.map((seg) => archiveStripArticle(seg));

      let titleScore = 0;
      let exactTitle = false;
      for (const nt of normTargets) {
        const st = archiveStripArticle(nt);
        if (!st) continue;
        if (
          normClean === nt || normFull === nt || stripClean === st || stripFull === st ||
          pipeSegments.includes(nt) || pipeStripped.includes(st)
        ) {
          titleScore = Math.max(titleScore, 65);
          exactTitle = true;
        } else if (st.length >= 4 && (` ${normFull} `.includes(` ${st} `) || ` ${normClean} `.includes(` ${st} `))) {
          const extraLen = Math.max(0, normClean.length - st.length);
          const s = extraLen <= 28 ? 48 : extraLen <= 60 ? 34 : 20;
          titleScore = Math.max(titleScore, s);
        } else {
          const tWords = st.split(' ').filter((w) => w.length >= 2);
          const dWords = new Set(stripFull.split(' ').filter(Boolean));
          if (tWords.length >= 2) {
            const hits = tWords.filter((w) => dWords.has(w)).length;
            const recall = hits / tWords.length;
            if (recall >= 0.85) titleScore = Math.max(titleScore, 36);
          }
        }
      }
      if (titleScore < 30) continue;
      // Para títulos de 1 palavra muito curtos (ex.: "M"), exige título exato ou quase exato
      const shortestTarget = Math.min(...strippedTargets.map((s) => s.length));
      if (shortestTarget <= 2 && !exactTitle && titleScore < 48) continue;

      const docYearNum = /^\d{4}/.test(String(d.year || '')) ? Number(String(d.year).slice(0, 4)) : 0;
      const titleYears = archiveExtractYears(`${docTitle} ${id.replace(/[_-]+/g, ' ')}`);
      const strongYears = [...new Set([...(docYearNum ? [docYearNum] : []), ...titleYears])];
      const descYears = archiveExtractYears(cleanDesc.slice(0, 600));

      let yearScore = 0;
      let yearMatched = false;
      if (targetYear > 0) {
        // Se o título/identificador declara explicitamente um ano (ex.: "dune-1984-pink-floyd") e NENHUM bate com o filme,
        // descarta mesmo que d.year seja igual ao ano de upload (ex.: 2026)!
        if (titleYears.length > 0 && !titleYears.some((y) => Math.abs(y - targetYear) <= 1)) {
          continue;
        }
        const strongHit = strongYears.some((y) => Math.abs(y - targetYear) <= 1);
        const descHit = descYears.some((y) => Math.abs(y - targetYear) <= 1);
        if (strongHit) {
          yearScore = 45;
          yearMatched = true;
        } else if (descHit) {
          yearScore = 22;
          yearMatched = true;
        } else if (strongYears.length > 0) {
          // Tem ano explícito e NENHUM bate com o ano do filme (ex.: 1928 vs 1948, 1938 vs 1960) -> descarta!
          continue;
        }
      }

      // Para filmes modernos (>1985), exige correspondência de ano para evitar falsos positivos
      if (targetYear > 1985 && !yearMatched) continue;

      const dlScore = Math.min(10, Math.log10((Number(d.downloads) || 0) + 1) * 2.2);
      const preScore = titleScore + yearScore + dlScore;
      scoredDocs.push({
        identifier: id,
        title: docTitle,
        year: docYearNum ? String(docYearNum) : (titleYears[0] ? String(titleYears[0]) : ''),
        creator,
        overview: cleanDesc.slice(0, 600),
        poster: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        embedUrl: `https://archive.org/embed/${encodeURIComponent(id)}`,
        pageUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
        downloads: Number(d.downloads || 0),
        preScore,
        exactTitle,
        yearMatched,
      });
    }

    scoredDocs.sort((a, b) => b.preScore - a.preScore);
    const shortlist = scoredDocs.slice(0, 8);
    if (!shortlist.length) return { best: null, candidates: [] };

    const minDurSec = targetYear > 0 && targetYear < 1930 ? 300 : 1500;
    const expectedSec = Number(runtime || 0) > 0 ? Number(runtime) * 60 : 0;

    const verified = (
      await Promise.all(
        shortlist.map(async (cand) => {
          try {
            const buf = await fetchUrl(`https://archive.org/metadata/${encodeURIComponent(cand.identifier)}`);
            const meta = JSON.parse(buf.toString('utf8'));
            const { videos, subtitles, totalDurationSec } = archiveExtractVideosAndSubs(cand.identifier, meta.files);
            if (!videos.length) return null;
            // Rejeita clipes/trailers curtos (quando duração conhecida é inferior ao mínimo)
            if (totalDurationSec > 0 && totalDurationSec < minDurSec) return null;
            // Para séries (type=tv), rejeita filmes únicos cuja duração é >2.2x a de um episódio curto
            if (isTv && videos.length === 1 && expectedSec > 0 && expectedSec <= 2400 && totalDurationSec > expectedSec * 2.2) {
              return null;
            }
            // Evita arquivos minúsculos (< 15 MB) que quase sempre são trailers ou intros
            const totalBytes = videos.reduce((s, v) => s + (v.size || 0), 0);
            if (totalBytes > 0 && totalBytes < 15 * 1024 * 1024 && totalDurationSec < minDurSec) return null;

            let bonus = 0;
            if (videos.some((v) => v.ext === '.mp4')) bonus += 8;
            if (totalDurationSec >= 2700) bonus += 14;
            if (expectedSec > 0 && totalDurationSec > 0) {
              const ratio = totalDurationSec / expectedSec;
              if (ratio >= 0.65 && ratio <= 1.4) bonus += 14;
            }
            if (isTv && videos.length >= 2) bonus += 25;
            else if (!isTv && videos.length === 1) bonus += 4;
            return {
              ...cand,
              source: 'archive',
              videos,
              subtitles,
              totalDurationSec: Math.round(totalDurationSec),
              score: Math.round(cand.preScore + bonus),
            };
          } catch {
            return null;
          }
        })
      )
    )
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);

    const minBestScore = targetYear > 1985 ? 90 : 75;
    const best = verified.length && verified[0].score >= minBestScore ? verified[0] : null;
    return { best, candidates: verified };
  }

  if (pathname === '/api/archive/match' && method === 'GET') {
    const title = String(urlObj.searchParams.get('title') || '').trim();
    const originalTitle = String(urlObj.searchParams.get('originalTitle') || '').trim();
    const altTitles = String(urlObj.searchParams.get('altTitles') || '').split('||').map((x) => x.trim()).filter(Boolean).slice(0, 6);
    const type = urlObj.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
    const year = String(urlObj.searchParams.get('year') || '').trim();
    const runtime = Number(urlObj.searchParams.get('runtime') || 0);
    if (!title && !originalTitle && !altTitles.length) return sendJson(res, 200, { best: null, candidates: [] });
    try {
      const result = await resolveArchiveMatch({ title, originalTitle, altTitles, type, year, runtime });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendError(res, 502, `Erro ao buscar correspondência no Archive: ${err.message}`);
    }
  }

  if (pathname === '/api/archive/search' && method === 'GET') {
    const q = String(urlObj.searchParams.get('q') || '').trim();
    const collection = String(urlObj.searchParams.get('collection') || '').trim();
    const page = Math.max(1, Math.min(50, Number(urlObj.searchParams.get('page')) || 1));
    const rows = 24;

    const parts = [
      'mediatype:(movies)',
      'NOT collection:(adult* OR erotica* OR xxx* OR porn* OR nsfw* OR stag_films)',
      'NOT subject:(porn* OR erotica OR xxx OR nsfw OR hentai)',
    ];
    if (isAdultText(q)) {
      return sendJson(res, 200, { results: [], page, totalResults: 0 });
    }
    if (collection && /^[a-zA-Z0-9_-]+$/.test(collection)) {
      parts.push(`collection:(${collection})`);
    }
    if (q) {
      const cleanQ = q.replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim();
      const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'de', 'do', 'da', 'dos', 'das', 'o', 'os', 'as', 'e', 'em', 'um', 'uma']);
      const sigTokens = cleanQ.split(' ').filter((w) => w.length >= 2 && !STOP.has(w.toLowerCase()));
      const tokenExpr = sigTokens.length ? sigTokens.join(' AND ') : cleanQ;
      if (cleanQ) {
        parts.push(`(title:("${cleanQ}")^20 OR title:(${tokenExpr})^6 OR creator:("${cleanQ}")^3 OR description:("${cleanQ}"))`);
      }
    }
    const queryStr = parts.join(' AND ');
    const sortParam = q ? '' : `&sort[]=${encodeURIComponent('downloads desc')}`;
    const apiUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(queryStr)}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=creator&fl[]=description&fl[]=downloads${sortParam}&rows=${rows}&page=${page}&output=json`;

    try {
      const buf = await fetchUrl(apiUrl);
      const data = JSON.parse(buf.toString('utf8'));
      const normQ = archiveNormTitle(q);
      const stripQ = archiveStripArticle(normQ);
      const docs = (data.response?.docs || []).map((d) => {
        const desc = Array.isArray(d.description) ? d.description.join(' ') : String(d.description || '');
        const cleanDesc = desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
        const creator = Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || '');
        return {
          source: 'archive',
          identifier: String(d.identifier || ''),
          title: String(d.title || d.identifier || ''),
          year: String(d.year || '').slice(0, 4),
          creator,
          overview: cleanDesc,
          poster: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
          pageUrl: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
          downloads: Number(d.downloads || 0),
        };
      }).filter((it) => !isAdultText(`${it.title} ${it.overview}`));
      if (stripQ) {
        docs.sort((a, b) => {
          const rankOf = (it) => {
            const nt = archiveNormTitle(it.title);
            const st = archiveStripArticle(nt);
            let sc = Math.min(8, Math.log10((it.downloads || 0) + 1) * 1.8);
            if (st === stripQ || nt === normQ) sc += 50;
            else if (nt.includes(stripQ)) sc += 30;
            if (ARCHIVE_JUNK_RE.test(it.title)) sc -= 25;
            return sc;
          };
          return rankOf(b) - rankOf(a);
        });
      }
      return sendJson(res, 200, {
        results: docs,
        page,
        totalResults: Number(data.response?.numFound || docs.length),
      });
    } catch (err) {
      return sendError(res, 502, `Erro ao buscar no Internet Archive: ${err.message}`);
    }
  }

  if (pathname === '/api/archive/item' && method === 'GET') {
    let identifier = String(urlObj.searchParams.get('id') || '').trim();
    const urlMatch = identifier.match(/archive\.org\/(?:details|embed|download)\/([^/?#]+)/i);
    if (urlMatch) identifier = decodeURIComponent(urlMatch[1]);
    if (!identifier) return sendError(res, 400, 'Informe o identificador do Internet Archive.');

    try {
      const buf = await fetchUrl(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
      const meta = JSON.parse(buf.toString('utf8'));
      const info = meta.metadata || {};
      const { videos, subtitles, totalDurationSec } = archiveExtractVideosAndSubs(identifier, meta.files);

      const rawDesc = Array.isArray(info.description) ? info.description.join('\n') : String(info.description || '');
      const cleanDesc = rawDesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const creator = Array.isArray(info.creator) ? info.creator.join(', ') : String(info.creator || '');

      return sendJson(res, 200, {
        identifier,
        title: Array.isArray(info.title) ? info.title[0] : String(info.title || identifier),
        year: String(info.year || info.date || '').slice(0, 4),
        creator,
        overview: cleanDesc,
        poster: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
        embedUrl: `https://archive.org/embed/${encodeURIComponent(identifier)}`,
        pageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
        totalDurationSec: Math.round(totalDurationSec),
        videos,
        subtitles,
      });
    } catch (err) {
      return sendError(res, 502, `Erro ao carregar item do Archive: ${err.message}`);
    }
  }

  // ---------- Links Personalizados & Repositórios (Ativo p/ criador + aprovação Admin p/ publicar a todos) ----------
  if (pathname === '/api/custom/items' && method === 'GET') {
    const q = String(urlObj.searchParams.get('q') || '').trim().toLowerCase();
    const repoFilter = Number(urlObj.searchParams.get('repoId') || 0);
    let rows = db
      .prepare("SELECT * FROM custom_items WHERE (status = 'approved' OR owner_account_id = ?) ORDER BY id DESC")
      .all(authAccount.id)
      .map((r) => ({
        id: r.id,
        source: 'custom',
        title: r.title,
        type: r.media_type === 'tv' ? 'tv' : 'movie',
        category: r.category || 'Filmes',
        year: r.year || '',
        poster: r.poster || '',
        overview: r.description || '',
        streamUrl: r.stream_url || '',
        pageUrl: r.page_url || '',
        episodes: (() => {
          try { return JSON.parse(r.episodes_json || '[]'); } catch { return []; }
        })(),
        repoId: r.repo_id || null,
        ownerAccountId: r.owner_account_id || 0,
        status: r.status || 'approved',
      }));
    if (repoFilter > 0) rows = rows.filter((r) => Number(r.repoId) === repoFilter);
    const qNorm = normalizeSearchText(q);
    const filtered = qNorm
      ? rows
          .map((r) => {
            const hay = normalizeSearchText(`${r.title} ${r.overview} ${r.category}`);
            const subHit = hay.includes(qNorm);
            const titleScore = fuzzySimilarity(qNorm, normalizeSearchText(r.title));
            const score = subHit ? Math.max(0.95, titleScore) : titleScore;
            return { r, score };
          })
          .filter((x) => x.score >= (qNorm.length <= 4 ? 0.68 : 0.6))
          .sort((a, b) => b.score - a.score)
          .map((x) => x.r)
      : rows;
    return sendJson(res, 200, filtered);
  }

  if (pathname === '/api/custom/items' && method === 'POST') {
    const b = await readBody(req);
    const title = String(b.title || '').trim();
    const rawUrl = String(b.url || b.streamUrl || b.pageUrl || '').trim();
    const rawEpisodes = Array.isArray(b.episodes) ? b.episodes : [];
    if (!title) return sendError(res, 400, 'Informe o título.');
    if (!rawUrl && !rawEpisodes.length) return sendError(res, 400, 'Informe o link do vídeo ou episódios.');

    const isDirectVideo = /\.(mp4|webm|ogv|m4v|m3u8)(\?.*)?$/i.test(rawUrl);
    const isArchiveLink = /archive\.org\/(details|embed|download)\//i.test(rawUrl);
    const streamUrl = isDirectVideo ? rawUrl : String(b.streamUrl || '');
    const pageUrl = !isDirectVideo ? rawUrl : String(b.pageUrl || (isArchiveLink ? rawUrl : ''));
    const mediaType = b.type === 'tv' || rawEpisodes.length > 1 ? 'tv' : 'movie';
    const category = String(b.category || (mediaType === 'tv' ? 'Séries' : 'Filmes'));
    const poster = String(b.poster || '').trim();
    const year = String(b.year || '').trim().slice(0, 10);
    const description = String(b.description || '').trim();
    const status = authAccount.role === 'admin' ? 'approved' : 'pending';

    const info = db
      .prepare(
        `INSERT INTO custom_items (title, media_type, category, year, poster, description, stream_url, page_url, episodes_json, owner_account_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(title, mediaType, category, year, poster, description, streamUrl, pageUrl, JSON.stringify(rawEpisodes), authAccount.id, status);

    if (status === 'pending') {
      notifyAdmins('submission', `Novo link pendente: ${title}`, `Enviado por ${authAccount.display_name || authAccount.username} para aprovação global.`);
    }

    return sendJson(res, 201, { id: Number(info.lastInsertRowid), status, ok: true });
  }

  const delCustomItemMatch = pathname.match(/^\/api\/custom\/items\/(\d+)$/);
  if (delCustomItemMatch && method === 'DELETE') {
    const id = Number(delCustomItemMatch[1]);
    const row = db.prepare('SELECT owner_account_id FROM custom_items WHERE id = ?').get(id);
    if (!row) return sendError(res, 404, 'Item não encontrado.');
    if (authAccount.role !== 'admin' && Number(row.owner_account_id) !== authAccount.id) {
      return sendError(res, 403, 'Sem permissão para remover este item.');
    }
    db.prepare('DELETE FROM custom_items WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/custom/repos' && method === 'GET') {
    const repos = db
      .prepare(
        `SELECT r.*, (SELECT COUNT(*) FROM custom_items ci WHERE ci.repo_id = r.id) AS item_count
         FROM custom_repos r
         WHERE (r.status = 'approved' OR r.owner_account_id = ?)
         ORDER BY r.id DESC`
      )
      .all(authAccount.id);
    return sendJson(res, 200, repos);
  }

  async function syncCustomRepoById(repoId) {
    const repo = db.prepare('SELECT * FROM custom_repos WHERE id = ?').get(repoId);
    if (!repo) throw new Error('Repositório não encontrado.');

    const imported = [];
    const kind = String(repo.kind || 'archive_collection');
    const url = String(repo.url || '').trim();

    if (kind === 'archive_collection') {
      const colMatch = url.match(/archive\.org\/details\/([^/?#]+)/i);
      const slug = colMatch ? colMatch[1] : url.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!slug) throw new Error('Coleção do Archive inválida.');
      const apiUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`collection:(${slug}) AND mediatype:(movies)`)}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=description&sort[]=downloads+desc&rows=60&page=1&output=json`;
      const buf = await fetchUrl(apiUrl);
      const data = JSON.parse(buf.toString('utf8'));
      for (const d of data.response?.docs || []) {
        const desc = Array.isArray(d.description) ? d.description.join(' ') : String(d.description || '');
        imported.push({
          title: String(d.title || d.identifier),
          media_type: 'movie',
          category: repo.name || 'Archive',
          year: String(d.year || '').slice(0, 4),
          poster: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
          description: desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500),
          stream_url: '',
          page_url: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
          episodes_json: '[]',
        });
      }
    } else if (kind === 'json_url') {
      const buf = await fetchUrl(url);
      const raw = JSON.parse(buf.toString('utf8'));
      const arr = Array.isArray(raw) ? raw : Array.isArray(raw.items) ? raw.items : Array.isArray(raw.results) ? raw.results : [];
      for (const it of arr.slice(0, 200)) {
        if (!it || !it.title) continue;
        const eps = Array.isArray(it.episodes) ? it.episodes : [];
        imported.push({
          title: String(it.title),
          media_type: it.type === 'tv' || eps.length > 1 ? 'tv' : 'movie',
          category: String(it.category || repo.name || 'Repositório'),
          year: String(it.year || '').slice(0, 10),
          poster: String(it.poster || it.posterUrl || it.image || ''),
          description: String(it.description || it.overview || it.synopsis || '').slice(0, 600),
          stream_url: String(it.streamUrl || it.videoUrl || it.url || ''),
          page_url: String(it.pageUrl || it.embedUrl || ''),
          episodes_json: JSON.stringify(eps),
        });
      }
    } else if (kind === 'm3u_url') {
      const buf = await fetchUrl(url);
      const lines = buf.toString('utf8').replace(/\r/g, '').split('\n');
      let pending = null;
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('#EXTINF')) {
          const logo = (line.match(/tvg-logo="([^"]+)"/i) || [])[1] || '';
          const group = (line.match(/group-title="([^"]+)"/i) || [])[1] || repo.name || 'Playlist';
          const commaIdx = line.lastIndexOf(',');
          const name = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : 'Vídeo';
          pending = { title: name, poster: logo, category: group };
        } else if (!line.startsWith('#') && /^https?:\/\//i.test(line)) {
          const item = pending || { title: path.basename(line.split('?')[0]), poster: '', category: repo.name || 'Playlist' };
          imported.push({
            title: item.title,
            media_type: 'movie',
            category: item.category,
            year: '',
            poster: item.poster,
            description: `Importado de ${repo.name}`,
            stream_url: line,
            page_url: '',
            episodes_json: '[]',
          });
          pending = null;
          if (imported.length >= 200) break;
        }
      }
    }

    db.prepare('DELETE FROM custom_items WHERE repo_id = ?').run(repoId);
    const ins = db.prepare(
      `INSERT INTO custom_items (title, media_type, category, year, poster, description, stream_url, page_url, episodes_json, repo_id, owner_account_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const it of imported) {
      ins.run(
        it.title,
        it.media_type,
        it.category,
        it.year,
        it.poster,
        it.description,
        it.stream_url,
        it.page_url,
        it.episodes_json,
        repoId,
        repo.owner_account_id || 0,
        repo.status || 'approved'
      );
    }
    db.prepare("UPDATE custom_repos SET last_synced_at = datetime('now') WHERE id = ?").run(repoId);
    return imported.length;
  }

  if (pathname === '/api/custom/repos' && method === 'POST') {
    const b = await readBody(req);
    const name = String(b.name || '').trim();
    const url = String(b.url || '').trim();
    const kind = ['archive_collection', 'json_url', 'm3u_url'].includes(b.kind) ? b.kind : 'archive_collection';
    if (!name || !url) return sendError(res, 400, 'Informe o nome e o link/coleção do repositório.');
    const status = authAccount.role === 'admin' ? 'approved' : 'pending';
    const info = db
      .prepare('INSERT INTO custom_repos (name, kind, url, owner_account_id, status) VALUES (?, ?, ?, ?, ?)')
      .run(name, kind, url, authAccount.id, status);
    const repoId = Number(info.lastInsertRowid);
    if (status === 'pending') {
      notifyAdmins('submission', `Novo repositório pendente: ${name}`, `Enviado por ${authAccount.display_name || authAccount.username} para aprovação global.`);
    }
    try {
      const count = await syncCustomRepoById(repoId);
      return sendJson(res, 201, { id: repoId, imported: count, status, ok: true });
    } catch (err) {
      return sendJson(res, 201, { id: repoId, imported: 0, status, warning: err.message, ok: true });
    }
  }

  const syncRepoMatch = pathname.match(/^\/api\/custom\/repos\/(\d+)\/sync$/);
  if (syncRepoMatch && method === 'POST') {
    try {
      const count = await syncCustomRepoById(Number(syncRepoMatch[1]));
      return sendJson(res, 200, { ok: true, imported: count });
    } catch (err) {
      return sendError(res, 502, err.message);
    }
  }

  const delRepoMatch = pathname.match(/^\/api\/custom\/repos\/(\d+)$/);
  if (delRepoMatch && method === 'DELETE') {
    db.prepare('DELETE FROM custom_repos WHERE id = ?').run(Number(delRepoMatch[1]));
    return sendJson(res, 200, { ok: true });
  }

  // Watchlist (Minha Lista)
  if (pathname === '/api/online/watchlist' && method === 'GET') {
    const profileId = getProfileId(req);
    const rows = db
      .prepare(
        `SELECT tmdb_id AS tmdbId, media_type AS type, title, year, poster, backdrop, overview, rating
         FROM online_watchlist WHERE profile_id = ? ORDER BY created_at DESC`
      )
      .all(profileId);
    return sendJson(res, 200, rows);
  }

  if (pathname === '/api/online/watchlist/toggle' && method === 'POST') {
    const profileId = getProfileId(req);
    const b = await readBody(req);
    const tmdbId = Number(b.tmdbId || 0);
    const type = b.type === 'tv' ? 'tv' : 'movie';
    if (!tmdbId) return sendError(res, 400, 'tmdbId obrigatório.');
    const existing = db
      .prepare('SELECT 1 FROM online_watchlist WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?')
      .get(profileId, type, tmdbId);
    if (existing) {
      db.prepare('DELETE FROM online_watchlist WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?').run(profileId, type, tmdbId);
      return sendJson(res, 200, { inList: false });
    }
    db.prepare(
      `INSERT INTO online_watchlist (profile_id, tmdb_id, media_type, title, year, poster, backdrop, overview, rating)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      profileId,
      tmdbId,
      type,
      String(b.title || ''),
      String(b.year || ''),
      String(b.poster || ''),
      String(b.backdrop || ''),
      String(b.overview || ''),
      Number(b.rating || 0)
    );
    return sendJson(res, 200, { inList: true });
  }

  // Watch History (Assistidos Recentemente + Posição exata de retomada)
  if (pathname === '/api/online/history' && method === 'GET') {
    const profileId = getProfileId(req);
    const rows = db
      .prepare(
        `SELECT tmdb_id AS tmdbId, media_type AS type, title, year, poster, backdrop, overview, rating,
                season, episode, server_id AS serverId, position_sec AS positionSec, duration_sec AS durationSec,
                watched, updated_at AS updatedAt
         FROM online_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 20`
      )
      .all(profileId);
    return sendJson(res, 200, rows);
  }

  if (pathname === '/api/online/progress' && method === 'GET') {
    const rows = db
      .prepare('SELECT tmdb_id AS tmdbId, media_type AS type, season, episode, position_sec AS positionSec, duration_sec AS durationSec, updated_at FROM online_episode_progress WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 400')
      .all(getProfileId(req));
    return sendJson(res, 200, rows);
  }

  if (pathname === '/api/online/progress' && method === 'POST') {
    const profileId = getProfileId(req);
    const b = await readBody(req);
    const tmdbId = Number(b.tmdbId || 0);
    if (!tmdbId) return sendError(res, 400, 'tmdbId obrigatório.');
    db.prepare(
      `INSERT INTO online_episode_progress (profile_id, tmdb_id, media_type, season, episode, position_sec, duration_sec, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(profile_id, media_type, tmdb_id, season, episode) DO UPDATE SET
         position_sec = excluded.position_sec,
         duration_sec = excluded.duration_sec,
         updated_at = datetime('now')`
    ).run(
      profileId,
      tmdbId,
      b.type === 'tv' ? 'tv' : 'movie',
      Math.max(1, Number(b.season || 1)),
      Math.max(1, Number(b.episode || 1)),
      Math.max(0, Number(b.positionSec || 0)),
      Math.max(0, Number(b.durationSec || 0))
    );
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/online/history' && method === 'POST') {
    const profileId = getProfileId(req);
    const b = await readBody(req);
    const tmdbId = Number(b.tmdbId || 0);
    const type = b.type === 'tv' ? 'tv' : 'movie';
    if (!tmdbId) return sendError(res, 400, 'tmdbId obrigatório.');
    db.prepare(
      `INSERT INTO online_history (profile_id, tmdb_id, media_type, title, year, poster, backdrop, overview, rating, season, episode, server_id, position_sec, duration_sec, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(profile_id, media_type, tmdb_id) DO UPDATE SET
         title = excluded.title,
         year = excluded.year,
         poster = excluded.poster,
         backdrop = excluded.backdrop,
         overview = excluded.overview,
         rating = excluded.rating,
         season = excluded.season,
         episode = excluded.episode,
         server_id = excluded.server_id,
         position_sec = excluded.position_sec,
         duration_sec = excluded.duration_sec,
         updated_at = datetime('now')`
    ).run(
      profileId,
      tmdbId,
      type,
      String(b.title || ''),
      String(b.year || ''),
      String(b.poster || ''),
      String(b.backdrop || ''),
      String(b.overview || ''),
      Number(b.rating || 0),
      Math.max(1, Number(b.season || 1)),
      Math.max(1, Number(b.episode || 1)),
      String(b.serverId || 'vidsrc'),
      Math.max(0, Number(b.positionSec || 0)),
      Math.max(0, Number(b.durationSec || 0))
    );
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/online/history/progress' && method === 'POST') {
    const profileId = getProfileId(req);
    const b = await readBody(req);
    const tmdbId = Number(b.tmdbId || 0);
    const type = b.type === 'tv' ? 'tv' : 'movie';
    const pos = Math.max(0, Number(b.positionSec || 0));
    const dur = Math.max(0, Number(b.durationSec || 0));
    const watched = dur > 60 && pos / dur >= 0.9 ? 1 : 0;
    if (!tmdbId) return sendError(res, 400, 'tmdbId obrigatório.');
    db.prepare(
      `UPDATE online_history SET position_sec = ?, duration_sec = ?, watched = CASE WHEN ? = 1 THEN 1 ELSE watched END, updated_at = datetime('now')
       WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?`
    ).run(pos, dur, watched, profileId, type, tmdbId);
    return sendJson(res, 200, { ok: true });
  }

  const delHistMatch = pathname.match(/^\/api\/online\/history\/(movie|tv)\/(\d+)$/);
  if (delHistMatch && method === 'DELETE') {
    const profileId = getProfileId(req);
    db.prepare('DELETE FROM online_history WHERE profile_id = ? AND media_type = ? AND tmdb_id = ?').run(
      profileId,
      delHistMatch[1],
      Number(delHistMatch[2])
    );
    return sendJson(res, 200, { ok: true });
  }

  // ---------- Flags por perfil: Ocultar título / Marcar como já visto ----------
  if (pathname === '/api/online/flags' && method === 'GET') {
    const profileId = getProfileId(req);
    const rows = db
      .prepare('SELECT tmdb_id AS tmdbId, media_type AS type, flag, title, poster FROM profile_title_flags WHERE profile_id = ? ORDER BY created_at DESC')
      .all(profileId);
    return sendJson(res, 200, {
      hidden: rows.filter((r) => r.flag === 'hidden'),
      watched: rows.filter((r) => r.flag === 'watched'),
    });
  }

  if (pathname === '/api/online/flags/toggle' && method === 'POST') {
    const profileId = getProfileId(req);
    const b = await readBody(req);
    const tmdbId = Number(b.tmdbId || 0);
    const type = b.type === 'tv' ? 'tv' : 'movie';
    const flag = b.flag === 'watched' ? 'watched' : 'hidden';
    if (!tmdbId) return sendError(res, 400, 'tmdbId obrigatório.');
    const existing = db
      .prepare('SELECT 1 FROM profile_title_flags WHERE profile_id = ? AND media_type = ? AND tmdb_id = ? AND flag = ?')
      .get(profileId, type, tmdbId, flag);
    if (existing) {
      db.prepare('DELETE FROM profile_title_flags WHERE profile_id = ? AND media_type = ? AND tmdb_id = ? AND flag = ?').run(
        profileId,
        type,
        tmdbId,
        flag
      );
      return sendJson(res, 200, { active: false, flag });
    }
    db.prepare(
      'INSERT INTO profile_title_flags (profile_id, tmdb_id, media_type, flag, title, poster) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(profileId, tmdbId, type, flag, String(b.title || ''), String(b.poster || ''));
    return sendJson(res, 200, { active: true, flag });
  }

  // ---------- Recomendações Inteligentes Multi-Semente (avaliações + favoritos + histórico + lista) ----------
  if (pathname === '/api/online/recommendations' && method === 'GET') {
    const profile = getProfileRow(req);
    if (!getTmdbKey()) return sendJson(res, 200, { reason: '', results: [], shelves: [] });

    const isKids = Boolean(profile.is_kids);
    const hiddenSet = new Set(
      db.prepare("SELECT media_type || ':' || tmdb_id AS k FROM profile_title_flags WHERE profile_id = ? AND flag = 'hidden'").all(profile.id).map((r) => r.k)
    );
    const watchedSet = new Set(
      db.prepare("SELECT media_type || ':' || tmdb_id AS k FROM profile_title_flags WHERE profile_id = ? AND flag = 'watched'").all(profile.id).map((r) => r.k)
    );
    const histRows = db.prepare('SELECT tmdb_id, media_type, title, updated_at FROM online_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 20').all(profile.id);
    const favRows = db.prepare('SELECT tmdb_id, media_type, title, created_at FROM favorites WHERE profile_id = ? ORDER BY created_at DESC LIMIT 12').all(profile.id);
    const ratingRows = db.prepare('SELECT tmdb_id, media_type, score, updated_at FROM user_ratings WHERE profile_id = ? ORDER BY score DESC, updated_at DESC LIMIT 20').all(profile.id);
    const watchRows = db.prepare('SELECT tmdb_id, media_type, title, created_at FROM online_watchlist WHERE profile_id = ? ORDER BY created_at DESC LIMIT 10').all(profile.id);
    const epProgRows = (() => {
      try {
        return db.prepare('SELECT tmdb_id, COUNT(*) AS done_cnt FROM online_episode_progress WHERE profile_id = ? AND completed = 1 GROUP BY tmdb_id').all(profile.id);
      } catch {
        return [];
      }
    })();
    const completedEpMap = new Map(epProgRows.map((r) => [Number(r.tmdb_id), Number(r.done_cnt || 0)]));

    const lowRatedSet = new Set(ratingRows.filter((r) => Number(r.score) > 0 && Number(r.score) <= 2.0).map((r) => `${r.media_type}:${r.tmdb_id}`));
    const historySet = new Set(histRows.map((r) => `${r.media_type}:${r.tmdb_id}`));
    const titleLookup = new Map();
    [...histRows, ...favRows, ...watchRows].forEach((r) => {
      if (r.title) titleLookup.set(`${r.media_type}:${r.tmdb_id}`, r.title);
    });

    const daysAgo = (iso) => {
      const t = Date.parse(String(iso || '').replace(' ', 'T') + (String(iso || '').endsWith('Z') ? '' : 'Z'));
      if (!Number.isFinite(t)) return 14;
      return Math.max(0, (Date.now() - t) / 86400000);
    };

    const seedMap = new Map();
    const addSeed = (mediaType, tmdbId, weight, sourceTag, title = '') => {
      const id = Number(tmdbId);
      if (!id) return;
      const mt = mediaType === 'tv' ? 'tv' : 'movie';
      const k = `${mt}:${id}`;
      if (lowRatedSet.has(k) || hiddenSet.has(k)) return;
      const label = title || titleLookup.get(k) || '';
      const cur = seedMap.get(k);
      if (cur) {
        cur.weight = Math.max(cur.weight, weight) + Math.min(cur.weight, weight) * 0.35;
        if (!cur.title && label) cur.title = label;
        if (sourceTag === 'rating' || (sourceTag === 'fav' && cur.sourceTag !== 'rating')) cur.sourceTag = sourceTag;
      } else {
        seedMap.set(k, { key: k, type: mt, tmdbId: id, weight, sourceTag, title: label });
      }
    };

    ratingRows.forEach((r) => {
      const s = Number(r.score || 0);
      if (s >= 4.0) addSeed(r.media_type, r.tmdb_id, s >= 4.5 ? 3.8 : 3.0, 'rating');
    });
    favRows.forEach((r) => addSeed(r.media_type, r.tmdb_id, 3.2, 'fav', r.title));
    histRows.slice(0, 8).forEach((r) => {
      const decay = 1 / (1 + daysAgo(r.updated_at) / 28);
      const compBoost = Math.min(0.8, (completedEpMap.get(Number(r.tmdb_id)) || 0) * 0.15);
      addSeed(r.media_type, r.tmdb_id, 2.0 * decay + compBoost, 'history', r.title);
    });
    watchRows.slice(0, 6).forEach((r) => addSeed(r.media_type, r.tmdb_id, 1.2, 'watchlist', r.title));

    const seeds = [...seedMap.values()].sort((a, b) => b.weight - a.weight).slice(0, 6);
    if (!seeds.length) return sendJson(res, 200, { reason: '', results: [], shelves: [] });

    const seedKeys = new Set(seeds.map((s) => s.key));
    const excludeKeys = new Set([...hiddenSet, ...watchedSet, ...historySet, ...lowRatedSet, ...seedKeys]);
    const isAllowed = (r, mType) => {
      if (!r || !r.id || r.adult) return false;
      if (!r.poster_path && !r.backdrop_path) return false;
      const k = `${mType}:${r.id}`;
      if (excludeKeys.has(k)) return false;
      if (isAdultText(`${r.title || r.name || ''} ${r.original_title || r.original_name || ''}`)) return false;
      if (isKids && (r.genre_ids || []).some((gid) => [27, 80, 53].includes(Number(gid)))) return false;
      return true;
    };

    try {
      const fetches = await Promise.all(
        seeds.map((s) =>
          fetchTmdbJson(`${s.type}/${s.tmdbId}/recommendations?page=1`)
            .then((d) => ({ seed: s, list: d.results || [] }))
            .catch(() => ({ seed: s, list: [] }))
        )
      );

      // Perfil implícito de afinidade (gêneros + idioma) aprendido das recomendações das sementes
      const genreCounts = new Map();
      const langCounts = new Map();
      for (const { seed, list } of fetches) {
        for (const r of list.slice(0, 10)) {
          (r.genre_ids || []).forEach((g) => genreCounts.set(Number(g), (genreCounts.get(Number(g)) || 0) + seed.weight));
          const lg = String(r.original_language || '').toLowerCase();
          if (lg) langCounts.set(lg, (langCounts.get(lg) || 0) + seed.weight);
        }
      }
      const topGenres = new Set([...genreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]));
      const topLang = [...langCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
      const thisYear = new Date().getFullYear();

      const candMap = new Map();
      for (const { seed, list } of fetches) {
        list.forEach((r, idx) => {
          const mType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : seed.type;
          if (!isAllowed(r, mType)) return;
          const k = `${mType}:${r.id}`;
          const posFactor = Math.max(0.4, 1 - idx * 0.03);
          const contrib = seed.weight * posFactor;
          const cur = candMap.get(k);
          if (cur) {
            cur.seedScore += contrib;
            cur.hits += 1;
          } else {
            const gMatch = (r.genre_ids || []).filter((g) => topGenres.has(Number(g))).length;
            const lMatch = topLang && String(r.original_language || '').toLowerCase() === topLang ? 0.45 : 0;
            const yr = Number(String(r.release_date || r.first_air_date || '').slice(0, 4)) || 0;
            const recBonus = yr >= thisYear - 5 ? 0.25 : 0;
            const qual = (Number(r.vote_average || 0) / 10) * Math.min(2.2, Math.log10((Number(r.vote_count || 0) || 1) + 1) * 0.65);
            candMap.set(k, {
              key: k,
              item: mapTmdbItem(r, mType),
              seedScore: contrib,
              hits: 1,
              baseBonus: gMatch * 0.45 + lMatch + recBonus + qual,
              prefix: String(r.title || r.name || '').toLowerCase().replace(/[:\-–—(].*$/, '').trim().slice(0, 14),
            });
          }
        });
      }

      // Diversidade: evita mais de 2 títulos da mesma franquia/prefixo
      const sorted = [...candMap.values()].sort((a, b) => (b.seedScore + b.baseBonus + (b.hits - 1) * 1.4) - (a.seedScore + a.baseBonus + (a.hits - 1) * 1.4));
      const prefixCount = new Map();
      const mainResults = [];
      const mainKeys = new Set();
      for (const c of sorted) {
        if (mainResults.length >= 18) break;
        const p = c.prefix || c.key;
        if (p.length >= 4 && (prefixCount.get(p) || 0) >= 2) continue;
        prefixCount.set(p, (prefixCount.get(p) || 0) + 1);
        mainResults.push(c.item);
        mainKeys.add(c.key);
      }

      const mainReason = seeds.length > 1
        ? `Baseado em ${seeds.length} títulos do seu perfil`
        : seeds[0].title ? `Porque você assistiu "${seeds[0].title}"` : 'Baseado no seu histórico';

      const shelves = [];
      if (mainResults.length) {
        shelves.push({ title: 'Recomendado para você', reason: mainReason, results: mainResults });
      }

      // Fileiras extras transparentes por semente (sem repetir itens da fileira principal)
      const shelfLabel = (s) =>
        s.sourceTag === 'rating' ? `Porque você avaliou bem "${s.title}"`
          : s.sourceTag === 'fav' ? `Porque você favoritou "${s.title}"`
            : s.sourceTag === 'watchlist' ? `Na vibe de "${s.title}" (Minha Lista)`
              : `Porque você assistiu "${s.title}"`;
      for (const { seed, list } of fetches) {
        if (shelves.length >= 3) break;
        if (!seed.title) continue;
        const shelfItems = [];
        for (const r of list) {
          const mType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : seed.type;
          const k = `${mType}:${r.id}`;
          if (!isAllowed(r, mType) || mainKeys.has(k)) continue;
          shelfItems.push(mapTmdbItem(r, mType));
          mainKeys.add(k);
          if (shelfItems.length >= 14) break;
        }
        if (shelfItems.length >= 5) {
          shelves.push({ title: shelfLabel(seed), reason: '', results: shelfItems });
        }
      }

      return sendJson(res, 200, { reason: mainReason, results: mainResults, shelves });
    } catch {
      return sendJson(res, 200, { reason: '', results: [], shelves: [] });
    }
  }

  // ---------- Downloads Offline (Internet Archive e links diretos .mp4/.webm/.ogv) ----------
  if (pathname === '/api/downloads' && method === 'GET') {
    const rows = db.prepare('SELECT * FROM offline_downloads ORDER BY id DESC').all();
    const mapped = rows.map((r) => ({
      ...r,
      localUrl: `/media/downloads/${encodeURIComponent(r.file_name)}`,
      exists: fs.existsSync(path.join(DOWNLOADS_DIR, r.file_name)),
    }));
    return sendJson(res, 200, mapped);
  }

  if (pathname === '/api/downloads' && method === 'POST') {
    const b = await readBody(req);
    const title = String(b.title || 'video').trim();
    const sourceUrl = String(b.url || '').trim();
    if (!/^https?:\/\//i.test(sourceUrl)) return sendError(res, 400, 'URL de vídeo inválida para download.');

    const ext = path.extname(sourceUrl.split('?')[0]).toLowerCase();
    const safeExt = ['.mp4', '.webm', '.m4v', '.ogv'].includes(ext) ? ext : '.mp4';
    const fileName = `${sanitizeFileName(title)}_${Date.now()}${safeExt}`;
    const destPath = path.join(DOWNLOADS_DIR, fileName);

    const info = db
      .prepare(
        `INSERT INTO offline_downloads (title, media_type, year, poster, overview, source_url, file_name, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'downloading')`
      )
      .run(
        title,
        b.type === 'tv' ? 'tv' : 'movie',
        String(b.year || ''),
        String(b.poster || ''),
        String(b.overview || ''),
        sourceUrl,
        fileName
      );
    const dlId = Number(info.lastInsertRowid);

    const runBgDownload = (url, redirects = 0) => {
      if (redirects > 5) {
        db.prepare("UPDATE offline_downloads SET status = 'error', error = 'Muitos redirecionamentos' WHERE id = ?").run(dlId);
        return;
      }
      const client = url.startsWith('https:') ? https : http;
      const request = client.get(url, { headers: { 'User-Agent': 'Plasma/2.0' } }, (response) => {
        if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
          const next = new URL(response.headers.location, url).href;
          response.resume();
          return runBgDownload(next, redirects + 1);
        }
        if (response.statusCode !== 200) {
          response.resume();
          db.prepare("UPDATE offline_downloads SET status = 'error', error = ? WHERE id = ?").run(`HTTP ${response.statusCode}`, dlId);
          return;
        }
        const total = Number(response.headers['content-length'] || 0);
        db.prepare('UPDATE offline_downloads SET file_size = ? WHERE id = ?').run(total, dlId);

        const ws = fs.createWriteStream(destPath);
        let received = 0;
        let lastDbUpdate = 0;
        response.on('data', (chunk) => {
          received += chunk.length;
          const now = Date.now();
          if (now - lastDbUpdate > 600) {
            lastDbUpdate = now;
            db.prepare('UPDATE offline_downloads SET downloaded_bytes = ? WHERE id = ?').run(received, dlId);
          }
        });
        response.pipe(ws);
        ws.on('finish', () => {
          ws.close();
          db.prepare("UPDATE offline_downloads SET status = 'ready', downloaded_bytes = ?, file_size = CASE WHEN file_size = 0 THEN ? ELSE file_size END WHERE id = ?").run(
            received,
            received,
            dlId
          );
          activeFileDownloads.delete(dlId);
        });
        ws.on('error', (err) => {
          try { fs.unlinkSync(destPath); } catch {}
          db.prepare("UPDATE offline_downloads SET status = 'error', error = ? WHERE id = ?").run(String(err.message || err), dlId);
          activeFileDownloads.delete(dlId);
        });
      });
      request.on('error', (err) => {
        try { fs.unlinkSync(destPath); } catch {}
        db.prepare("UPDATE offline_downloads SET status = 'error', error = ? WHERE id = ?").run(String(err.message || err), dlId);
        activeFileDownloads.delete(dlId);
      });
      activeFileDownloads.set(dlId, request);
    };

    runBgDownload(sourceUrl);
    return sendJson(res, 201, { ok: true, id: dlId, fileName });
  }

  const delDlMatch = pathname.match(/^\/api\/downloads\/(\d+)$/);
  if (delDlMatch && method === 'DELETE') {
    const id = Number(delDlMatch[1]);
    const reqHandle = activeFileDownloads.get(id);
    if (reqHandle) {
      try { reqHandle.destroy(); } catch {}
      activeFileDownloads.delete(id);
    }
    const row = db.prepare('SELECT file_name FROM offline_downloads WHERE id = ?').get(id);
    if (row) {
      const fp = path.join(DOWNLOADS_DIR, row.file_name);
      if (fs.existsSync(fp)) {
        try { fs.unlinkSync(fp); } catch {}
      }
      db.prepare('DELETE FROM offline_downloads WHERE id = ?').run(id);
    }
    return sendJson(res, 200, { ok: true });
  }

  return sendError(res, 404, 'Rota da API não encontrada.');
}

function serveStaticFile(res, baseDir, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(baseDir, safePath);
  const resolvedBase = path.resolve(baseDir);
  const resolvedFull = path.resolve(fullPath);
  if (resolvedFull !== resolvedBase && !resolvedFull.startsWith(resolvedBase + path.sep)) {
    return false;
  }
  if (!fs.existsSync(resolvedFull) || !fs.statSync(resolvedFull).isFile()) {
    return false;
  }
  const ext = path.extname(resolvedFull).toLowerCase();
  const noCacheExts = new Set(['.html', '.css', '.js', '.json']);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': noCacheExts.has(ext) ? 'no-store, must-revalidate' : 'public, max-age=3600',
  });
  fs.createReadStream(resolvedFull).pipe(res);
  return true;
}

function createHttpServer() {
  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = urlObj.pathname;

      if (pathname.startsWith('/api/')) {
        return await handleApi(req, res, urlObj);
      }

      if (pathname.startsWith('/media/downloads/')) {
        const fileName = decodeURIComponent(pathname.slice('/media/downloads/'.length));
        const safeName = path.basename(fileName);
        const fullPath = path.join(DOWNLOADS_DIR, safeName);
        if (!fs.existsSync(fullPath)) return sendError(res, 404, 'Arquivo offline não encontrado.');
        const stat = fs.statSync(fullPath);
        const ext = path.extname(fullPath).toLowerCase();
        const mime = ext === '.webm' ? 'video/webm' : ext === '.ogv' ? 'video/ogg' : 'video/mp4';
        const range = req.headers.range;
        if (range) {
          const parts = range.replace(/bytes=/, '').split('-');
          const start = parseInt(parts[0], 10);
          const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
          const chunkSize = end - start + 1;
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize,
            'Content-Type': mime,
          });
          fs.createReadStream(fullPath, { start, end }).pipe(res);
        } else {
          res.writeHead(200, { 'Content-Length': stat.size, 'Accept-Ranges': 'bytes', 'Content-Type': mime });
          fs.createReadStream(fullPath).pipe(res);
        }
        return;
      }

      const reqFile = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (serveStaticFile(res, PUBLIC_DIR, reqFile)) return;
      serveStaticFile(res, PUBLIC_DIR, 'index.html');
    } catch (err) {
      console.error('[Plasma]', err);
      if (!res.headersSent) sendError(res, 500, err.message || 'Erro interno do servidor.');
    }
  });
}

function startServer({ port = DEFAULT_PORT, host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const server = createHttpServer();

    const listenOn = (tryPort) => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && tryPort !== 0) {
          listenOn(0);
        } else {
          reject(err);
        }
      });
      server.listen(tryPort, host, () => {
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : tryPort;
        const url = `http://${host}:${actualPort}`;
        resolve({
          server,
          port: actualPort,
          url,
          close: () =>
            new Promise((r) => {
              try {
                server.close(() => r());
              } catch {
                r();
              }
            }),
        });
      });
    };

    listenOn(port);
  });
}

module.exports = { startServer };

if (require.main === module) {
  startServer({ port: DEFAULT_PORT, host: '127.0.0.1' })
    .then(({ url }) => {
      console.log(`🎬 Plasma Online iniciado em ${url}`);
    })
    .catch((err) => {
      console.error('Erro ao iniciar Plasma:', err);
      process.exit(1);
    });
}
