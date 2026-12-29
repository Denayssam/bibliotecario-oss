// The web of this edition in jsdom with a fake Firebase (worker/test/screens/): every core screen opens in core mode, with no data,
// with data and with reads failing, and never shows "undefined", "NaN" or "[object Object]". Then the whole app boots from index.html
// and the router opens Resumen and Decidir. `npm test`.
import './screens/register.mjs';
import { dom, FAKE, user, fakeWorker } from './screens/dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../../tests/team.mjs';

const { useSpace, isCore } = await import('../../public/space-rules.js');
const { renderSpaceHome } = await import('../../public/space.js');
const { renderBrief } = await import('../../public/brief.js');
const { renderDecide } = await import('../../public/decide.js');
const { renderTasks } = await import('../../public/tasks.js');
const { openTask } = await import('../../public/task-page.js');
const { renderBugsPage } = await import('../../public/bugs.js');
const { renderWeek } = await import('../../public/week.js');
const { renderTeam } = await import('../../public/team.js');

useSpace({ id: null, name: 'Bibliotecario', core: true });
const OWNER = 'ana@example.com';
const db = { fake: true };
const projects = [{ id: 'tienda', name: 'Tienda', repo: 'equipo/tienda', status: 'Active', slug: 'equipo/tienda', vault: { repo: 'https://github.com/equipo/tienda' } }];
const ctx = () => ({ db, user, projects, syncMeta: {} });
const at = (d) => d; // the fake keeps plain data: instants as ISO strings (the screens read both)
const TASK = { text: 'Decidir el precio del plan', projectId: 'tienda', status: 'abierta', assignee: 'ana-example-com', origin: 'web', createdBy: OWNER,
  createdAt: at('2026-12-20T15:00:00Z'), updatedBy: OWNER, updatedAt: at('2026-12-20T15:00:00Z'), closedAt: null,
  context: 'Dos clientes preguntaron por el precio.', source: { kind: 'correo', label: 'Correo del lunes', date: '2026-12-21' }, options: ['10 al mes', '15 al mes'], recommendation: '15 al mes' };
const DATA = () => ({
  members: { [OWNER]: { person: 'ana-example-com', name: 'Ana', role: 'owner', addedAt: 1 }, 'luis@example.com': { person: 'luis-example-com', name: 'Luis', role: 'member', addedAt: 2 } },
  projects: { tienda: { id: 'tienda', name: 'Tienda', repo: 'equipo/tienda' } },
  tasks: { t1: TASK, t2: { ...TASK, text: 'Probar el pago en el teléfono', options: undefined, recommendation: undefined, priority: 'alta' } },
  notes: { n1: { projectId: 'tienda', date: '2026-12-21', type: 'fallo', text: 'No guarda el carrito', source: 'user', createdBy: OWNER,
    bug: { title: 'No guarda el carrito', what: 'Se borra al recargar', expected: 'Que se quede', steps: '', severity: 'bloquea', status: 'abierto', photos: [] } } },
});

const SCREENS = {
  Apps: (v) => renderSpaceHome(v, ctx(), async () => {}, () => {}),
  Resumen: (v) => renderBrief(v, ctx()),
  Decidir: (v) => renderDecide(v, ctx(), '#/decidir'),
  'Decidir (una)': (v) => renderDecide(v, ctx(), '#/decidir/t1'),
  Tareas: (v) => renderTasks(v, ctx()),
  Tarea: (v) => openTask(v, ctx(), 't1'),
  Fallos: (v) => renderBugsPage(v, ctx(), {}),
  Semana: (v) => renderWeek(v, ctx(), ''),
  Equipo: (v) => renderTeam(v, ctx()),
};
const BAD = /\bundefined\b|\bNaN\b|\[object Object\]/;
const settle = () => new Promise((r) => setTimeout(r, 30));
const calls = [];

async function mount(render) {
  const view = dom.window.document.createElement('div');
  dom.window.document.getElementById('content').replaceChildren(view);
  let threw = null;
  try { await Promise.race([Promise.resolve(render(view)), new Promise((_, rej) => setTimeout(() => rej(new Error('no terminó en 4 s')), 4000))]); } catch (e) { threw = e; }
  await settle();
  return { view, threw, text: view.textContent.replace(/\s+/g, ' ').trim() };
}

for (const [mode, setup, failing] of [
  ['sin datos', () => { FAKE.data = {}; FAKE.fail.clear(); }],
  ['con datos', () => { FAKE.data = DATA(); FAKE.fail.clear(); }],
  ['con las lecturas fallando', () => { FAKE.data = DATA(); FAKE.fail = new Set(['tasks', 'notes', 'members', 'projects']); }, true],
]) {
  for (const [name, render] of Object.entries(SCREENS)) {
    test(`${name}: ${mode}`, async () => {
      setup();
      fakeWorker((route) => { calls.push(route); return route === '/door/summary' ? { connections: [], calls: [] } : {}; });
      const r = await mount(render);
      if (failing && r.threw) return assert.doesNotMatch(r.threw.message, /no terminó/);
      assert.equal(r.threw, null, `se rompió: ${r.threw?.stack || r.threw}`);
      assert.ok(r.text.length > 0, 'la pantalla quedó vacía');
      const bad = BAD.exec(r.text);
      assert.equal(bad, null, `muestra "${bad?.[0]}": …${r.text.slice(Math.max(0, (bad?.index || 0) - 40), (bad?.index || 0) + 60)}…`);
    });
  }
}

test('Resumen and Decidir show the task with its context, source and options', async () => {
  FAKE.data = DATA(); FAKE.fail.clear();
  const brief = await mount(SCREENS.Resumen);
  assert.match(brief.text, /Decidir el precio del plan/);
  const one = await mount(SCREENS['Decidir (una)']);
  assert.match(one.text, /Decidir el precio del plan/);
  assert.match(one.text, /15 al mes/);
  assert.match(one.text, /Correo del lunes|Dos clientes preguntaron/);
});

test('the owner can remove an app; the photo page of a note opens in core mode', async () => {
  FAKE.data = DATA(); FAKE.fail.clear();
  const prev = user.email; user.email = OWNER;
  const apps = await mount(SCREENS.Apps);
  user.email = prev;
  assert.ok(apps.view.querySelector('button[aria-label="Quitar Tienda"]'), 'no está el botón Quitar');
  const { spaceAllows } = await import('../../public/space-rules.js');
  assert.ok(spaceAllows('#/foto/n1') && spaceAllows('#/resumen') && !spaceAllows('#/costos'));
});

test('core mode calls only the routes this Worker answers', () => {
  assert.ok(isCore());
  const allowed = new Set(['/activity', '/claims', '/door/summary', '/door/disconnect', '/team/changed', '/bug/notify', '/task/notify']);
  assert.deepEqual([...new Set(calls)].filter((r) => !allowed.has(r.split('?')[0])), []);
});

test('the whole app boots from index.html in core mode and routes to Resumen and Decidir', async () => {
  const html = fs.readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  dom.window.document.documentElement.dataset.style = 'v2';
  dom.window.document.body.innerHTML = body;
  FAKE.data = DATA(); FAKE.fail.clear();
  FAKE.user = { ...user, email: OWNER };
  fakeWorker(() => ({}));
  await import('../../public/boot.js'); // what index.html loads: Spanish skips the English dictionary
  assert.equal((await import('../../public/i18n.js')).hasEn('Resumen'), false, 'Spanish never loads i18n-en.js');
  const until = async (fn, what) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`no llegó: ${what}`); };
  const $ = (id) => dom.window.document.getElementById(id);
  await until(() => !$('view-app').hidden, 'la app');
  const nav = [...dom.window.document.querySelectorAll('#nav-groups a')].map((a) => a.textContent.trim());
  assert.deepEqual(nav, ['Apps', 'Resumen', 'Tareas', 'Fallos', 'Semana', 'Equipo']);
  for (const [hash, want] of [['#/resumen', /Decidir el precio del plan/], ['#/decidir/t1', /15 al mes/], ['#/control/fallos', /No guarda el carrito/], ['#/costos', /Tienda/]]) {
    dom.window.location.hash = hash;
    dom.window.dispatchEvent(new dom.window.HashChangeEvent('hashchange'));
    await until(() => want.test($('content').textContent), `${hash} muestra ${want}`);
  }
});
