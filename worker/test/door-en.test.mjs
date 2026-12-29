// English mode of the MCP door (CONFIG.lang = 'en'): what an assistant reads, the tool list, the instructions and the answers, is
// English. Tool names, parameter names and their values stay as they are (they are the API). Same Spanish heuristic as web-en.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, ANA } from '../../tools/oss-demo-team.mjs';
import { SPANISH } from './i18n-check.mjs';

const { setLang, hasEn, tx } = await import('../../public/i18n.js');
setLang('en'); // before the door loads: its labels are read then
assert.equal(tx('Tareas'), 'Tareas', 'i18n.js alone carries no dictionary');
await import('../src/lang.js'); // what the edition's Worker (index-core.js) imports first: it hands the dictionary over
const { handleDoor, TOOLS } = await import('../src/mcp.js');
const { usePeople } = await import('../../public/people-rules.js');

const d = data(null, { lang: 'en' });
const TEAM = Object.entries(d.members).map(([email, m]) => ({ email, ...m }));
usePeople(TEAM);
const LUIS = TEAM[1].email;

/** The API: tool and parameter names, and the values of every enum (and the ones the descriptions quote) are not translated. */
const API = new Set(['fallo', 'falta_funcion', 'falta_guia', 'duda', 'nuevo', 'visto', 'en_arreglo', 'arreglado', 'no_es_fallo', 'verificado', 'tarea', 'abiertas', 'hechas',
  'todas', 'abiertos', 'todos', 'cualquiera', 'correo', 'sesion', 'chat', 'estudio', 'reunion', 'pr', 'aviso', 'otro', 'alta', 'media', 'baja', 'bloquea', 'molesta', 'detalle', 'nada', 'general',
  ...TOOLS.flatMap((t) => [t.name, ...Object.entries(t.inputSchema.properties || {}).flatMap(([k, p]) => [k, ...(p.enum || [])])])]);
const leftover = (text) => {
  const bare = String(text).replace(/https?:\S+/g, ' ').replace(/\b[\w-]+\b/g, (w) => (API.has(w) ? ' ' : w));
  const m = SPANISH.exec(bare);
  return m && `«${m[0]}» in …${bare.slice(Math.max(0, m.index - 80), m.index + 80)}…`;
};

async function sha256(text) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function rpc(email, body, writes = 'on') {
  const token = 'at_test';
  const kv = new Map([[`at:${await sha256(token)}`, JSON.stringify({ email, rt: 'rthash' })], ['rt:rthash', JSON.stringify({ email })], ['members', JSON.stringify(TEAM)]]);
  const env = { USAGE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) }, DOOR_WRITES: writes };
  const req = new Request('https://door.test/mcp', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const log = console.log; console.log = () => {};
  try { return await (await handleDoor(req, env, '/mcp', () => ({}))).json(); } finally { console.log = log; }
}

test('English door: tools/list (writes on and off) and the instructions read in English', async () => {
  for (const writes of ['on', 'off']) {
    const tools = (await rpc(ANA, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, writes)).result.tools;
    assert.ok(tools.length >= 6);
    for (const t of tools) {
      assert.equal(leftover(t.title), null, `${t.name} title`);
      assert.equal(leftover(t.description), null, `${t.name} description`);
      for (const [k, p] of Object.entries(t.inputSchema.properties || {})) if (p.description) assert.equal(leftover(p.description), null, `${t.name}.${k}`);
    }
    const init = (await rpc(ANA, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, writes)).result.instructions;
    assert.equal(leftover(init), null, `instructions, writes ${writes}`);
    assert.match(init, writes === 'off' ? /READ ONLY/ : /You are the AI assistant/);
  }
  assert.deepEqual(TOOLS.map((t) => t.name).filter((n) => !/^[a-z_]+$/.test(n)), [], 'tool names unchanged');
  for (const t of TOOLS) {
    assert.ok(hasEn(t.title) && hasEn(t.description), `${t.name}: English title and description`);
    for (const [k, p] of Object.entries(t.inputSchema.properties || {})) if (p.description) assert.ok(hasEn(p.description), `${t.name}.${k}: English description`);
  }
});

test('English door: a write while writes are off says so in English', async () => {
  const out = (await rpc(ANA, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_note', arguments: {} } }, 'off')).result;
  assert.equal(out.isError, true);
  assert.match(out.content[0].text, /read only/);
  assert.equal(leftover(out.content[0].text), null);
});

// The door's own tools on the fictional team, as its Firestore reads would return it (same harness as tools/oss-measure.mjs).
const docs = (col) => Object.entries(d[col] || {}).map(([id, x]) => ({ id, ...x }));
const notes = docs('notes');
const kv = new Map();
const wrote = [];
const ctx = (email = ANA) => ({
  email,
  env: { WEB_ORIGIN: 'https://acme-board.web.app', USAGE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v), delete: async () => {} },
    DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 1 } }) }), all: async () => ({ results: [] }) }) } },
  apps: async () => docs('projects').map((p) => ({ id: p.id, name: p.name, status: '' })),
  task: async (id) => docs('tasks').find((t) => t.id === id),
  bug: async (id) => notes.find((n) => n.id === id),
  fs: {
    getProject: async (id) => docs('projects').find((p) => p.id === id),
    allBugs: async () => notes.filter((n) => n.bug),
    notesOf: async (id) => notes.filter((n) => n.projectId === id),
    listTasks: async (status) => docs('tasks').filter((t) => (status === 'pendiente' ? ['abierta', 'en_curso'].includes(t.status) : !status || t.status === status)),
    repliedTasks: async () => docs('tasks').slice(0, 1).map((t) => ({ ...t, replyCount: 1, lastReplyBy: LUIS, lastReplyAt: t.createdAt })),
    comments: async () => [{ text: 'Tested on Android, it works.', via: 'claude', createdBy: LUIS, createdAt: '2026-12-28T15:00:00Z', photos: ['p1'] }],
    prList: async () => [{ repo: 'acme/web', number: 42, title: '3-step sign-up', state: 'open', day: '2026-12-28', items: ['tarea:t3'] }],
    getPhoto: async () => null,
    createBug: async (...a) => { wrote.push(a); return 'b9'; }, createNote: async (...a) => { wrote.push(a); return 'n9'; }, createTask: async (...a) => { wrote.push(a); return 't9'; },
    addComment: async (...a) => { wrote.push(a); }, setTaskStatus: async (...a) => { wrote.push(a); }, addTaskReply: async (...a) => { wrote.push(a); }, setBug: async (...a) => { wrote.push(a); },
  },
});
const tool = (name) => TOOLS.find((t) => t.name === name);
const say = async (name, args, who) => {
  try { const out = await tool(name).run(ctx(who), args); return typeof out === 'string' ? out : out.text; } catch (err) { return `ERROR ${err.message}`; }
};

const CALLS = [
  ['list_apps', {}], ['get_app', { app: 'acme-web' }], ['get_app', { app: 'acme-mobile' }], ['get_app', { app: 'nope' }], ['get_app', { app: 'acme' }],
  ['search_bugs', { query: 'cart' }], ['search_bugs', { query: 'zzz' }], ['get_bug', { id: 'n1' }],
  ['list_tasks', {}], ['list_tasks', { status: 'hechas', app: 'acme-api' }], ['get_task', { id: 't1' }], ['get_task', { id: 't7' }],
  ['report_bug', { app: 'acme-mobile', kind: 'fallo', title: 'The cart empties when coming back from the background', what: 'Cart empty' }],
  ['report_bug', { app: 'acme-web', kind: 'fallo', title: 'Search shows nothing', what: 'Typing in the search box shows no results.', not_duplicate: true }],
  ['report_bug', { app: 'acme-web', kind: 'mal', title: 'x', what: 'y' }],
  ['add_note', { app: 'acme-web', text: 'Version 2 is live.', foto: true }], ['add_note', { app: 'acme-web', text: 'Add dark mode', propuesta: true }], ['add_note', { app: 'acme-web', text: '' }],
  ['comment_bug', { id: 'n2', text: 'Also in Safari 17.' }],
  ['reply_task', { id: 't1', texto: 'Yes, up to 100 rows.', cerrar: true }], ['reply_task', { id: 't1', foto: true }], ['reply_task', { id: 't4', texto: 'ok', cerrar: true }],
  ['create_task', { app: 'acme-web', text: 'Decide whether the free plan includes CSV export' }],
  ['create_task', { app: 'general', text: 'Renew the domain', prioridad: 'alta', fecha_limite: '2027-01-10', opciones: 'one' }],
  ['create_task', { app: 'acme-web', text: 'Write the launch post', fuente: 'nope', fuente_enlace: 'http://x', fuente_fecha: 'tomorrow' }],
  ['create_task', { app: 'acme-web', text: 'x', prioridad: 'urgent' }], ['create_task', { app: 'acme-web', text: 'x', fecha_limite: '10/01' }],
  ['close_task', { id: 't1' }], ['close_task', { id: 't6', que_cambio: 'Domain set up', no_se_hizo: 'nada' }], ['close_task', { id: 't7', reabrir: false, que_cambio: 'x', no_se_hizo: 'nada' }],
  ['close_task', { id: 't1', que_cambio: 'x'.repeat(800), no_se_hizo: 'nada' }],
  ['take_task', { id: 't2', agente: 'Claude Code' }], ['take_task', { id: 't2', soltar: true }], ['take_task', { id: 't7' }],
  ['set_bug_status', { id: 'n1', status: 'no_es_fallo' }], ['set_bug_status', { id: 'n1', status: 'arreglado' }], ['set_bug_status', { id: 'n1', status: 'mal' }],
  ['set_bug_status', { id: 'n1', status: 'visto' }, LUIS],
];

for (const [name, args, who] of CALLS) {
  test(`English door: ${name} ${JSON.stringify(args).slice(0, 60)}${who ? ' (member)' : ''}`, async () => {
    const text = await say(name, args, who);
    assert.ok(text.trim());
    assert.equal(leftover(text), null);
  });
}

test('English door: answers wrap data in <data> tags and mark it [said]/[record]', async () => {
  const text = await say('get_app', { app: 'acme-web' });
  assert.match(text, /^<data source="apps">/);
  assert.match(text, /\[said · \d{4}-\d{2}-\d{2}/);
  assert.match(text, /Origin of each fact/);
});

test("the edition's Worker imports lang.js first, so the door's labels are English when they are read", async () => {
  const fs = await import('node:fs');
  const core = fs.readFileSync(new URL('../src/index-core.js', import.meta.url), 'utf8');
  assert.equal(core.match(/^import\s[^;]*?['"]([^'"]+)['"]/m)?.[1], './lang.js');
  assert.equal(tx('Tareas'), 'Tasks');
});
