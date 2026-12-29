// English boot (CONFIG.lang = 'en'): the web starts at boot.js, which fetches the English dictionary and only then loads app.js,
// so the first paint (sign-in screen, menu, tabs: labels read when their modules load) is already English. i18n.js alone carries
// no dictionary: Spanish never downloads it. Its own process (node --test runs each file apart), so nothing is loaded before. `npm test`.
import './screens/register.mjs';
import { dom, FAKE, user, fakeWorker } from './screens/dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from '../../tools/oss-demo-team.mjs';
import { SPANISH } from './i18n-check.mjs';

const { setLang, tx, hasEn } = await import('../../public/i18n.js');

test('English: boot.js loads the dictionary before app.js, and the first paint is English', async () => {
  setLang('en'); // what CONFIG.lang = 'en' does
  assert.equal(tx('Resumen'), 'Resumen', 'no dictionary before boot.js');
  assert.equal(hasEn('Resumen'), false);
  const html = fs.readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<script type="module" src="\/boot\.js"><\/script>/, 'index.html starts at boot.js');
  assert.match(fs.readFileSync(new URL('../../public/conectar.html', import.meta.url), 'utf8'), /<script type="module" src="\/boot\.js\?page=conectar"><\/script>/);
  dom.window.document.documentElement.dataset.style = 'v2';
  dom.window.document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  const d = data(null, { lang: 'en' });
  FAKE.data = d; FAKE.fail.clear();
  FAKE.user = { ...user, email: Object.keys(d.members)[0] };
  fakeWorker(() => ({}));
  await import('../../public/boot.js');
  assert.equal(tx('Resumen'), 'Summary', 'the dictionary is in');
  const $ = (id) => dom.window.document.getElementById(id);
  for (let i = 0; i < 100 && $('view-app').hidden; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal($('view-app').hidden, false, 'the app did not open');
  const nav = [...dom.window.document.querySelectorAll('#nav-groups a')].map((a) => a.textContent.trim());
  assert.deepEqual(nav, ['Apps', 'Summary', 'Tasks', 'Bugs', 'Week', 'Team']);
  const tabs = dom.window.document.body.textContent.replace(/\s+/g, ' ');
  assert.equal(SPANISH.exec(tabs.replace(/https?:\S+/g, ' '))?.[0], undefined, 'Spanish left on the first paint');
});
