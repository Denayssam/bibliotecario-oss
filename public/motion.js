// Movement shared by the whole web: Foco's island, the entrances, the board, the flows, the charts and the bell. GSAP (and each of its
// plugins) is loaded lazily from cdnjs: exact version + SRI for EVERY file, and this is the only module that knows the URLs (the CSP opens
// cdnjs only in script-src; worker/test/csp.test.mjs fails if anyone else loads them). Nothing here blocks the first paint: without GSAP or
// without a plugin (offline, blocked) everything works, just without that animation. GSAP moves things through CSSOM, so it is compatible
// with `style-src 'self'`. Animate only transform, opacity and stroke-dashoffset: never blur, size or shadows.
// A screen asks only for the plugins it uses: `await loadPlugins(['Flip', 'Draggable'])`.
import { el, svg } from './ui.js';

const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.13.0/';
// File and SRI (sha384) of each piece. The key is also the global the script defines. If you change the version, recompute ALL the hashes.
const LIBS = {
  gsap: { file: 'gsap.min.js', integrity: 'sha384-HOvlOYPIs/zjoIkWUGXkVmXsjr8GuZLV+Q+rcPwmJOVZVpvTSXQChiN4t9Euv9Vc' },
  Flip: { file: 'Flip.min.js', integrity: 'sha384-lg3+EgIwmxYq9YD4ix279pdUEasqmOS17fF+2mI/NEg6JHkawYaWYpJ6nKZenPOy' },
  Draggable: { file: 'Draggable.min.js', integrity: 'sha384-IJ0us7IOIdtwqJI237hVYv2U3Qt2IL5AkFeroJOnvSYXbNLBxkQ9xQ2sdidcbzTr' },
  InertiaPlugin: { file: 'InertiaPlugin.min.js', integrity: 'sha384-hyQEhO+HeN2EhyXzCsnqdqptUcD/Mw8xhmmTdECpYOUUNLvSfImrkF05wdz+ncnh' },
  DrawSVGPlugin: { file: 'DrawSVGPlugin.min.js', integrity: 'sha384-hk4mr+NXgJSfCJFF+LKzt26e6ZekZmmXAesF9r58nbaoAqB/VAlvY4T8k2plkXf+' },
  MotionPathPlugin: { file: 'MotionPathPlugin.min.js', integrity: 'sha384-ZdcNM4JVCcTz+LG7hy3tkzchm/ljdYJcwthjW8G4vqAXApMm4ve+3ByX+RfrAlFt' },
  ScrambleTextPlugin: { file: 'ScrambleTextPlugin.min.js', integrity: 'sha384-QsPhgdP78a1erQNT34dj/oyh7uPCXUnT/FkptUa/56LnSGsbTBmdiAOfB7j+8K4A' },
  CustomEase: { file: 'CustomEase.min.js', integrity: 'sha384-JCMGAgtMgo/19ttIm8BSnUFxOA5KAxaKT7jZdTDtaL0df8+CHKRo9XFCmhsvUlXG' },
  CustomWiggle: { file: 'CustomWiggle.min.js', integrity: 'sha384-f//wUEyhrA7TxeRQgq5WVHz7oaPVMZXGy0Q15YPvAPL1x9+DQkPGOgUrT2HJWrRs' },
};
const NEEDS = { CustomWiggle: ['CustomEase'] }; // loaded and registered first
const scripts = new Map(); // name -> Promise<boolean> (each file is injected once)
const registered = new Set();

/** gsap if it is already here, else null (never loads). */
export const gs = () => window.gsap || null;
/** True when the system asks for less movement: callers jump to the final values. */
export const calm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
/** A plugin that is already loaded AND registered (never loads), else null. */
export const plugin = (name) => (registered.has(name) ? window[name] : null);

/** Injects one file once; resolves true when its global exists (false: offline, blocked, wrong hash). Never rejects. */
function inject(name) {
  if (!scripts.has(name)) {
    scripts.set(name, new Promise((resolve) => {
      if (window[name]) { resolve(true); return; }
      const { file, integrity } = LIBS[name];
      document.head.append(el('script', {
        src: CDN + file, integrity, crossorigin: 'anonymous', referrerpolicy: 'no-referrer',
        onload: () => resolve(!!window[name]), onerror: () => resolve(false),
      }));
    }));
  }
  return scripts.get(name);
}

/** Loads the GSAP core once; resolves to gsap, or null. Never rejects. */
export const loadGsap = async () => ((await inject('gsap')) ? gs() : null);

/**
 * Loads (and registers) the plugins a screen needs, after the core. Resolves to { Name: plugin | null }; a plugin that did not load is
 * null and the caller simply skips that animation. Never rejects, never blocks anything that did not await it.
 */
export async function loadPlugins(names) {
  const g = await loadGsap();
  if (!g) return Object.fromEntries(names.map((n) => [n, null]));
  const all = [...new Set(names.flatMap((n) => [...(NEEDS[n] || []), n]))].filter((n) => LIBS[n]);
  await Promise.all(all.map(inject));
  for (const n of all) {
    if (registered.has(n) || !window[n]) continue;
    try { g.registerPlugin(window[n]); registered.add(n); } catch { /* that one stays off */ }
  }
  return Object.fromEntries(names.map((n) => [n, plugin(n)]));
}

/** DrawSVG leaves `stroke-dasharray: <len>, 0.1px` after a full draw (clearProps does not remove it): put the stylesheet back in charge. */
export function clearDraw(node) {
  node.style.removeProperty('stroke-dasharray');
  node.style.removeProperty('stroke-dashoffset');
}

/**
 * Re-arranges items that keep their `data-flip-id` (Flip): they slide to the new place instead of jumping. `items()` returns the
 * elements of the container (call it with the OLD ones present); `rebuild()` swaps the DOM. New items fade in. Without Flip, or with
 * "reducir movimiento", it just rebuilds. Never throws, never leaves anything half-moved.
 */
export function flipSwap(items, rebuild) {
  const Flip = plugin('Flip');
  const g = gs();
  const before = Flip && g && !calm() ? [...items()] : [];
  if (!before.length) { rebuild(); return; }
  const state = Flip.getState(before);
  rebuild();
  const now = [...items()];
  if (!now.length) return;
  const settle = () => g.set(now, { clearProps: 'transform,opacity,willChange' });
  try {
    g.set(now, { willChange: 'transform' });
    Flip.from(state, {
      targets: now, duration: 0.45, ease: 'power2.inOut', scale: false, simple: true, onComplete: settle,
      onEnter: (els) => g.fromTo(els, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.3, clearProps: 'opacity,transform,willChange' }),
    });
  } catch (err) { console.error(err); settle(); }
}

// ---------- small entrances: cascade, soft fade, card -> ficha, the check of a closed task ----------
/** Rows/cards that enter one after another. Nothing happens without GSAP already loaded or with "reducir movimiento" (they are already there). */
export function rise(nodes, { y = 12, amount = 0.24 } = {}) {
  const g = gs();
  const list = [...nodes];
  if (!g || calm() || !list.length) return false;
  try { g.from(list, { opacity: 0, y, duration: 0.32, ease: 'power2.out', stagger: { amount }, clearProps: 'opacity,transform' }); } catch { g.set(list, { clearProps: 'opacity,transform' }); }
  return true;
}

/** From the skeleton to the real content: a soft fade of the whole screen (the opacity is cleared at the end). */
export function settleIn(node) {
  const g = gs();
  if (!g || calm() || !node) return false;
  try { g.fromTo(node, { opacity: 0 }, { opacity: 1, duration: 0.22, ease: 'power1.out', clearProps: 'opacity' }); } catch { g.set(node, { clearProps: 'opacity' }); }
  return true;
}

// The card of an app that was just tapped in Proyectos, and where it was: the ficha grows from there (transform only).
let handoff = null;
export function rememberCard(id, node) { handoff = { id, rect: node.getBoundingClientRect(), at: Date.now() }; }
/** The ficha's header grows from the card that was tapped (only if that tap was a moment ago and for the same app). */
export function growFromCard(id, target) {
  const g = gs();
  const h = handoff;
  handoff = null;
  if (!g || calm() || !h || h.id !== id || Date.now() - h.at > 4000 || !target?.isConnected) return false;
  const r = target.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  try {
    g.fromTo(target, { x: h.rect.left - r.left, y: h.rect.top - r.top, scaleX: h.rect.width / r.width, scaleY: h.rect.height / r.height, transformOrigin: '0 0', opacity: 0.55 },
      { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1, duration: 0.5, ease: 'power3.out', clearProps: 'transform,opacity,transformOrigin' });
  } catch { g.set(target, { clearProps: 'transform,opacity,transformOrigin' }); }
  return true;
}

const CHECK_PATH = 'M5 12.5l4.5 4.5L19 7';
/**
 * A task is closed: the check draws itself (DrawSVG) and the card slides off toward "Hecho". Resolves when it ends (never longer than ~0.7 s);
 * returns `undo()` to bring the card back if the save fails. Without GSAP or with "reducir movimiento" it resolves at once.
 */
export async function celebrateDone(card) {
  const g = gs();
  if (!g || calm() || !card?.isConnected) return () => {};
  const { DrawSVGPlugin } = await loadPlugins(['DrawSVGPlugin']);
  const path = svg('path', { d: CHECK_PATH });
  const mark = svg('svg', { class: 'done-check', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, path);
  card.append(mark);
  await new Promise((resolve) => {
    try {
      const tl = g.timeline({ onComplete: resolve });
      if (DrawSVGPlugin) tl.fromTo(path, { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.26, ease: 'power2.out' });
      else tl.from(mark, { opacity: 0, duration: 0.2 });
      tl.to(card, { x: 56, opacity: 0, duration: 0.24, ease: 'power2.in' }, '+=0.08');
      setTimeout(resolve, 900); // never wait longer than this
    } catch { resolve(); }
  });
  return () => { mark.remove(); g.set(card, { clearProps: 'transform,opacity' }); };
}

// ---------- lines that write themselves (Inicio: "Resumen de la semana") ----------
const TYPE_CPS = 90;      // characters per second
const TYPE_MAX_S = 1.1;   // a long line never takes longer than this
/**
 * Types `nodes` one after another (each node's current text is the final one; the core only, no plugin). Writes textContent, nothing else
 * (CSP-safe). onStart / onLine(node, i) run when each line starts / ends (to show its tag and buttons). Returns false (and touches nothing) without GSAP or with "reducir movimiento": the full text is already there.
 * The caller puts the full text in an aria-label: screen readers never hear the half-written line.
 */
export function typeLines(nodes, { onStart = null, onLine = null } = {}) {
  const g = gs();
  const list = [...nodes].filter((n) => n.textContent);
  if (!g || calm() || !list.length) return false;
  const tl = g.timeline();
  for (const [i, n] of list.entries()) {
    const full = n.textContent;
    const box = { n: 0 };
    n.textContent = '';
    n.classList.add('is-typing');
    tl.to(box, {
      n: full.length, duration: Math.min(TYPE_MAX_S, full.length / TYPE_CPS), ease: 'none',
      onStart: () => onStart?.(n, i),
      onUpdate: () => { n.textContent = full.slice(0, Math.round(box.n)); },
      onComplete: () => { n.textContent = full; n.classList.remove('is-typing'); onLine?.(n, i); },
    }, i ? '+=0.06' : 0);
  }
  return true;
}

// ---------- the bell: a short wiggle when something new asks for attention ----------
// The navigation fires window 'bell:attention' when the count of what needs attention goes up; the bell is the element with [data-bell].
const BELL = '[data-bell]';
const WIGGLE_EVERY_MS = 10000;
let lastWiggle = 0;
let wiggleEase = null;

async function wiggleBell() {
  if (calm() || Date.now() - lastWiggle < WIGGLE_EVERY_MS) return;
  const bell = document.querySelector(BELL);
  if (!bell) return;
  const { CustomWiggle } = await loadPlugins(['CustomWiggle']);
  const g = gs();
  if (!CustomWiggle || !g || !bell.isConnected) return;
  lastWiggle = Date.now();
  wiggleEase ??= CustomWiggle.create('bellWiggle', { wiggles: 6, type: 'easeOut' });
  g.fromTo(bell, { rotation: 0 }, { rotation: 16, duration: 0.7, ease: wiggleEase, transformOrigin: '50% 15%', clearProps: 'transform,transformOrigin' });
}

let wiggleOn = false;
/** Starts listening for 'bell:attention' (once). Called when this module loads. */
export function wiggleOnAttention() {
  if (wiggleOn || typeof window === 'undefined' || !window.addEventListener) return;
  wiggleOn = true;
  window.addEventListener('bell:attention', () => { wiggleBell().catch(() => {}); });
}
wiggleOnAttention();
