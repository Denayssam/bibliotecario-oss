// `node.replaceChildren(a, null)` writes the text "null" (it happened three times: "nullnull" under the greeting of
// Inicio). The fix is `fill(node, ...kids)` in ui.js, which flattens and drops null, undefined and false.
// Criterion: a call is SUSPECT when it has more than one top-level argument (any of them may be null). Safe: no arguments, one
// argument (a node, or a spread such as `...[a, b].filter(Boolean)`), or `fill(`. EVERY file in public/ is guarded: a suspect call
// fails the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');

/** Top-level argument count of the call whose "(" is at `open`. Skips strings, template literals and nested brackets. */
export function argCount(src, open) {
  let depth = 0, args = 0, any = false, quote = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++; else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; any = true; continue; }
    if (c === '(' || c === '[' || c === '{') { depth++; if (depth > 1) any = true; continue; }
    if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) return any ? args + 1 : 0; continue; }
    if (c === ',' && depth === 1) { args++; continue; }
    if (!/\s/.test(c)) any = true;
  }
  return -1;
}

const scan = () => {
  const found = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/\.replaceChildren\(/g)) {
      const open = m.index + m[0].length - 1;
      if (argCount(src, open) > 1) found.push({ file: f, line: src.slice(0, m.index).split('\n').length });
    }
  }
  return found;
};

test('argCount cuenta argumentos de primer nivel', () => {
  const n = (s) => argCount(s, s.indexOf('('));
  assert.equal(n('f()'), 0);
  assert.equal(n('f(a)'), 1);
  assert.equal(n('f(a, b)'), 2);
  assert.equal(n("f(el('p', {}, 'x, y'), null)"), 2);
  assert.equal(n('f(...[a, b].filter(Boolean))'), 1);
  assert.equal(n('f(`a, ${b(c, d)}`)'), 1);
});

test('ningún archivo de public/ usa replaceChildren con varios argumentos (usa fill)', () => {
  const bad = scan();
  assert.deepEqual(bad, [], `replaceChildren con varios argumentos escribe "null": usa fill() de ui.js. ${bad.map((s) => `${s.file}:${s.line}`).join(', ')}`);
});
