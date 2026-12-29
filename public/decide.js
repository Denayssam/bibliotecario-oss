// Decidir (#/decidir[/<id>][?lote=<tipo>|?vigentes=1]): una decisión a la vez, con todo su contexto, y un toque para cada
// respuesta. La fila la arma brief-rules.js (la misma del Resumen);
// cada acción es una escritura normal (decide-actions.js) con Deshacer. Teclado: 1 a 4 eligen una opción, H hecha, D próxima semana,
// N ya no aplica, → salta, Esc sale. Las letras solo valen aquí (se atrapan antes que los atajos de siempre).
import { el, fill, toast, skeleton, withMic, goButton } from './ui.js';
import { icon } from './icons.js';
import { myAssignee, taskAppName } from './tasks.js';
import { brief, urgencyWhy, cardTitle, classifyTask, actOf, isRecommended, ACTS } from './brief-rules.js';
import { contextPanel, loadBriefData, recoLine } from './brief.js';
import { recordDecision, markDone, notApplicable, postpone, restoreDue, reopen } from './decide-actions.js';
import { ringsSvg, v2View } from './home-v2.js';
import { gs, calm, celebrateDone } from './motion.js';
import { loadNotice } from './error-report.js';
import { tx, txn } from './i18n.js';

const plural = (n, one, many) => txn(n, `{n} ${one}`, `{n} ${many}`);
const session = { decided: 0, startedAt: 0 }; // lo de esta pasada (se reinicia al volver a entrar desde el Resumen)
let keyHandler = null;

/** Parte la dirección: { id, lote, vigentes }. */
export function parseDecideHash(hash) {
  const m = /^#\/decidir(?:\/([A-Za-z0-9_-]+))?(?:\?(.*))?$/.exec(hash || '');
  if (!m) return null;
  const q = new URLSearchParams(m[2] || '');
  return { id: m[1] || null, lote: q.get('lote'), vigentes: q.get('vigentes') === '1', tipo: q.get('tipo') };
}

/** La fila según la dirección: un lote, las viejas, o la fila normal (con `id` primero si se pidió uno). */
export function queueFor(b, { id, lote, vigentes, tipo }, tasks) {
  // Default: the decisions first, then everything else that is not a batch, stale or for later.
  const main = [...b.decisionQueue, ...b.queue.filter((t) => !b.decisionQueue.includes(t))];
  const ofType = tipo === 'decisiones' ? b.decisionQueue : ACTS.some((a) => a.id === tipo) ? b.queue.filter((t) => classifyTask(t) === tipo) : null;
  let q = lote ? (b.batches.find((x) => x.act.id === lote)?.tasks || []) : vigentes ? b.stale : ofType || main;
  if (id) {
    const t = q.find((x) => x.id === id) || tasks.find((x) => x.id === id && x.status !== 'hecha');
    if (t) q = [t, ...q.filter((x) => x.id !== id)];
  }
  return q;
}

function stopKeys() { if (keyHandler) window.removeEventListener('keydown', keyHandler, true); keyHandler = null; }

export async function renderDecide(view, ctx, hash = location.hash) {
  stopKeys();
  v2View(view, 'decide-page');
  fill(view, el('div', { class: 'dc' }, skeleton({ lines: 6 })));
  const want = parseDecideHash(hash) || {};
  const data = await loadBriefData(ctx.db);
  if (data.failed.includes(tx('las tareas'))) { fill(view, el('div', { class: 'dc' }, loadNotice(data.failed, () => renderDecide(view, ctx, hash)))); return; }
  const b = brief({ tasks: data.tasks, notes: data.notes, person: myAssignee(ctx.user.email), email: ctx.user.email });
  const queue = queueFor(b, want, data.tasks);
  session.decided = 0; session.startedAt = Date.now();
  const stats = { ...b.stats };
  const total = queue.length;
  let at = 0;
  const route = location.hash;

  const bar = el('div', { class: 'dc-progress', role: 'progressbar', 'aria-label': tx('Avance de la fila'), 'aria-valuemin': '0', 'aria-valuemax': String(total) }, el('span', { class: 'dc-progress-fill' }));
  const count = el('span', { class: 'dc-count' });
  const decided = el('span', { class: 'dc-decided' });
  const stage = el('div', { class: 'dc-stage', 'aria-live': 'polite' });
  const top = el('header', { class: 'dc-top' },
    goButton('#/resumen', tx('Salir'), { class: 'ghost dc-exit', 'aria-label': tx('Salir al Resumen (Esc)') }),
    el('div', { class: 'dc-meter' }, bar, el('div', { class: 'dc-meter-text' }, count, decided)));
  fill(view, el('div', { class: 'dc' }, top, stage));

  function setProgress() {
    const done = Math.min(at, total);
    const fillNode = bar.firstChild;
    fillNode.style.width = `${total ? (done / total) * 100 : 100}%`; // CSSOM: allowed by the CSP
    bar.setAttribute('aria-valuenow', String(done));
    count.textContent = total ? tx('{n} de {total}', { n: Math.min(at + 1, total), total }) : '';
    decided.textContent = session.decided ? tx('{closed} en esta pasada', { closed: plural(session.decided, 'cerrada', 'cerradas') }) : '';
  }

  /** Corre una acción sobre la tarjeta de ahora: animación, escritura, Deshacer y la siguiente. */
  async function act(card, run, message, undo, { closes = true } = {}) {
    card.querySelectorAll('button, textarea').forEach((n) => { n.disabled = true; });
    const restore = await celebrateDone(card);
    try { await run(); } catch (err) {
      console.error(err);
      restore();
      card.querySelectorAll('button, textarea').forEach((n) => { n.disabled = false; });
      toast(tx('No se pudo guardar. Revisa tu conexión e inténtalo otra vez.'));
      return;
    }
    const step = closes ? 1 : 0; // "Próxima semana" moves it, it does not close it: it does not count in the ring
    session.decided += step;
    stats.closedToday += step;
    const index = at;
    toast(message, undo ? { action: { label: tx('Deshacer'), run: async () => {
      try { await undo(); session.decided = Math.max(0, session.decided - step); stats.closedToday = Math.max(0, stats.closedToday - step); at = index; show(); } catch { toast(tx('No se pudo deshacer.')); }
    } } } : {});
    at += 1;
    show();
  }

  function card(t) {
    const a = actOf(classifyTask(t));
    const node = el('article', { class: `dc-card act-${a.id}` });
    const why = urgencyWhy(t);
    const options = Array.isArray(t.options) ? t.options : [];
    const note = el('textarea', { rows: 2, maxlength: 1800, class: 'dc-note', placeholder: options.length ? tx('O escribe otra respuesta… (puedes dictarla)') : tx('Qué decidiste o qué hiciste (opcional; puedes dictarlo)'), 'aria-label': tx('Tu decisión') });
    const decide = (text) => act(node, () => recordDecision(ctx, t, text), tx('Decidido: {text}', { text: text.length > 40 ? `${text.slice(0, 39)}…` : text }), () => reopen(ctx, t));
    const save = el('button', { type: 'submit' }, tx('Guardar y cerrar'));
    const form = el('form', { class: 'dc-form', onsubmit: (e) => {
      e.preventDefault();
      const text = note.value.trim();
      if (text) decide(text); else act(node, () => markDone(ctx, t), tx('Hecha'), () => reopen(ctx, t));
    } }, withMic(note), save);
    fill(node,
      el('div', { class: 'dc-eyebrow' }, el('span', { class: `bf-act act-${a.id}` }, a.one), el('span', {}, taskAppName(ctx.projects, t.projectId)), why.length ? el('span', { class: 'muted' }, why.join(' · ')) : null),
      el('h1', { class: 'dc-title' }, cardTitle(t)),
      t.recommendation ? recoLine(t.recommendation) : null,
      options.length ? el('div', { class: 'dc-options', role: 'group', 'aria-label': tx('Opciones') }, options.map((o, i) => el('button', {
        type: 'button', class: `dc-option${isRecommended(t, o) ? ' is-reco' : ''}`, 'data-option': String(i + 1), onclick: () => decide(o),
      }, el('kbd', {}, String(i + 1)), el('span', {}, o)))) : null,
      contextPanel(t, { ...data, projects: ctx.projects, reco: false }),
      form,
      el('div', { class: 'dc-actions' },
        el('button', { type: 'button', class: 'ghost', 'data-dc': 'h', onclick: () => act(node, () => markDone(ctx, t), tx('Hecha'), () => reopen(ctx, t)) }, icon('check'), tx('Ya está hecha'), el('kbd', {}, 'H')),
        el('button', { type: 'button', class: 'ghost', 'data-dc': 'd', onclick: () => act(node, () => postpone(ctx, t, 7), tx('Vuelve la próxima semana'), () => restoreDue(ctx, t), { closes: false }) }, icon('clock'), tx('Próxima semana'), el('kbd', {}, 'D')),
        el('button', { type: 'button', class: 'ghost', 'data-dc': 'n', onclick: () => act(node, () => notApplicable(ctx, t), tx('Cerrada: ya no aplica'), () => reopen(ctx, t)) }, icon('close'), tx('Ya no aplica'), el('kbd', {}, 'N')),
        el('button', { type: 'button', class: 'ghost', 'data-dc': 'next', onclick: () => { at += 1; show(); } }, tx('Saltar'), el('kbd', {}, '→')),
        el('a', { class: 'tn-link', href: `#/tarea/${t.id}` }, tx('Abrir la tarea completa'))));
    return node;
  }

  function finished() {
    const frac = Math.min(1, stats.closedToday / stats.goal);
    const minutes = Math.max(1, Math.round((Date.now() - session.startedAt) / 60000));
    const done = el('div', { class: 'dc-done' },
      el('div', { class: 'bf-ring dc-done-ring' }, ringsSvg([{ id: 'move', frac }], tx('Hoy: {n} de {goal}', { n: stats.closedToday, goal: stats.goal })),
        el('span', { class: 'bf-ring-center' }, el('strong', {}, String(stats.closedToday)), el('span', {}, tx('hoy')))),
      el('h1', { class: 'dc-title' }, session.decided ? (total && at >= total ? tx('Fila al día.') : tx('Buen avance.')) : tx('Nada por decidir aquí.')),
      el('p', { class: 'dc-done-sub' }, session.decided
        ? `${tx('Cerraste {closed} en {minutes}.', { closed: plural(session.decided, 'pendiente', 'pendientes'), minutes: plural(minutes, 'minuto', 'minutos') })}${frac >= 1 ? tx(' La meta del día está cumplida.') : ''}`
        : tx('Lo de esta fila ya está resuelto.')),
      el('div', { class: 'dc-actions' },
        goButton('#/resumen', tx('Volver al resumen')),
        want.lote || want.vigentes || want.tipo ? goButton('#/decidir', tx('Seguir con la fila principal'), { class: 'ghost' }) : null,
        !want.lote ? b.batches.map((x) => goButton(`#/decidir?lote=${x.act.id}`, tx('{act}: {n} uno por uno', { act: x.act.label, n: x.tasks.length }), { class: 'ghost' })) : null,
        !want.vigentes && b.stale.length ? goButton('#/decidir?vigentes=1', tx('¿Siguen vigentes? ({n})', { n: b.stale.length }), { class: 'ghost' }) : null));
    fill(stage, done);
    const g = gs();
    if (g && !calm()) { try { g.from(done.children, { opacity: 0, y: 16, duration: 0.4, ease: 'power3.out', stagger: 0.08, clearProps: 'opacity,transform' }); } catch { /* it is already visible */ } }
  }

  function show() {
    setProgress();
    if (at >= total) { finished(); return; }
    const node = card(queue[at]);
    fill(stage, node);
    const g = gs();
    if (g && !calm()) { try { g.from(node, { opacity: 0, y: 18, duration: 0.32, ease: 'power3.out', clearProps: 'opacity,transform' }); } catch { /* visible anyway */ } }
    node.querySelector('.dc-title')?.focus?.();
  }

  // Las teclas de esta pantalla van antes que los atajos de siempre (shortcuts.js escucha en document; esto, en window y en captura).
  keyHandler = (e) => {
    if (location.hash !== route) { stopKeys(); return; }
    const t = e.target;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open], .search-overlay')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); location.hash = '#/resumen'; return; }
    if (typing) return;
    const current = stage.querySelector('.dc-card');
    if (!current) return;
    const press = (sel) => { const n = current.querySelector(sel); if (n && !n.disabled) { e.preventDefault(); e.stopPropagation(); n.click(); } };
    const k = e.key.toLowerCase();
    if (/^[1-4]$/.test(k)) press(`[data-option="${k}"]`);
    else if (k === 'h') press('[data-dc="h"]');
    else if (k === 'd') press('[data-dc="d"]');
    else if (k === 'n') press('[data-dc="n"]');
    else if (e.key === 'ArrowRight') press('[data-dc="next"]');
  };
  window.addEventListener('keydown', keyHandler, true);
  window.addEventListener('hashchange', () => { if (location.hash !== route) stopKeys(); }, { once: true });
  show();
}
