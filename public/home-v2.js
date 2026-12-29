// Inicio: tres tarjetas de numero grande y los anillos "Cierra tus anillos" (tareas y foco del dia), mas la
// entrada animada con GSAP. Los numeros salen de datos que ya existen (home-rules.js); nada inventado. El tercer anillo de la
// referencia (reuniones) NO aplica: `ringsSvg` acepta hasta 3 anillos para cuando exista un tercer dato real.
// Movimiento: solo transform, opacity y stroke-dashoffset (los numeros se revelan con ScrambleText); sin GSAP, o con "reducir movimiento", se ve el estado final.
import { el, svg, fill } from './ui.js';
import { hoursLabel } from './focus-rules.js';
import { personOf } from './people-rules.js';
import { homeNumbers, GOAL_CHOICES, DEFAULT_GOAL_MIN, goalOrDefault } from './home-rules.js';
import { gs, calm, plugin, loadPlugins } from './motion.js';

// The big numbers reveal with ScrambleText: ask for it as soon as a screen with numbers is imported (small, lazy, never blocks the paint).
if (typeof document !== 'undefined') loadPlugins(['ScrambleTextPlugin']);

// ---------- the daily focus goal (per person, this browser; it did not exist before) ----------
const GOAL_KEY = 'bibliotecario.focus.goal:';
const memory = new Map();
export function readGoal(person) {
  try { const v = Number(localStorage.getItem(GOAL_KEY + person)); if (v) return goalOrDefault(v); } catch { /* blocked */ }
  return goalOrDefault(memory.get(person) ?? DEFAULT_GOAL_MIN);
}
const saveGoal = (person, min) => { memory.set(person, min); try { localStorage.setItem(GOAL_KEY + person, String(min)); } catch { /* private mode */ } };

// ---------- rings ----------
const SIZE = 200;
const WIDTH = 15;
const RADII = [86, 66, 46]; // outer → inner; a third ring would go here

/** Concentric rings. items: [{ id, frac 0..1, color (css var) }]. The circle length rides on data-* for the entrance animation. */
export function ringsSvg(items, label) {
  const c = SIZE / 2;
  const rings = items.slice(0, RADII.length).map((it, i) => {
    const r = RADII[i];
    const len = 2 * Math.PI * r;
    const final = len * (1 - it.frac);
    return svg('g', { class: `ring ring-${it.id}`, transform: `rotate(-90 ${c} ${c})` },
      svg('circle', { class: 'ring-track', cx: c, cy: c, r, fill: 'none', 'stroke-width': WIDTH }),
      it.frac > 0 ? svg('circle', {
        class: 'ring-bar', cx: c, cy: c, r, fill: 'none', 'stroke-width': WIDTH, 'stroke-linecap': 'round',
        'stroke-dasharray': len.toFixed(2), 'stroke-dashoffset': final.toFixed(2), 'data-len': len.toFixed(2), 'data-final': final.toFixed(2),
      }) : null);
  });
  return svg('svg', { class: 'rings-svg', viewBox: `0 0 ${SIZE} ${SIZE}`, role: 'img', 'aria-label': label }, rings.filter(Boolean));
}

/**
 * The rings card (title, rings, centre word and legend): Inicio's "Cierra tus anillos" and each app's header. `items` = ringsSvg items;
 * `legend` = [{ id (ring id: colours the dot), name, text, extra (node or null) }].
 */
export function ringsCard({ title, items, label, center, legend }) {
  return el('div', { class: 'hv-rings' },
    el('h2', { class: 'hv-title' }, title),
    el('div', { class: 'hv-rings-body' },
      el('div', { class: 'hv-rings-art' }, ringsSvg(items, label), el('span', { class: 'hv-rings-center' }, el('strong', {}, center))),
      el('ul', { class: 'hv-legend' }, legend.map((l) => el('li', { class: `lg-${l.id}` }, el('span', { class: 'lg-dot' }),
        el('div', {}, el('strong', {}, l.name), el('span', { class: 'lg-text' }, l.text), l.extra))))));
}

// ---------- cards ----------
/** A big-number card. `count` = { n } marks a number that the entrance scrambles into `text` (the text IS the final value; `fmt` is only a label of how it was written); null = it just shows `text`. */
export function statCard({ href = null, label, count = null, text, of = null, sub, tone = '' }) {
  const num = el('span', { class: 'hv-num', 'data-count': count ? String(count.n) : null }, text);
  return el(href ? 'a' : 'div', { class: `hv-stat ${tone}`.trim(), href },
    el('span', { class: 'hv-label' }, label),
    el('span', { class: 'hv-value' }, num, of ? el('span', { class: 'hv-of' }, of) : null),
    el('span', { class: 'hv-sub' }, sub));
}

/** A row of big-number cards (3 or 4; each `count`/`text` as in statCard). Stacked layout: label, number, sub-line. */
export const statRow = (cards) => el('div', { class: `hv-statrow hv-stacked hv-n${Math.min(cards.length, 4)}` }, cards.map(statCard));

const minutesText = (m) => hoursLabel(m);

/** Section with the day's rings and the three big cards. Repaints itself when the goal changes (without animating). */
export function homeHero(ctx, { tasks, focusDocs }) {
  const person = personOf(ctx.user.email);
  const root = el('section', { class: 'hv-hero' });
  let editing = false;

  const paint = () => {
    const n = homeNumbers({ tasks, focusDocs, person, assignee: person || 'cualquiera', goalMin: person ? readGoal(person) : DEFAULT_GOAL_MIN });
    const t = n.tasks, f = n.focus;
    const goalSel = el('select', { class: 'hv-goal-select', 'aria-label': 'Meta de foco diaria' },
      (GOAL_CHOICES.includes(f.goal) ? GOAL_CHOICES : [...GOAL_CHOICES, f.goal].sort((a, b) => a - b)).map((m) => el('option', { value: m, selected: m === f.goal }, hoursLabel(m))));
    goalSel.value = String(f.goal);
    goalSel.addEventListener('change', () => { saveGoal(person, Number(goalSel.value)); editing = false; paint(); });
    goalSel.addEventListener('blur', () => { editing = false; paint(); });
    const goalLine = el('span', { class: 'hv-goal' }, 'meta: ', editing ? goalSel : hoursLabel(f.goal), ' ',
      person && !editing ? el('button', { type: 'button', class: 'hv-link', onclick: () => { editing = true; paint(); root.querySelector('.hv-goal-select')?.focus(); } }, '(cámbiala)') : null);

    fill(root,
      ringsCard({
        title: 'Cierra tus anillos', center: 'Hoy',
        items: [{ id: 'tasks', frac: t.frac }, { id: 'focus', frac: f.frac }],
        label: `Hoy: ${t.empty ? 'sin tareas para hoy' : `${t.done} de ${t.total} tareas`}; foco ${minutesText(f.minutes)} de ${hoursLabel(f.goal)}`,
        legend: [
          { id: 'tasks', name: 'Tareas', text: t.empty ? 'sin tareas para hoy' : `${t.done} de ${t.total} hechas hoy` },
          { id: 'focus', name: 'Foco', text: `${minutesText(f.minutes)} de ${hoursLabel(f.goal)}`, extra: goalLine },
        ],
      }),
      el('div', { class: 'hv-stats' },
        statCard({
          href: '#/tareas', label: 'Hechas hoy', count: { n: t.done, fmt: 'int' }, text: String(t.done), of: t.empty ? null : ` / ${t.total}`,
          sub: t.empty ? 'sin tareas para hoy' : `${t.dueToday} vencen hoy`, tone: 'hv-accent',
        }),
        statCard({
          label: 'Foco hoy', count: { n: f.minutes, fmt: 'hours' }, text: minutesText(f.minutes),
          sub: `${f.sessions} ${f.sessions === 1 ? 'sesión' : 'sesiones'}`,
        }),
        statCard({
          href: '#/tareas', label: 'Vencidas', count: { n: t.overdue, fmt: 'int' }, text: String(t.overdue),
          sub: t.overdue ? 'toca ponerse al día' : 'nada atrasado', tone: t.overdue ? 'hv-alert' : '',
        })));
  };
  paint();
  return root;
}

// ---------- entrance (GSAP, from motion.js) ----------
const counted = new Set(); // the numbers of each screen reveal only the first time per page load
const entered = new Set(); // enterView: each screen plays its entrance once per page load

const DIGITS = '0123456789';
const SCRAMBLE_S = 0.7;

/** The view fades in, `cards` enter staggered (the whole stagger takes .24 s, however many) and the rings fill. */
function play(g, view, cards) {
  g.set(cards, { willChange: 'transform,opacity' });
  g.fromTo(view, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.26, ease: 'power2.out', clearProps: 'opacity,transform' });
  g.from(cards, { opacity: 0, y: 14, duration: 0.34, ease: 'power2.out', stagger: { amount: 0.24 }, clearProps: 'opacity,transform,willChange' });
  for (const bar of view.querySelectorAll('.ring-bar')) {
    g.fromTo(bar, { strokeDashoffset: Number(bar.dataset.len) }, { strokeDashoffset: Number(bar.dataset.final), duration: 0.9, delay: 0.12, ease: 'power3.out', clearProps: 'strokeDashoffset' });
  }
}

/**
 * [data-count] numbers reveal with ScrambleText (digits only, 0.7 s), once per `key` per page load. The final text is exactly the one the
 * card already shows ("US$", " h", " %" included): only the run from the first to the last digit is scrambled, the rest stays put.
 * Without the plugin (still loading, offline) nothing moves and the final numbers are already there.
 */
function revealNumbers(g, view, key) {
  const Scramble = plugin('ScrambleTextPlugin');
  if (!Scramble || counted.has(key)) return;
  counted.add(key);
  for (const n of view.querySelectorAll('[data-count]')) {
    const final = n.textContent;
    const m = /^(\D*)(\d[\s\S]*\d|\d)(\D*)$/.exec(final);
    if (!(Number(n.dataset.count) > 0) || !m) continue;
    const [, pre, run, post] = m;
    const target = el('span', { class: 'hv-run' }, run);
    n.replaceChildren(...[pre && document.createTextNode(pre), target, post && document.createTextNode(post)].filter(Boolean));
    const done = () => { n.textContent = final; };
    g.to(target, { duration: SCRAMBLE_S, ease: 'none', scrambleText: { text: run, chars: DIGITS, speed: 0.8, tweenLength: false }, onComplete: done, onInterrupt: done });
  }
}

/** Marks a view as part of the screen style (glass surfaces, shared rules in glass.css). */
export function v2View(view, ...extra) {
  view.classList.add('v2-view', ...extra);
}

/**
 * The view an entrance should move. Normally `view` itself. If a background repaint (route({refresh:true})) finished before this
 * screen's first render and swapped itself in, `view` is already out of the page: then the entrance goes to the live view, but only
 * if it is the same route (data-hash, stamped by route()). null = nothing to animate (the user already left). A repaint view ("settled")
 * never enters on its own: it only receives the entrance of the first render it replaced.
 */
function liveOf(view) {
  if (view.classList.contains('settled')) return null; // a repaint never animates itself (it renders off-screen, then swaps in)
  if (view.isConnected) return view;
  const live = document.querySelector('#content > .view');
  return live && live.dataset.hash === view.dataset.hash ? live : null;
}

/** Runs the entrance; whatever happens, the content ends visible (opacity 1, no leftover transform). */
function safePlay(g, view, cards) {
  try { play(g, view, cards); } catch (err) {
    console.error(err);
    g.killTweensOf([view, ...cards]);
    g.set([view, ...cards], { clearProps: 'opacity,transform,willChange' });
    return false;
  }
  return true;
}

/**
 * Plays the entrance of Inicio on a view that was just filled: the view fades in, the cards enter staggered, the numbers
 * scramble into place (first time only) and the rings fill. Returns true if it moved anything. No-op without GSAP already loaded (the content is
 * complete and visible meanwhile) or with "reducir movimiento": then the final values are already on screen.
 */
export function enterHome(view) {
  const g = gs();
  const live = g && !calm() ? liveOf(view) : null;
  if (!live) return false;
  const hero = live.querySelector('.hv-hero');
  const blocks = [...live.children].filter((n) => n !== hero);
  if (!safePlay(g, live, [...(hero ? hero.querySelectorAll('.hv-rings, .hv-stat') : []), ...blocks])) return false;
  revealNumbers(g, live, 'home');
  return true;
}

/**
 * The same entrance for the other screens: the first `max` elements that match `selector`, in page order, enter staggered; the
 * numbers scramble into place; all of it ONCE per `key` per page load (going back to the screen, or a repaint in place, shows the final state
 * at once). Same rules as enterHome: no GSAP yet or reduced motion = nothing moves.
 */
export function enterView(view, { key, selector, max = 24 }) {
  const g = gs();
  if (!g || calm() || entered.has(key)) return false;
  const live = liveOf(view);
  if (!live) return false;
  entered.add(key);
  if (!safePlay(g, live, [...live.querySelectorAll(selector)].slice(0, max))) return false;
  revealNumbers(g, live, key);
  return true;
}
