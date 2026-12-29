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

async function rpc(email, body) {
  const token = 'at_test';
  const kv = new Map([[`at:${await sha256(token)}`, JSON.stringify({ email, rt: 'rthash' })], ['rt:rthash', JSON.stringify({ email })]]);
  const env = { USAGE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) } };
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
