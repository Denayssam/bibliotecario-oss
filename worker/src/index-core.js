// The Worker of the public edition (wrangler.toml at the root of the public repo): the MCP door and the few calls the core web
// makes. No AI, no mail, no bots: those live in index.js, the Worker of the full edition. Same rules as there: only the team
// (members/, read with the caller's own Firebase session) gets in, and Firestore rules stay the real gate. GET /health answers
// without a session, so an uptime check or the setup can see the Worker is up.
import './lang.js'; // first: the English dictionary before any label is read
import { AuthError } from './auth.js';
import { memberFromToken, refreshTeam } from './members.js';
import { handleDoor } from './mcp.js';
import { activityRoutes } from './activity.js';
import { doorRoutes } from './door-log.js';
import { claimRoutes } from './claims.js';
import { backupReady, runBackup } from './backup-r2.js';

const LOG = '[bibliotecario]';

// The D1 tables this Worker uses, created on first use (the same statements as schema.sql): no manual migration step.
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS activity (day TEXT NOT NULL, person TEXT NOT NULL, action TEXT NOT NULL, count INTEGER NOT NULL, last_at TEXT NOT NULL, PRIMARY KEY (day, person, action))',
  'CREATE TABLE IF NOT EXISTS door_calls (id INTEGER PRIMARY KEY, at TEXT NOT NULL, person TEXT NOT NULL, conn TEXT NOT NULL, client TEXT, tool TEXT NOT NULL, target TEXT, result TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS door_calls_at ON door_calls (at)',
  'CREATE INDEX IF NOT EXISTS door_calls_conn ON door_calls (conn, at)',
  'CREATE TABLE IF NOT EXISTS claims (item TEXT PRIMARY KEY, code TEXT NOT NULL, person TEXT NOT NULL, agent TEXT NOT NULL, until TEXT NOT NULL)',
];
let schemaReady = null;
export const ensureSchema = (env) => (schemaReady ||= env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((err) => { schemaReady = null; throw err; }));

class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

/** The web's origin (WEB_ORIGIN) and its Firebase Hosting twins may call this Worker from the browser. */
function cors(env, request) {
  const origin = request.headers.get('Origin') || '';
  const web = String(env.WEB_ORIGIN || '');
  const project = String(env.FIREBASE_PROJECT_ID || '');
  const allowed = [web, `https://${project}.web.app`, `https://${project}.firebaseapp.com`].filter(Boolean);
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || '',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const json = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

/** POST routes the web calls with the person's session: (env, body, user, token) -> answer. */
const routes = {
  ...activityRoutes, ...claimRoutes, ...doorRoutes(HttpError),
  // Equipo changed: read the list again now (an invitation is told by the person who invited: no mail here).
  '/team/changed': async (env, _body, _user, token) => { await refreshTeam(env, token); return { queued: false }; },
  // The full edition sends these by Telegram or mail; the public edition has neither, so they are answered and do nothing.
  '/bug/notify': async () => ({ ok: true }),
  '/task/notify': async () => ({ queued: false }),
};

export default {
  // The optional R2 backup (worker/src/backup-r2.js): runs on the cron of wrangler.toml, and only with its bucket and its secret.
  // A failed backup is thrown again, so the Worker's Cron events show it as an error.
  async scheduled(_controller, env) {
    if (!backupReady(env)) { console.log(LOG, 'backup_skipped', { bucket: Boolean(env.BACKUPS), secret: Boolean(env.FIREBASE_SERVICE_ACCOUNT) }); return; }
    try { console.log(LOG, 'backup_ok', await runBackup(env)); } catch (err) { console.log(LOG, 'error', 'backup', err.message); throw err; }
  },
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const failed = (where, err) => console.log(LOG, 'error', where, err.message);
    try { await ensureSchema(env); } catch (err) { failed('schema', err); }
    if (pathname === '/mcp' || pathname.startsWith('/oauth/') || pathname.startsWith('/.well-known/')) {
      const door = await handleDoor(request, env, pathname, cors, failed);
      if (door) return door;
    }
    const headers = cors(env, request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method === 'GET' && pathname === '/health') return json({ ok: true }, 200, headers);
    try {
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const user = await memberFromToken(env, token);
      if (request.method !== 'POST') throw new HttpError(405, 'method');
      const route = routes[pathname];
      if (!route) throw new HttpError(404, 'not_found');
      const body = await request.json().catch(() => ({}));
      return json(await route(env, body, user, token), 200, headers);
    } catch (err) {
      if (err instanceof AuthError) return json({ error: 'unauthorized' }, 401, headers);
      if (err instanceof HttpError) return json({ error: err.code }, err.status, headers);
      failed(pathname, err);
      return json({ error: 'internal' }, 500, headers);
    }
  },
};
