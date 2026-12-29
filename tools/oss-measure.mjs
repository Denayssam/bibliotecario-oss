// The numbers of the README ("Ahorra tokens y límites"): how much text an agent loads from the MCP door, and how long a typical answer
// is. It runs the door's own code with the fictional team of the screenshots (tools/oss-demo-team.mjs): no network, no paid API, no
// real data.
//   npm run measure [-- --show] [-- --lang en]     (--show also prints the answers it measured; --lang en measures the English door)
// In the repo this edition is exported from, it first builds the edition in memory (tools/export-public.mjs) and measures that one.
// Tokens are ESTIMATED: characters / 4, the usual rule of thumb for English. No tokenizer is installed and none is called over the
// network. Spanish usually needs more tokens per character, so the real count can be higher: treat it as an order of magnitude.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { data, ANA } from './oss-demo-team.mjs';

export const CHARS_PER_TOKEN = 4;
const ROOT = path.resolve(import.meta.dirname, '..');
const EXPORTER = path.join(ROOT, 'tools', 'export-public.mjs');

/**
 * The door of the edition, in a temporary copy whose public/config.js says `lang` (its labels are read when it loads, so each language
 * gets its own copy). In the founder's repo the export is built first (measure the edition, not his door); in the edition, its own files.
 */
async function loadDoor(lang = 'es') {
  const tree = new Map();
  if (fs.existsSync(EXPORTER)) {
    const { buildTree } = await import(pathToFileURL(EXPORTER).href);
    for (const [p, body] of buildTree()) if (/^(public|worker\/src)\//.test(p)) tree.set(p, body);
  } else {
    const walk = (d) => { for (const f of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const p = `${d}/${f.name}`; if (f.isDirectory()) walk(p); else if (/\.m?js$/.test(f.name)) tree.set(p, fs.readFileSync(path.join(ROOT, p))); } };
    walk('public'); walk('worker/src');
  }
  tree.set('public/config.js', String(tree.get('public/config.js')).replace(/lang: '[^']*'/, `lang: '${lang}'`));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oss-measure-'));
  try {
    for (const [p, body] of tree) {
      fs.mkdirSync(path.dirname(path.join(tmp, p)), { recursive: true });
      fs.writeFileSync(path.join(tmp, p), body);
    }
    await import(pathToFileURL(path.join(tmp, 'worker/src/lang.js')).href); // what the edition's Worker loads first: the English dictionary
    return await import(pathToFileURL(path.join(tmp, 'worker/src/mcp.js')).href);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

async function sha256(text) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const size = (text) => ({ chars: text.length, tokens: Math.round(text.length / CHARS_PER_TOKEN) });

/**
 * Measures the door. Returns { rows: [{ key, label, chars, tokens }], answers: { get_app, list_tasks, get_task } }.
 * key: tools_off, tools_on, init_off, init_on, get_app_web, get_app_mobile, list_tasks, get_task.
 */
export async function measure({ lang = 'es' } = {}) {
  const { handleDoor, TOOLS } = await loadDoor(lang);
  const d = data(null, { lang });
  const TEAM = Object.entries(d.members).map(([email, m]) => ({ email, ...m }));
  // One JSON-RPC call to the door, as the owner, with an in-memory KV (same harness as worker/test/core.test.mjs).
  const rpc = async (body, writes) => {
    const token = 'at_measure';
    const kv = new Map([[`at:${await sha256(token)}`, JSON.stringify({ email: ANA, rt: 'rt' })], ['rt:rt', JSON.stringify({ email: ANA, read: false })], ['members', JSON.stringify(TEAM)]]);
    const env = { USAGE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) }, DOOR_WRITES: writes };
    const req = new Request('https://door.test/mcp', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const log = console.log;
    console.log = () => {}; // the Worker logs every call; the table is what matters here
    try { return await (await handleDoor(req, env, '/mcp', () => ({}))).json(); } finally { console.log = log; }
  };
  // The fictional team as the door's Firestore reads would return it.
  const docs = (col) => Object.entries(d[col] || {}).map(([id, x]) => ({ id, ...x }));
  const notes = docs('notes');
  const ctx = {
    env: { WEB_ORIGIN: 'https://acme-board.web.app', DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }), all: async () => ({ results: [] }) }) } },
    apps: async () => docs('projects').map((p) => ({ id: p.id, name: p.name, status: '' })),
    task: async (id) => docs('tasks').find((t) => t.id === id),
    fs: {
      getProject: async (id) => docs('projects').find((p) => p.id === id),
      allBugs: async () => notes.filter((n) => n.bug),
      notesOf: async (id) => notes.filter((n) => n.projectId === id),
      listTasks: async (status) => docs('tasks').filter((t) => (status === 'pendiente' ? ['abierta', 'en_curso'].includes(t.status) : !status || t.status === status)),
      repliedTasks: async () => [], comments: async () => [], prList: async () => [],
    },
  };
  const run = async (name, args) => { const out = await TOOLS.find((t) => t.name === name).run(ctx, args); return typeof out === 'string' ? out : out.text; };

  const rows = [];
  for (const writes of ['off', 'on']) {
    const list = (await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, writes)).result.tools;
    const init = (await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, writes)).result.instructions;
    rows.push({ key: `tools_${writes}`, label: `tools/list, escrituras ${writes} (${list.length} herramientas)`, ...size(JSON.stringify(list)) });
    rows.push({ key: `init_${writes}`, label: `instrucciones de initialize, escrituras ${writes}`, ...size(init) });
  }
  const answers = { get_app: await run('get_app', { app: 'acme-web' }), list_tasks: await run('list_tasks', {}), get_task: await run('get_task', { id: 't1' }) };
  rows.push({ key: 'get_app_web', label: 'get_app "Acme Web"', ...size(answers.get_app) });
  rows.push({ key: 'get_app_mobile', label: 'get_app "Acme Mobile"', ...size(await run('get_app', { app: 'acme-mobile' })) });
  rows.push({ key: 'list_tasks', label: 'list_tasks (todas las apps, abiertas)', ...size(answers.list_tasks) });
  rows.push({ key: 'get_task', label: 'get_task t1 (con contexto, opciones y recomendación)', ...size(answers.get_task) });
  return { rows, answers };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { rows, answers } = await measure({ lang: process.argv.includes('--lang') ? process.argv[process.argv.indexOf('--lang') + 1] : 'es' });
  if (process.argv.includes('--show')) console.log(`${answers.get_app}\n\n${answers.list_tasks}\n\n${answers.get_task}\n`);
  console.log(`Método: JSON de tools/list tal como lo manda la puerta; tokens ≈ caracteres / ${CHARS_PER_TOKEN} (estimado, sin tokenizador).`);
  for (const r of rows) console.log(`${r.label.padEnd(52)} ${String(r.chars).padStart(6)} caracteres  ≈ ${String(r.tokens).padStart(5)} tokens`);
}
