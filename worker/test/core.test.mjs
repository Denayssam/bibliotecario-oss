// The Worker of this edition: what the MCP door publishes, what it tells the assistant, and the web calls (worker/src/index-core.js).
// No network: an in-memory KV and D1, a fake access token. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEAM_LIST } from '../../tests/team.mjs';
import { handleDoor, TOOLS } from '../src/mcp.js';
import worker from '../src/index-core.js';
import { coreGetApp, CORE_INSTRUCTIONS } from '../src/door-core.js';

const CORE_TOOLS = ['list_apps', 'get_app', 'search_bugs', 'get_bug', 'report_bug', 'add_note', 'comment_bug', 'list_tasks', 'get_task',
  'reply_task', 'create_task', 'close_task', 'take_task', 'set_bug_status'];
const [OWNER, MEMBER] = TEAM_LIST.map((m) => m.email);

async function sha256(text) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const WRITE_TOOLS = ['report_bug', 'add_note', 'comment_bug', 'reply_task', 'create_task', 'close_task', 'take_task', 'set_bug_status'];

async function rpc(email, body, { writes = 'on', read = false } = {}) {
  const token = 'at_test';
  const kv = new Map([[`at:${await sha256(token)}`, JSON.stringify({ email, rt: 'rthash' })], ['rt:rthash', JSON.stringify({ email, read })]]);
  const env = { USAGE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) }, DOOR_WRITES: writes };
  const req = new Request('https://door.test/mcp', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const res = await handleDoor(req, env, '/mcp', () => ({}));
  assert.equal(res.status, 200);
  return res.json();
}

test('the door publishes the core tools, and set_bug_status only to the owner', async () => {
  assert.deepEqual(TOOLS.map((t) => t.name).sort(), [...CORE_TOOLS].sort());
  const names = async (email) => (await rpc(email, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools.map((t) => t.name).sort();
  assert.deepEqual(await names(OWNER), [...CORE_TOOLS].sort());
  assert.deepEqual(await names(MEMBER), CORE_TOOLS.filter((n) => n !== 'set_bug_status').sort());
});

test('writes are off unless DOOR_WRITES is "on": only the read tools are published, and a write call refuses and says how', async () => {
  const READ_TOOLS = CORE_TOOLS.filter((n) => !WRITE_TOOLS.includes(n)).sort();
  for (const writes of [null, 'off', 'true']) {
    const listed = (await rpc(OWNER, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { writes })).result.tools.map((t) => t.name).sort();
    assert.deepEqual(listed, READ_TOOLS, String(writes));
    for (const name of WRITE_TOOLS) {
      const out = (await rpc(OWNER, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: {} } }, { writes })).result;
      assert.equal(out.isError, true, name);
      assert.match(out.content[0].text, /solo lectura/);
      assert.match(out.content[0].text, /DOOR_WRITES = "on"/);
    }
  }
  const told = (await rpc(OWNER, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { writes: 'off' })).result.instructions;
  assert.match(told, /SOLO LECTURA/);
  const on = (await rpc(OWNER, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { writes: 'on' })).result.instructions;
  assert.doesNotMatch(on, /SOLO LECTURA/);
});

test('with writes on, a read-only connection still writes nothing', async () => {
  const listed = (await rpc(OWNER, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { writes: 'on', read: true })).result.tools.map((t) => t.name);
  assert.ok(listed.every((n) => !WRITE_TOOLS.includes(n)), listed.join());
  const out = (await rpc(OWNER, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_note', arguments: {} } }, { writes: 'on', read: true })).result;
  assert.equal(out.isError, true);
  assert.match(out.content[0].text, /Solo lectura/);
});

test('initialize gives the team its own instructions, with its names', async () => {
  const out = (await rpc(OWNER, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).result;
  assert.equal(out.serverInfo.title, 'Bibliotecario');
  assert.match(out.instructions, /Ana o Luis/);
  assert.match(out.instructions, /SEGURIDAD/);
  assert.doesNotMatch(out.instructions, /\{equipo\}|\{dueño\}/);
  assert.ok(CORE_INSTRUCTIONS.length > 500);
});

test('get_app tells the tasks, the open bugs and the notes of one app', async () => {
  const tool = TOOLS.find((t) => t.name === 'get_app');
  const ctx = {
    env: { DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }), all: async () => ({ results: [] }) }) } },
    apps: async () => [{ id: 'tienda', name: 'Tienda', status: '' }],
    fs: {
      getProject: async () => ({ id: 'tienda', name: 'Tienda', repo: 'equipo/tienda' }),
      allBugs: async () => [{ id: 'b1', projectId: 'tienda', date: '2026-12-20', bug: { status: 'abierto', title: 'No guarda el carrito', kind: 'fallo' } }],
      notesOf: async () => [{ id: 'n1', projectId: 'tienda', date: '2026-12-21', type: 'feedback', text: 'Se publicó la versión 2', createdBy: OWNER, source: 'user' }],
      listTasks: async () => [{ id: 't1', projectId: 'tienda', text: 'Decidir el precio', status: 'abierta', assignee: 'ana-example-com', createdAt: '2026-12-20T15:00:00Z' }],
      repliedTasks: async () => [], comments: async () => [],
    },
  };
  const text = String(await tool.run(ctx, { app: 'tienda' }));
  assert.match(text, /https:\/\/github.com\/equipo\/tienda/);
  assert.match(text, /Decidir el precio/);
  assert.match(text, /No guarda el carrito/);
  assert.match(text, /Se publicó la versión 2/);
  assert.equal(typeof coreGetApp, 'function');
});

const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => m.set(k, v), delete: async (k) => m.delete(k), list: async () => ({ keys: [] }) }; };
const d1 = () => { const ran = []; return { ran, prepare: (s) => ({ s, bind: () => ({ run: async () => ({}), all: async () => ({ results: [] }) }) }), batch: async (list) => { ran.push(...list.map((x) => x.s)); return []; } }; };
const ENV = () => ({ USAGE: kv(), DB: d1(), FIREBASE_PROJECT_ID: 'demo-project', WEB_ORIGIN: 'https://demo-project.web.app' });

test('the web may call the Worker from its own origin only', async () => {
  const env = ENV();
  const res = await worker.fetch(new Request('https://api.test/claims', { method: 'OPTIONS', headers: { Origin: 'https://demo-project.web.app' } }), env);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://demo-project.web.app');
  const other = await worker.fetch(new Request('https://api.test/claims', { method: 'OPTIONS', headers: { Origin: 'https://evil.test' } }), env);
  assert.notEqual(other.headers.get('Access-Control-Allow-Origin'), 'https://evil.test');
  assert.ok(env.DB.ran.some((s) => /CREATE TABLE IF NOT EXISTS claims/.test(s)), 'the D1 tables are created on first use');
});

test('GET /health answers without a session, and says nothing else', async () => {
  const res = await worker.fetch(new Request('https://api.test/health'), ENV());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('without a valid session nothing answers', async () => {
  for (const path of ['/claims', '/bug/notify', '/team/changed', '/nada']) {
    const res = await worker.fetch(new Request(`https://api.test${path}`, { method: 'POST', body: '{}' }), ENV());
    assert.equal(res.status, 401, path);
  }
});

test('the connector metadata is public and points at this Worker', async () => {
  const res = await worker.fetch(new Request('https://api.test/.well-known/oauth-authorization-server'), ENV());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).token_endpoint, 'https://api.test/oauth/token');
});

test('the connector may register Claude, VS Code and loopback redirects, nothing else', async () => {
  const reg = async (uris) => (await worker.fetch(new Request('https://api.test/oauth/register', { method: 'POST', body: JSON.stringify({ client_name: 'x', redirect_uris: uris }) }), ENV())).status < 300;
  assert.equal(await reg(['https://claude.ai/api/mcp/auth_callback']), true);
  assert.equal(await reg(['http://127.0.0.1:33418/', 'https://vscode.dev/redirect']), true);
  assert.equal(await reg(['http://127.0.0.1:4567/callback']), true);
  assert.equal(await reg(['http://localhost:8787/callback']), true);
  assert.equal(await reg(['cursor://anysphere.cursor-mcp/oauth/callback']), false);
  assert.equal(await reg(['https://attacker.test/cb']), false);
});

test('setup leaves the door read-only unless --writes on, and a new run without the flag keeps what is there', async () => {
  const { checkValues, render } = await import('../../tools/setup.mjs');
  const fs = await import('node:fs');
  const current = { config: "appHost: '', api: '', timeZone: 'UTC'", wrangler: fs.readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8'), firebase: fs.readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8') };
  const base = { project: 'demo-project', worker: 'https://bibliotecario.demo.workers.dev', tz: 'UTC' };
  const door = (w) => w.match(/^DOOR_WRITES = "(.*)"$/m)?.[1];
  assert.equal(door(current.wrangler), 'off', 'the template ships read-only');
  assert.equal(door(render(checkValues(base), current).wrangler), 'off');
  const on = render(checkValues({ ...base, writes: 'on' }), current).wrangler;
  assert.equal(door(on), 'on');
  assert.equal(door(render(checkValues(base), { ...current, wrangler: on }).wrangler), 'on', 'no flag: the value stays');
  assert.equal(door(render(checkValues({ ...base, writes: 'OFF' }), { ...current, wrangler: on }).wrangler), 'off');
  const old = current.wrangler.replace(/^DOOR_WRITES = .*\n/m, '');
  assert.equal(door(render(checkValues(base), { ...current, wrangler: old }).wrangler), 'off', 'an older wrangler.toml gets the line, read-only');
  assert.throws(() => checkValues({ ...base, writes: 'yes' }), /on u off/);
});

test('setup --backup r2 turns on the R2 bucket and the cron, --backup local turns them off, and the toml stays valid around them', async () => {
  const { checkValues, render, toggleBackup } = await import('../../tools/setup.mjs');
  const fs = await import('node:fs');
  const wrangler = fs.readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');
  const current = { config: "appHost: '', api: '', timeZone: 'UTC'", wrangler, firebase: fs.readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8') };
  const base = { project: 'demo-project', worker: 'https://bibliotecario.demo.workers.dev', tz: 'UTC' };
  assert.doesNotMatch(wrangler, /^\[\[r2_buckets\]\]/m, 'R2 is off in a new install');
  assert.doesNotMatch(wrangler, /^\[triggers\]/m);
  const r2 = render(checkValues({ ...base, backup: 'r2' }), current).wrangler;
  assert.match(r2, /^\[\[r2_buckets\]\]\nbinding = "BACKUPS"\nbucket_name = "bibliotecario-backups"$/m);
  assert.match(r2, /^\[triggers\]\ncrons = \["17 9 \* \* \*"\]$/m);
  assert.match(r2, /^DOOR_WRITES = "off"$/m, 'the rest stays');
  assert.equal(render(checkValues(base), { ...current, wrangler: r2 }).wrangler, r2, 'no flag: no change');
  assert.equal(render(checkValues({ ...base, backup: 'local' }), { ...current, wrangler: r2 }).wrangler, render(checkValues(base), current).wrangler);
  assert.equal(toggleBackup(toggleBackup(wrangler, true), false), wrangler);
  assert.throws(() => checkValues({ ...base, backup: 's3' }), /r2/);
  assert.throws(() => toggleBackup('name = "x"\n', true), /backup-r2/);
});

test('setup --lang en|es writes CONFIG.lang, a run without the flag keeps it, and anything else is refused', async () => {
  const { checkValues, render, langOf } = await import('../../tools/setup.mjs');
  const fs = await import('node:fs');
  const current = { config: fs.readFileSync(new URL('../../public/config.js', import.meta.url), 'utf8'), wrangler: fs.readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8'), firebase: fs.readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8') };
  const base = { project: 'demo-project', worker: 'https://bibliotecario.demo.workers.dev', tz: 'UTC' };
  assert.equal(langOf(current.config), 'es', 'a new install speaks Spanish');
  const en = render(checkValues({ ...base, lang: 'en' }), current).config;
  assert.match(en, /^\s*lang: 'en',$/m);
  assert.equal(langOf(en), 'en');
  assert.equal(langOf(render(checkValues(base), { ...current, config: en }).config), 'en', 'no flag: the language stays');
  assert.equal(langOf(render(checkValues({ ...base, lang: 'ES' }), { ...current, config: en }).config), 'es');
  const old = current.config.replace(/^\s*\/\/ Language[^\n]*\n\s*lang: '[^']*',\n/m, '');
  assert.doesNotMatch(old, /lang:/);
  assert.match(render(checkValues({ ...base, lang: 'en' }), { ...current, config: old }).config, /vaultRepo: '',\n {2}lang: 'en',/, 'an older config.js gets the line');
  assert.throws(() => checkValues({ ...base, lang: 'fr' }), /--lang/);
});

test('setup writes public/manifest.json in the language of the web (what a phone shows when it is installed)', async () => {
  const { checkValues, render } = await import('../../tools/setup.mjs');
  const fs = await import('node:fs');
  const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  const current = { config: read('public/config.js'), wrangler: read('wrangler.toml'), firebase: read('firebase.json'), manifest: read('public/manifest.json') };
  const base = { project: 'demo-project', worker: 'https://bibliotecario.demo.workers.dev', tz: 'UTC' };
  assert.equal(render(checkValues(base), current).manifest, current.manifest, 'Spanish: the shipped manifest as it is');
  const en = JSON.parse(render(checkValues({ ...base, lang: 'en' }), current).manifest);
  assert.equal(en.lang, 'en');
  assert.doesNotMatch(en.description, /[áéíóúñ]|\b(las|del|sus|un|de)\b/i);
  assert.deepEqual(en.shortcuts.map((x) => x.name), ['Summary', 'Tasks']);
  assert.deepEqual(en.icons, JSON.parse(current.manifest).icons, 'the rest stays');
  const back = render(checkValues({ ...base, lang: 'es' }), { ...current, manifest: `${JSON.stringify(en, null, 2)}\n` }).manifest;
  assert.equal(back, current.manifest, 'and back to Spanish');
});

test('the Worker runs the R2 backup on its cron only with the bucket and the secret', async () => {
  const logs = [];
  const log = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try { await worker.scheduled({ cron: '17 9 * * *' }, ENV(), { waitUntil: () => {} }); } finally { console.log = log; }
  assert.ok(logs.some((l) => /backup_skipped/.test(l)), logs.join('\n'));
  await assert.rejects(worker.scheduled({}, { ...ENV(), BACKUPS: {}, FIREBASE_SERVICE_ACCOUNT: 'no es json' }, {}), /JSON/);
});
