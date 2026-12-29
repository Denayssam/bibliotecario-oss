// The site sends `style-src 'self'` (firebase.json): the browser drops every `style` ATTRIBUTE, so the
// bars of Investigación, the market panel and the founder card came out wrong in production. Styles go through CSSOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fakeNode = () => {
  const attrs = {};
  return { attrs, style: {}, setAttribute: (k, v) => { attrs[k] = v; }, append: () => {} };
};
globalThis.window = {}; // ui.js looks at it when loading
globalThis.document = { createElement: fakeNode, createElementNS: fakeNode };
const { el, svg } = await import('../../public/ui.js');

test('el() and svg() apply `style` through CSSOM, never as an attribute', () => {
  for (const node of [el('i', { style: 'width:40%', title: 't' }), svg('rect', { style: 'width:40%', title: 't' })]) {
    assert.equal(node.style.cssText, 'width:40%');
    assert.deepEqual(node.attrs, { title: 't' });
  }
});

test('nobody writes a style attribute by hand in the web', () => {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
  const bad = [];
  for (const f of fs.readdirSync(dir)) {
    // sw.js builds its own offline page, served without the site's headers.
    if (!/\.(js|html)$/.test(f) || f === 'sw.js') continue;
    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((line, i) => {
      if (/\sstyle=["'`]|<style[\s>]|setAttribute\(\s*['"]style['"]/.test(line)) bad.push(`public/${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], `La CSP los bloquea: ${bad.join(', ')}`);
});

test('GSAP y sus plugins: cdnjs solo en script-src, una versión exacta con SRI por archivo, cargados de forma perezosa desde motion.js', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const csp = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')).hosting.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
  const directives = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+(.*)/s).slice(0, 2)));
  assert.match(directives['script-src'], /https:\/\/cdnjs\.cloudflare\.com(\s|$)/);
  for (const [name, value] of Object.entries(directives)) if (name !== 'script-src') assert.doesNotMatch(value, /cdnjs/, `${name} no debe abrir cdnjs`);
  const motion = fs.readFileSync(path.join(root, 'public/motion.js'), 'utf8'); // the one loader: URLs and SRI live only here
  assert.match(motion, /const CDN = 'https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/gsap\/\d+\.\d+\.\d+\/';/, 'una sola versión exacta del CDN');
  const libs = [...motion.matchAll(/^\s{2}(\w+): \{ file: '([\w.]+\.min\.js)', integrity: '(sha384-[A-Za-z0-9+/]{64})' \},$/gm)].map((m) => m[1]);
  assert.deepEqual(libs.sort(), ['CustomEase', 'CustomWiggle', 'Draggable', 'DrawSVGPlugin', 'Flip', 'InertiaPlugin', 'MotionPathPlugin', 'ScrambleTextPlugin', 'gsap'].sort(),
    'cada archivo (core y 8 plugins) con su propio SRI sha384 de 64 caracteres base64');
  assert.equal(new Set([...motion.matchAll(/integrity: '(sha384-[^']+)'/g)].map((m) => m[1])).size, libs.length, 'cada archivo tiene un SRI distinto');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'), /gsap/i, 'GSAP no va en la carga inicial');
  // one URL and one SRI in the whole web: nobody copies the loader, and every plugin a screen asks for exists in it
  for (const f of fs.readdirSync(path.join(root, 'public')).filter((x) => x.endsWith('.js') && x !== 'motion.js')) {
    const code = fs.readFileSync(path.join(root, 'public', f), 'utf8');
    assert.doesNotMatch(code, /cdnjs.cloudflare.com|sha384-/, `public/${f} duplica el cargador de GSAP`);
    assert.doesNotMatch(code, /createElement\(\s*['"]script['"]/, `public/${f} no debe inyectar scripts por su cuenta`);
    for (const call of code.matchAll(/loadPlugins\(\[([^\]]*)\]\)/g)) {
      for (const [, name] of call[1].matchAll(/'(\w+)'/g)) assert.ok(libs.includes(name), `public/${f} pide un plugin que no existe: ${name}`);
    }
  }
});
