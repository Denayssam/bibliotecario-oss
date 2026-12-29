import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../../public/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const DARK = ['styles.css', 'hub.css', 'glass.css'];
const defined = (css) => new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));

// A var() without fallback that nobody defines paints nothing and says nothing.
test('every token used without a fallback is defined in the dark sheets, which also apply in light', () => {
  const css = DARK.map(read).join('\n');
  const have = defined(css);
  const js = fs.readdirSync(new URL('../../public/', import.meta.url)).filter((f) => f.endsWith('.js')).map(read).join('\n');
  for (const [, name] of js.matchAll(/(--[a-z0-9-]+)/g)) have.add(name); // set from code (style.setProperty)
  const missing = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]))].filter((n) => !have.has(n));
  assert.deepEqual(missing, []);
});
