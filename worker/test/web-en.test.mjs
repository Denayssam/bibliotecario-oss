// English mode (CONFIG.lang = 'en'): every core screen, the sign-in page, the connector's page, the menu and the usual notices
// read in English. A heuristic list of Spanish words and accents fails the test on any leftover; the data is the fictional team
// writing in English (tools/oss-demo-team.mjs). Also: every tx()/txn() text of the edition has its English entry. `npm test`.
import './screens/register.mjs';
import { dom, FAKE, user, fakeWorker } from './screens/dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { data } from '../../tools/oss-demo-team.mjs';
import { SPANISH, literalTexts } from './i18n-check.mjs';

const { hasEn } = await import('../../public/i18n.js');
await (await import('../../public/i18n-load.js')).loadLang('en'); // before the screens load: their module-level labels are read then
const { usePeople } = await import('../../public/people-rules.js');
const { useSpace } = await import('../../public/space-rules.js');
const { renderSpaceHome } = await import('../../public/space.js');
const { renderBrief } = await import('../../public/brief.js');
const { renderDecide } = await import('../../public/decide.js');
const { renderTasks } = await import('../../public/tasks.js');
const { openTask } = await import('../../public/task-page.js');
const { renderBugsPage, agentPrompt } = await import('../../public/bugs.js');
const { renderWeek } = await import('../../public/week.js');
const { renderTeam } = await import('../../public/team.js');
const { renderNotePhoto } = await import('../../public/note-photo.js');
const { translateStatic } = await import('../../public/ui.js');
const { friendlyError } = await import('../../public/error-rules.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const db = { fake: true };
const OWNER = 'ana@example.com';
const DATA = () => data(null, { lang: 'en' });
usePeople(Object.entries(DATA().members).map(([email, m]) => ({ email, ...m })));
useSpace({ id: null, name: 'Bibliotecario', core: true });
const projects = Object.values(DATA().projects).map((p) => ({ ...p, status: 'Active', slug: p.repo, vault: { repo: `https://github.com/${p.repo}` } }));
const ctx = () => ({ db, user, projects, syncMeta: {} });

const SCREENS = {
  Apps: (v) => renderSpaceHome(v, ctx(), async () => {}, () => {}),
  Summary: (v) => renderBrief(v, ctx()),
  Decide: (v) => renderDecide(v, ctx(), '#/decidir'),
  'Decide (one)': (v) => renderDecide(v, ctx(), '#/decidir/t1'),
  Tasks: (v) => renderTasks(v, ctx()),
  Task: (v) => openTask(v, ctx(), 't1'),
  'Task (gone)': (v) => openTask(v, ctx(), 'nope'),
  Bugs: (v) => renderBugsPage(v, ctx(), {}),
  'Bugs (one)': (v) => renderBugsPage(v, ctx(), { only: 'n1' }),
  'Bugs (report)': (v) => renderBugsPage(v, ctx(), { compose: true }),
  Week: (v) => renderWeek(v, ctx(), ''),
  Team: (v) => renderTeam(v, ctx()),
  Photo: (v) => renderNotePhoto(v, ctx(), 'n4'),
};

/** Everything a person reads: the text and the attributes that are read aloud or shown on hover. */
function readable(root) {
  const attrs = [...root.querySelectorAll('[placeholder], [aria-label], [title], [alt]')]
    .flatMap((n) => ['placeholder', 'aria-label', 'title', 'alt'].map((a) => n.getAttribute(a)).filter(Boolean));
  return [root.textContent, ...attrs].join(' · ').replace(/\s+/g, ' ');
}
const leftover = (text) => { const m = SPANISH.exec(text); return m && `«${m[0]}» in …${text.slice(Math.max(0, m.index - 60), m.index + 60)}…`; };
const settle = () => new Promise((r) => setTimeout(r, 40));
async function mount(render) {
  const view = dom.window.document.createElement('div');
  dom.window.document.getElementById('content').replaceChildren(view);
  await Promise.race([Promise.resolve(render(view)), new Promise((_, rej) => setTimeout(() => rej(new Error('did not finish in 4 s')), 4000))]);
  await settle();
  return view;
}

const doorWorker = (route) => (route === '/door/summary'
  ? { connections: [{ id: 'c1', who: 'Ana', client: 'Claude', read: true, since: '2026-12-24T15:00:00Z', last: '2026-12-24T16:00:00Z' }], calls: [{ at: '2026-12-24T16:00:00Z', who: 'Ana', client: 'Claude', tool: 'get_task', target: 't1', result: 'ok' }] }
  : {});

for (const [mode, setup] of [
  ['no data', () => { FAKE.data = {}; FAKE.fail.clear(); }],
  ['with data', () => { FAKE.data = DATA(); FAKE.fail.clear(); }],
  ['reads failing', () => { FAKE.data = DATA(); FAKE.fail = new Set(['tasks', 'notes', 'members', 'projects']); }],
]) {
  for (const [name, render] of Object.entries(SCREENS)) {
    test(`English: ${name}, ${mode}`, async () => {
      setup();
      const prev = user.email; user.email = OWNER;
      fakeWorker(doorWorker);
      let view;
      try { view = await mount(render); } catch (err) {
        user.email = prev;
        if (mode === 'reads failing') return assert.equal(leftover(friendlyError(err)), null);
        throw err;
      }
      user.email = prev;
      const text = readable(view);
      assert.ok(text.trim(), 'the screen is empty');
      assert.equal(leftover(text), null);
    });
  }
}

test('English: the notices after an action (Decide closes a task, Undo, a failing save)', async () => {
  FAKE.data = DATA(); FAKE.fail.clear(); fakeWorker(() => ({}));
  const view = await mount(SCREENS['Decide (one)']);
  view.querySelector('[data-dc="h"]').click();
  await new Promise((r) => setTimeout(r, 900));
  const toast = dom.window.document.querySelector('.toast');
  assert.ok(toast, 'no notice after closing');
  assert.equal(leftover(readable(toast)), null);
  assert.match(toast.textContent, /Done/);
  assert.match(toast.textContent, /Undo/);
});

test("English: the bug's prompt for the coding agent", () => {
  const n = { id: 'n1', ...DATA().notes.n1 };
  const prompt = agentPrompt(n, projects[1]);
  assert.equal(leftover(prompt.replace(/https?:\S+/g, '')), null);
  assert.match(prompt, /You are the coding agent of Acme Mobile/);
});

for (const page of ['index.html', 'conectar.html']) {
  test(`English: the fixed texts of ${page}`, () => {
    const html = fs.readFileSync(path.join(ROOT, 'public', page), 'utf8');
    const doc = dom.window.document;
    const keep = doc.body.innerHTML;
    doc.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
    translateStatic(doc);
    const text = readable(doc.body);
    doc.body.innerHTML = keep;
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(leftover(text), null);
  });
}

test('English: the whole app boots from index.html: sign-in screen, menu and tabs', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  dom.window.document.documentElement.dataset.style = 'v2';
  dom.window.document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  FAKE.data = DATA(); FAKE.fail.clear();
  FAKE.user = { ...user, email: OWNER };
  fakeWorker(() => ({}));
  await import('../../public/app.js');
  const $ = (id) => dom.window.document.getElementById(id);
  for (let i = 0; i < 100 && $('view-app').hidden; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal($('view-app').hidden, false, 'the app did not open');
  const nav = [...dom.window.document.querySelectorAll('#nav-groups a')].map((a) => a.textContent.trim());
  assert.deepEqual(nav, ['Apps', 'Summary', 'Tasks', 'Bugs', 'Week', 'Team']);
  for (const hash of ['#/', '#/resumen', '#/decidir/t1', '#/tareas', '#/tarea/t1', '#/control/fallos', '#/semana', '#/equipo']) {
    dom.window.location.hash = hash;
    dom.window.dispatchEvent(new dom.window.HashChangeEvent('hashchange'));
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(leftover(readable(dom.window.document.body)), null, hash);
  }
});

test('the core screens read only what the edition\'s firestore.rules open (anything else would show a load notice)', () => {
  const open = /^(members|projects|tasks|notes|photos|meta)(\/[^/]+\/comments)?$/;
  assert.deepEqual([...(FAKE.reads || [])].filter((c) => !open.test(c)), []);
});

test('every Spanish text the edition passes to tx() or txn() has its English entry', () => {
  const missing = [...literalTexts()].filter(([es]) => !hasEn(es)).map(([es, f]) => `${f}: ${es}`);
  assert.deepEqual(missing, []);
});
