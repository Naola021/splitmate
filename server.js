/**
 * SplitMate Local Development & Live Sync Server
 *
 * Uses shared `lib/engine.js` so local SSE behavior matches Vercel + Supabase (`api/*.js`) 1:1.
 * Default: binds to 127.0.0.1:3000. For LAN Wi-Fi phones, run:
 *   $env:HOST="0.0.0.0"; npm start
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { buildSeedState, DEMO_PASSWORD_PLAIN, SCHEMA_VERSION } from './js/seed.js';
import { applyAction, hashPasswordServer, sanitizeState, uid } from './lib/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.join(__dirname, '.data');
const DB_PATH = path.join(DATA_DIR, 'splitmate-db.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const ALLOWED_ROOT_FILES = new Set(['/index.html', '/styles.css', '/favicon.svg']);
const ALLOWED_PREFIXES = ['/js/', '/assets/'];

let db = null;
/** @type {Set<{ res: http.ServerResponse, id: string, userId: string | null }>} */
const sseClients = new Set();

function saveDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_PATH);
}

function loadDb() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.groups)) {
        if (!Array.isArray(parsed.notifications)) parsed.notifications = [];
        if (typeof parsed.revision !== 'number') parsed.revision = 1;
        parsed.version = SCHEMA_VERSION;
        db = parsed;
        return;
      }
    }
  } catch (err) {
    console.warn('Could not load existing DB, seeding fresh data:', err.message);
  }
  db = buildSeedState(hashPasswordServer(DEMO_PASSWORD_PLAIN));
  saveDb();
}

function broadcastEvent(eventName, payload) {
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.res.write(msg);
    } catch {
      sseClients.delete(client);
    }
  }
}

function broadcastPresence() {
  broadcastEvent('presence', {
    connectedDevices: sseClients.size,
    revision: db.revision,
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try { resolve(JSON.parse(body)); } catch { reject(new Error('Invalid JSON payload')); }
    });
    req.on('error', reject);
  });
}

function resolveSafePath(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  if (clean === '/' || clean === '') return path.join(__dirname, 'index.html');
  const isAllowed = ALLOWED_ROOT_FILES.has(clean) || ALLOWED_PREFIXES.some((p) => clean.startsWith(p));
  if (!isAllowed) {
    if (!path.extname(clean)) return path.join(__dirname, 'index.html');
    return null;
  }
  const resolved = path.normalize(path.join(__dirname, clean));
  if (!resolved.startsWith(__dirname + path.sep)) return null;
  return resolved;
}

loadDb();

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      mode: 'server-sse',
      revision: db.revision,
      connectedDevices: sseClients.size,
    });
    return;
  }

  if (pathname === '/api/state' && req.method === 'GET') {
    const since = Number(reqUrl.searchParams.get('since') || 0);
    if (since > 0 && since === db.revision) {
      sendJson(res, 200, { ok: true, mode: 'server-sse', unchanged: true, revision: db.revision });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      mode: 'server-sse',
      connectedDevices: sseClients.size,
      state: sanitizeState(db),
    });
    return;
  }

  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const client = { res, id: uid('dev'), userId: reqUrl.searchParams.get('userId') || null };
    sseClients.add(client);

    res.write(`event: connected\ndata: ${JSON.stringify({
      clientId: client.id,
      revision: db.revision,
      connectedDevices: sseClients.size,
    })}\n\n`);
    broadcastPresence();

    const heartbeat = setInterval(() => {
      try { res.write(`: heartbeat ${Date.now()}\n\n`); } catch { clearInterval(heartbeat); sseClients.delete(client); }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(client);
      broadcastPresence();
    });
    return;
  }

  if (pathname === '/api/action' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const { result, newNotifications, mutated, reset } = applyAction(db, body.action, body.payload || {}, body.actorId || null);

      if (reset) {
        db = buildSeedState(hashPasswordServer(DEMO_PASSWORD_PLAIN));
      }
      if (mutated || reset) {
        db.revision = (db.revision || 0) + 1;
        saveDb();
        broadcastEvent('sync', {
          revision: db.revision,
          action: body.action,
          actorId: body.actorId || null,
          connectedDevices: sseClients.size,
          notifications: newNotifications,
          state: sanitizeState(db),
        });
      }

      sendJson(res, 200, {
        ok: true,
        mode: 'server-sse',
        result,
        state: (mutated || reset) ? sanitizeState(db) : undefined,
        connectedDevices: sseClients.size,
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message || 'Action failed.' });
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let filePath;
  try { filePath = resolveSafePath(pathname); } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });

    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`SplitMate Live Sync server running at http://${HOST}:${PORT}`);
  if (HOST === '0.0.0.0') {
    const nets = os.networkInterfaces();
    for (const addrs of Object.values(nets)) {
      for (const addr of addrs || []) {
        if (addr.family === 'IPv4' && !addr.internal) {
          console.log(`  Open on other devices (same Wi-Fi): http://${addr.address}:${PORT}`);
        }
      }
    }
  } else {
    console.log('  Tip: For phones on same Wi-Fi, run with HOST=0.0.0.0');
  }
});
