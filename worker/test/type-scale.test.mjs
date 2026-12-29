// Text sizes come from Apple's scale (iOS text styles, in rem of 16): caption2 11, caption1 12, footnote 13, subheadline 15,
// callout 16, body/headline 17, title3 20, title2 22, title1 28, large title 34; 32, 36 and 40 are display figures only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const APPLE = new Set([0.6875, 0.75, 0.8125, 0.9375, 1, 1.0625, 1.25, 1.375, 1.75, 2.125]);
const DISPLAY = new Set([2, 2.25, 2.5]);
const read = (f) => fs.readFileSync(new URL(`../../public/${f}`, import.meta.url), 'utf8');

test('body text is 17, with no smaller override on the phone', () => {
  const css = read('styles.css');
  assert.match(css, /--fs-body: 1\.0625rem;/);
  // The only other value is 1rem inside the iPhone Dynamic Type block, where the root itself is the system's 17.
  assert.equal(css.match(/--fs-body:/g).length, 2);
  assert.match(css, /html \{ font: -apple-system-body; \}\s*:root \{ --fs-body: 1rem; \}/);
});

test('every font-size in rem is a size of the scale', () => {
  for (const f of ['styles.css', 'glass.css', 'hub.css', 'light.css']) {
    for (const [, v] of read(f).matchAll(/font-size:\s*([0-9.]+)rem/g)) {
      assert.ok(APPLE.has(Number(v)) || DISPLAY.has(Number(v)), `${f}: ${v}rem is not in the scale`);
    }
  }
});

test('on iPhone the root follows the system text size (Dynamic Type), only on touch screens', () => {
  const css = read('styles.css');
  assert.match(css, /@supports \(font: -apple-system-body\) \{\s*@media \(pointer: coarse\) and \(max-width: 760px\) \{\s*html \{ font: -apple-system-body; \}/);
});

test('"Aumentar contraste" has its own stylesheet, linked from index.html', () => {
  assert.match(read('index.html'), /contrast\.css" media="\(prefers-contrast: more\)"/);
  assert.match(read('contrast.css'), /--text-3: var\(--text\)/);
});
