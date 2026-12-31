// Resumen ejecutivo (#/resumen): no las tareas una por una, sino las siguientes decisiones, lo que espera a cada persona y lo que
// viene después; cada pendiente dice de dónde viene.
// Qué entra y en qué orden lo decide brief-rules.js (puro, probado). Aquí solo se dibuja y se llama a decide-actions.js.
import { el, fill, toast, skeleton, pageHead, gtDay, emptyState, goButton } from './ui.js';
import { TZ } from './dates.js';
import { icon } from './icons.js';
import { loadNotes, authorName } from './notes.js';
import { loadTasks, taskAppName, myAssignee, noteToTask } from './tasks.js';
import { loadPrs, prItems } from './prs.js';
import { prsFor } from './github-rules.js';
import { personLabel, isOwner, owner } from './people-rules.js';
import { brief, taskContext, urgencyWhy, cardTitle, classifyTask, actOf, dayLabel, isRecommended, STALE_DAYS, LATER_DAYS } from './brief-rules.js';
import { sourceKindLabel } from './task-rules.js';
import { v2View, enterView } from './home-v2.js';
import { skyline, skylineNote } from './skyline.js';
import { rise, celebrateDone } from './motion.js';
import { closeBatch, reopen, markDone, notApplicable, postpone, restoreDue, recordDecision } from './decide-actions.js';
import { softFail, loadNotice } from './error-report.js';
import { tx, txn, locale } from './i18n.js';

const plural = (n, one, many) => txn(n, `{n} ${one}`, `{n} ${many}`);
const appHref = (id) => (id && !id.startsWith('_') ? `#/p/${encodeURIComponent(id)}` : null);

/** Lee lo que el resumen necesita. Una lectura que falla se dice: un resumen vacío solo puede significar "no hay nada". */
export async function loadBriefData(db) {
  const failed = [];
  const [tasks, notes, prs] = await Promise.all([
    loadTasks(db).catch((err) => { console.error(err); failed.push(tx('las tareas')); return []; }),
    loadNotes(db).catch(softFail([], tx('las notas'))),
    loadPrs(db).catch(() => []),
  ]);
  return { tasks, notes, prs, failed };
}

// ---------- pieces ----------
const actChip = (act) => el('span', { class: `bf-act act-${act.id}` }, act.one);

/** La recomendación que dejó el asistente al crear la tarea (es su opinión, no un hecho). */
export const recoLine = (text) => el('p', { class: 'bf-reco' }, el('strong', {}, tx('Recomendación del asistente: ')), text);

/** "De dónde viene": la fuente, quién y cuándo, el porqué y lo que pasaba en la app esos días. Lo usan las tarjetas, Decidir y #/tarea/<id>. */
export function contextPanel(t, { notes = [], projects = [], prs = [], compact = false, reco = true } = {}) {
  const c = taskContext(t, { notes, appName: (id) => taskAppName(projects, id), nameOf: authorName });
  const src = c.source;
  const createdLine = [
    c.created.day && `${tx('Creada el {day}', { day: dayLabel(c.created.day) })}${c.created.days ? tx(' (hace {d})', { d: plural(c.created.days, 'día', 'días') }) : tx(' (hoy)')}`,
    c.created.by && tx('por {who}', { who: c.created.by }),
    c.created.via,
  ].filter(Boolean).join(' ');
  const linked = prsFor(prs, `tarea:${t.id}`, [t.receipt?.links, ...c.links].filter(Boolean).join(' '));
  return el('div', { class: `bf-context${compact ? ' is-compact' : ''}` },
    el('dl', { class: 'bf-facts' },
      el('dt', {}, tx('De dónde viene')),
      el('dd', {}, src
        ? [src.url ? el('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, src.label) : src.label,
          el('span', { class: 'muted' }, ` · ${sourceKindLabel(src.kind)}${src.date ? tx(', del {day}', { day: dayLabel(src.date) }) : ''}`), src.inferred ? el('span', { class: 'bf-unverified' }, tx('deducido del texto')) : null]
        : el('span', { class: 'muted' }, tx('No se guardó la fuente.'))),
      el('dt', {}, tx('Cuándo y quién')),
      el('dd', {}, createdLine || tx('Sin fecha')),
      el('dt', {}, 'App'),
      el('dd', {}, appHref(t.projectId) ? el('a', { href: appHref(t.projectId) }, c.app) : c.app),
      c.decided ? [el('dt', {}, tx('Cerrada')), el('dd', {}, `${tx('el {day}', { day: dayLabel(c.decided.day) })}${c.decided.by ? tx(' por {who}', { who: c.decided.by }) : ''}`)] : null,
      c.replies ? [el('dt', {}, tx('Respuestas')), el('dd', {}, el('a', { href: `#/tarea/${t.id}` }, `${plural(c.replies, 'respuesta', 'respuestas')}${c.lastReplyDay ? tx(', la última el {day}', { day: dayLabel(c.lastReplyDay) }) : ''}`))] : null),
    c.context ? el('p', { class: 'bf-why' }, c.context)
      : compact ? null : el('p', { class: 'bf-why muted' }, tx('Esta tarea no trae su porqué guardado. Lo de arriba se armó con su texto, su fecha y las notas de la app de esos días.')),
    reco && c.recommendation ? recoLine(c.recommendation) : null,
    c.links.length ? el('ul', { class: 'bf-links' }, c.links.map((u) => el('li', {}, el('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u.replace(/^https:\/\//, ''))))) : null,
    linked.length ? el('div', { class: 'bf-prs' }, el('h4', {}, tx('En GitHub')), prItems(linked)) : null,
    !compact && c.related.length ? el('div', { class: 'bf-related' }, el('h4', {}, tx('Lo que pasaba en {app} esos días', { app: c.app })),
      el('ul', {}, c.related.map((n) => el('li', {}, el('span', { class: 'muted small' }, `${dayLabel(n.date)}${n.by ? ` · ${n.by}` : ''}`), el('p', {}, n.text))))) : null);
}

/** Una decisión en tarjeta: tipo, app, por qué ahora, de dónde viene y los botones. */
function decisionCard(ctx, data, t, i, onChange) {
  const act = actOf(classifyTask(t));
  const why = urgencyWhy(t);
  const card = el('article', { class: `bf-card act-${act.id}`, 'data-flip-id': t.id });
  const open = el('details', { class: 'bf-more' }, el('summary', {}, tx('De dónde viene')), contextPanel(t, { ...data, projects: ctx.projects, reco: !(Array.isArray(t.options) && t.options.length) }));
  const busy = (on) => card.querySelectorAll('button').forEach((b) => { b.disabled = on; });
  async function act2(run, message, undo) {
    busy(true);
    try {
      const restore = await celebrateDone(card);
      try { await run(); } catch (err) { restore(); throw err; }
      toast(message, undo ? { action: { label: tx('Deshacer'), run: async () => { await undo(); onChange(); } } } : {});
      onChange();
    } catch (err) {
      console.error(err);
      busy(false);
      toast(tx('No se pudo guardar. Revisa tu conexión e inténtalo otra vez.'));
    }
  }
  fill(card,
    el('div', { class: 'bf-card-head' }, el('span', { class: 'bf-rank' }, String(i + 1)), actChip(act),
      el('span', { class: 'bf-app' }, taskAppName(ctx.projects, t.projectId)), why.length ? el('span', { class: 'bf-why-now' }, why.join(' · ')) : null),
    el('h3', { class: 'bf-title' }, el('a', { href: `#/decidir/${t.id}` }, cardTitle(t))),
    // A decision with its options is decided right here, with one tap (the answer is the record: who and when).
    Array.isArray(t.options) && t.options.length && t.recommendation ? recoLine(t.recommendation) : null,
    Array.isArray(t.options) && t.options.length ? el('div', { class: 'dc-options', role: 'group', 'aria-label': tx('Opciones') }, t.options.map((o) => el('button', {
      type: 'button', class: `dc-option${isRecommended(t, o) ? ' is-reco' : ''}`,
      onclick: () => act2(() => recordDecision(ctx, t, o), tx('Decidido: {text}', { text: o }), () => reopen(ctx, t)),
    }, el('span', {}, o)))) : null,
    open,
    el('div', { class: 'bf-actions' },
      goButton(`#/decidir/${t.id}`, act.id === 'decidir' ? tx('Decidir') : act.verb, { class: 'bf-go' }),
      el('button', { type: 'button', class: 'ghost', onclick: () => act2(() => markDone(ctx, t), tx('Hecha'), () => reopen(ctx, t)) }, tx('Ya está hecha')),
      el('button', { type: 'button', class: 'ghost', onclick: async () => {
        let due = null;
        await act2(async () => { due = await postpone(ctx, t, 7); }, tx('La pasé a la próxima semana'), () => restoreDue(ctx, t));
        if (due) card.dataset.due = due;
      } }, tx('La próxima semana'))));
  return card;
}

/** Un lote: varias tareas con la misma respuesta (p. ej. 11 avisos de "confirmar que fuiste tú"). Muestra cuáles antes de cerrar. */
function batchCard(ctx, b, onChange) {
  const list = el('ul', { class: 'bf-batch-list' }, b.tasks.map((t) => el('li', {}, el('a', { href: `#/tarea/${t.id}` }, cardTitle(t)))));
  const progress = el('p', { class: 'muted', role: 'status' });
  const go = el('button', { type: 'button', class: 'primary', onclick: async () => {
    go.disabled = true;
    const { closed, failed } = await closeBatch(ctx, b.tasks, tx('Confirmado: {what}. (En lote desde el Resumen, el {day}.)', { what: b.act.batch.toLowerCase(), day: gtDay() }),
      (n, total) => { progress.textContent = tx('Cerrando {n} de {total}…', { n, total }); });
    toast(failed.length ? tx('Cerré {closed}; {failed} no se pudieron. Siguen en la lista.', { closed: closed.length, failed: failed.length }) : tx('Listo: {n}', { n: plural(closed.length, 'aviso cerrado', 'avisos cerrados') }),
      closed.length ? { action: { label: tx('Deshacer'), run: async () => { for (const t of closed) await reopen(ctx, t).catch(() => {}); onChange(); } }, ms: 10000 } : {});
    onChange();
  } }, tx('{what} · cerrar {n}', { what: b.act.batch, n: b.tasks.length }));
  return el('article', { class: `bf-batch act-${b.act.id}` },
    el('div', { class: 'bf-batch-head' }, el('strong', { class: 'bf-batch-n' }, String(b.tasks.length)), el('div', {},
      el('h3', {}, b.act.label), el('p', { class: 'muted' }, tx('La respuesta es la misma para todos: fuiste tú o lo reconoces. Lee la lista; si alguno no lo reconoces, ábrelo y contéstalo aparte antes de cerrar el resto.')))),
    el('details', {}, el('summary', {}, tx('Ver los {n}', { n: b.tasks.length })), list),
    el('div', { class: 'bf-actions' }, go, goButton(`#/decidir?lote=${b.act.id}`, tx('Uno por uno'), { class: 'ghost' })), progress);
}

/** Las viejas sin movimiento: "¿siguen vigentes?" con dos respuestas rápidas por fila. */
function staleCard(ctx, stale, onChange) {
  const row = (t) => {
    const li = el('li', { class: 'bf-stale-row' });
    const run = async (fn, msg, undo) => {
      li.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try { await fn(); toast(msg, { action: { label: tx('Deshacer'), run: async () => { await undo(); onChange(); } } }); onChange(); } catch (err) {
        console.error(err); li.querySelectorAll('button').forEach((b) => { b.disabled = false; }); toast(tx('No se pudo guardar. Inténtalo otra vez.'));
      }
    };
    fill(li, el('div', {}, el('a', { href: `#/tarea/${t.id}` }, cardTitle(t)),
      el('span', { class: 'muted small' }, `${taskAppName(ctx.projects, t.projectId)} · ${urgencyWhy(t).at(-1) || ''}`)),
    el('div', { class: 'bf-stale-actions' },
      el('button', { type: 'button', class: 'ghost', onclick: () => run(() => notApplicable(ctx, t), tx('Cerrada: ya no aplica'), () => reopen(ctx, t)) }, tx('Ya no aplica')),
      el('button', { type: 'button', class: 'ghost', onclick: () => run(() => postpone(ctx, t, 14), tx('Sigue: vuelve en 2 semanas'), () => restoreDue(ctx, t)) }, tx('Sigue'))));
    return li;
  };
  return el('section', { class: 'bf-section' },
    el('h2', {}, tx('¿Siguen vigentes?')),
    el('p', { class: 'muted' }, tx('{a} más de {d} días sin respuesta ni fecha. Puede que ya se hayan hecho por fuera.', { a: plural(stale.length, 'pendiente lleva', 'pendientes llevan'), d: STALE_DAYS })),
    el('ul', { class: 'bf-stale' }, stale.slice(0, 8).map(row)),
    stale.length > 8 ? el('a', { class: 'tn-link', href: '#/decidir?vigentes=1' }, tx('Revisar las {n} una por una', { n: stale.length })) : null);
}

/** La cifra que importa, grande y sobre la escena: las decisiones abiertas o, si no hay, los pendientes. */
function heroFigure(b) {
  const s = b.stats;
  const n = s.decisions || s.pending;
  const unit = s.decisions ? txn(n, 'decisión', 'decisiones') : txn(n, 'pendiente', 'pendientes');
  return el('p', { class: 'bf-figure' }, el('span', { class: 'bf-figure-label' }, s.decisions ? tx('Esperan tu criterio') : tx('Te esperan')),
    ' ', el('strong', { class: 'bf-figure-n' }, String(n)), ' ', el('span', { class: 'bf-figure-unit' }, unit));
}

/** La tarjeta sobre la ciudad: el avance de hoy y, abajo, la racha, la semana y lo más viejo. */
function heroStats(b) {
  const s = b.stats;
  const done = tx('{n} de {goal}', { n: s.closedToday, goal: s.goal });
  const bar = el('progress', { class: 'bf-bar', max: s.goal, value: Math.min(s.closedToday, s.goal), 'aria-label': tx('Hoy: {n} de {goal}', { n: s.closedToday, goal: s.goal }) });
  const stat = (n, label, sub, tone = '') => el('div', { class: `bf-stat ${tone}`.trim() }, el('strong', { class: 'bf-num' }, n), el('span', { class: 'bf-label' }, label), sub ? el('span', { class: 'bf-sub' }, sub) : null);
  return el('div', { class: 'bf-stats' },
    el('div', { class: 'bf-today' }, el('strong', {}, tx('Hoy')), el('strong', {}, done), bar,
      el('span', { class: 'bf-sub' }, s.closedToday >= s.goal ? tx('Meta del día cumplida') : tx('Cierra {n} más', { n: s.goal - s.closedToday }))),
    stat(String(s.streak), s.streak === 1 ? tx('día seguido') : tx('días seguidos')),
    stat(String(s.closedWeek), s.closedWeek === 1 ? tx('cerrada esta semana') : tx('cerradas esta semana')),
    stat(String(s.oldest), s.oldest === 1 ? tx('día, la más vieja') : tx('días, la más vieja'), s.oldest > STALE_DAYS ? tx('revisa si sigue vigente') : null, s.oldest > STALE_DAYS ? 'is-warn' : ''));
}

/** Lo que no es decisión, contado por tipo (sin listar cada tarea): pagos, pruebas, consolas… Cada fila abre esas, una por una, en Decidir. */
function byActSection(b, compact) {
  const total = b.byAct.reduce((n, x) => n + x.count, 0);
  return el('section', { class: 'bf-section' }, el('h2', {}, tx('Lo demás que te toca')),
    el('p', { class: 'muted' }, `${tx('{n} que no piden decidir, sino hacer.', { n: plural(total, 'encargo', 'encargos') })}${b.stats.later ? tx(' Otros {n} tienen fecha más adelante (vuelven {d} días antes).', { n: b.stats.later, d: LATER_DAYS }) : ''}`),
    el('ul', { class: 'bf-acts' }, b.byAct.slice(0, compact ? 4 : 8).map((x) => el('li', { class: `act-${x.act.id}` },
      el('a', { href: `#/decidir?tipo=${x.act.id}`, class: 'bf-act-row' },
        el('strong', { class: 'bf-act-n' }, String(x.count)),
        el('span', { class: 'bf-act-label' }, x.act.label),
        el('span', { class: 'muted small' }, x.first ? cardTitle(x.first) : ''),
        el('span', { class: 'bf-act-go' }, x.oldest ? tx('la más vieja, {d} ›', { d: plural(x.oldest, 'día', 'días') }) : '›'))))));
}

/** Las propuestas de función que dejó un asistente: son decisiones del dueño. Pasarla a tarea = sí, se hace; la nota sale de la bitácora. */
function proposalsSection(ctx, proposals, compact, onChange) {
  const shown = proposals.slice(0, compact ? 2 : 6);
  return el('section', { class: 'bf-section' }, el('h2', {}, tx('Propuestas de los asistentes')),
    el('p', { class: 'muted' }, tx('{a} tu sí o tu no. No son hechos: las propuso un asistente.', { a: plural(proposals.length, 'idea espera', 'ideas esperan') })),
    el('ul', { class: 'bf-stale' }, shown.map((n) => {
      const li = el('li', { class: 'bf-stale-row' });
      fill(li, el('div', {}, el('span', {}, String(n.text || '').slice(0, 240)), el('span', { class: 'muted small' }, `${taskAppName(ctx.projects, n.projectId)} · ${n.date || ''}`)),
        el('div', { class: 'bf-stale-actions' },
          el('button', { type: 'button', class: 'ghost', onclick: async (e) => {
            e.currentTarget.disabled = true;
            // The note leaves the bitácora, so the task keeps where it came from: the full text as context, and who and when as its source.
            const context = { context: String(n.text || ''), sourceKind: 'sesion', sourceLabel: tx('Propuesta de un asistente{by} en la bitácora de {app}', { by: n.createdBy ? tx(' (cuenta de {who})', { who: authorName(n.createdBy) }) : '', app: taskAppName(ctx.projects, n.projectId) }), sourceDate: n.date || null };
            try { await noteToTask(ctx.db, ctx.user, n, { text: tx('Decidir si aplicamos: {text}', { text: String(n.text || '').slice(0, 470) }), projectId: n.projectId, assignee: owner()?.person, context }); toast(tx('Quedó como decisión en tu fila')); onChange(); } catch (err) { console.error(err); toast(tx('No se pudo guardar. Inténtalo otra vez.')); }
          } }, tx('A mi fila')),
          appHref(n.projectId) ? goButton(appHref(n.projectId), tx('Ver la app'), { class: 'ghost' }) : null));
      return li;
    })),
    proposals.length > shown.length ? el('a', { class: 'tn-link', href: '#/notas' }, tx('Ver las {n}', { n: proposals.length })) : null);
}

function byAppSection(ctx, b) {
  if (!b.byApp.length) return null;
  return el('section', { class: 'bf-section' }, el('h2', {}, tx('Por app')),
    el('ul', { class: 'bf-apps' }, b.byApp.slice(0, 10).map((a) => el('li', {},
      el('a', { href: appHref(a.projectId) || '#/tareas', class: 'bf-app-row' },
        el('strong', {}, taskAppName(ctx.projects, a.projectId)),
        el('span', { class: 'bf-app-n' }, plural(a.pending, 'pendiente', 'pendientes'), a.decisions ? ` · ${plural(a.decisions, 'decisión', 'decisiones')}` : ''),
        el('span', { class: 'bf-app-top muted' }, a.top ? cardTitle(a.top) : ''))))));
}

function sinceLine(ctx, b) {
  const s = b.since;
  const apps = s.apps.slice(0, 3).map((id) => taskAppName(ctx.projects, id));
  const parts = [
    s.notes && txn(s.notes, 'se anotó {what}{where}', 'se anotaron {what}{where}', { what: plural(s.notes, 'novedad', 'novedades'), where: apps.length ? tx(' en {apps}{more}', { apps: apps.join(', '), more: s.apps.length > 3 ? tx(' y otras') : '' }) : '' }),
    s.closed && txn(s.closed, 'se cerró {what}', 'se cerraron {what}', { what: plural(s.closed, 'tarea', 'tareas') }),
    s.created && txn(s.created, 'llegó {what}', 'llegaron {what}', { what: plural(s.created, 'tarea nueva', 'tareas nuevas') }),
  ].filter(Boolean);
  const joined = parts.length > 1 ? tx('{a} y {b}', { a: parts.slice(0, -1).join(', '), b: parts.at(-1) }) : parts[0];
  const others = b.others.map((o) => tx('{who} tiene {n}{old}', { who: personLabel(o.person), n: plural(o.pending, 'pendiente', 'pendientes'), old: o.oldest ? tx(' (la más vieja, de hace {d})', { d: plural(o.oldest, 'día', 'días') }) : '' }));
  if (!parts.length && !others.length) return null;
  return el('section', { class: 'bf-section bf-since' }, el('h2', {}, tx('Desde ayer')),
    parts.length ? el('p', {}, tx('En las últimas 24 horas {what}.', { what: joined })) : el('p', { class: 'muted' }, tx('Nada nuevo en las últimas 24 horas.')),
    others.length ? el('p', { class: 'muted' }, `${others.join('. ')}.`) : null);
}

/**
 * El bloque del resumen. compact = la versión de Inicio (lo de arriba, 3 decisiones y los lotes en una línea); si no, la pantalla completa.
 * Se repinta solo después de cada acción.
 */
export function briefBlock(ctx, { compact = false } = {}) {
  const root = el('section', { class: `bf${compact ? ' bf-compact' : ''}`, 'aria-labelledby': 'bf-title' });
  fill(root, skeleton({ lines: 4 }));
  let first = true;
  async function paint() {
    const data = await loadBriefData(ctx.db);
    const b = brief({ tasks: data.tasks, notes: data.notes, person: myAssignee(ctx.user.email), email: ctx.user.email, top: compact ? 3 : 5, decides: isOwner(ctx.user.email) });
    const onChange = () => { paint().catch((err) => console.error(err)); };
    const error = data.failed.length ? loadNotice(data.failed, onChange) : null;
    if (data.failed.includes(tx('las tareas'))) { fill(root, el('h2', { class: 'bf-h', id: 'bf-title' }, tx('Resumen ejecutivo')), error); return; }
    const batchTotal = b.batches.reduce((n, x) => n + x.tasks.length, 0);
    const minutes = Math.max(2, Math.round((b.queue.length * 45 + batchTotal * 5) / 60));
    fill(root,
      el('div', { class: 'bf-hero' },
        heroFigure(b),
        el('h2', { class: 'bf-h', id: 'bf-title' }, b.headline),
        skyline(ctx.projects, (b.next[0] || b.queue[0])?.projectId),
        heroStats(b),
        b.queue.length || batchTotal ? el('div', { class: 'bf-cta' },
          el('button', { type: 'button', class: 'bf-start', onclick: () => { location.hash = '#/decidir'; } }, icon('bolt'), tx('Empezar a decidir · unos {n} min', { n: minutes })),
          compact ? el('a', { class: 'tn-link', href: '#/resumen' }, tx('Ver el resumen completo')) : null) : null,
        skylineNote(ctx.projects)),
      error,
      b.next.length ? el('section', { class: 'bf-section' },
        el('h2', {}, compact ? tx('Tus siguientes decisiones') : tx('Tus siguientes {d}', { d: plural(b.next.length, 'decisión', 'decisiones') })),
        el('div', { class: 'bf-cards' }, b.next.map((t, i) => decisionCard(ctx, data, t, i, onChange))),
        b.decisionQueue.length > b.next.length ? el('a', { class: 'tn-link', href: '#/decidir?tipo=decisiones' }, tx('y {d}', { d: plural(b.decisionQueue.length - b.next.length, 'decisión más', 'decisiones más') })) : null)
        : !b.stats.pending ? emptyState('check', tx('Nada te espera'), tx('Todo lo tuyo está al día. Disfrútalo.')) : null,
      b.byAct.length ? byActSection(b, compact) : null,
      b.batches.length ? el('section', { class: 'bf-section' }, el('h2', {}, tx('Se cierran en lote')),
        el('div', { class: 'bf-batches' }, b.batches.map((x) => batchCard(ctx, x, onChange)))) : null,
      !compact && b.stale.length ? staleCard(ctx, b.stale, onChange) : null,
      compact && b.stale.length ? el('p', { class: 'muted' }, tx('{a} más de {d} días sin moverse. ', { a: plural(b.stale.length, 'pendiente lleva', 'pendientes llevan'), d: STALE_DAYS }), el('a', { href: '#/resumen' }, tx('¿Siguen vigentes?'))) : null,
      b.proposals.length ? proposalsSection(ctx, b.proposals, compact, onChange) : null,
      b.bugs.open ? el('p', { class: `bf-bugs${b.bugs.blocking ? ' is-warn' : ''}` }, icon('alert'),
        `${plural(b.bugs.open, 'fallo abierto', 'fallos abiertos')}${b.bugs.blocking ? txn(b.bugs.blocking, ', {n} bloquea', ', {n} bloquean') : ''}. `,
        el('a', { href: '#/control/fallos' }, tx('Ver los fallos'))) : null,
      compact ? null : byAppSection(ctx, b),
      sinceLine(ctx, b));
    if (first) { first = false; rise(root.querySelectorAll('.bf-card, .bf-batch, .bf-stat')); }
  }
  paint().catch((err) => {
    console.error(err);
    fill(root, el('h2', { class: 'bf-h', id: 'bf-title' }, tx('Resumen ejecutivo')), loadNotice([tx('el resumen')], () => paint()));
  });
  return root;
}

/** #/resumen */
export function renderBrief(view, ctx) {
  v2View(view, 'v2-page', 'brief-page');
  const longDate = new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
  fill(view, pageHead(tx('Resumen ejecutivo'), `${longDate.charAt(0).toUpperCase()}${longDate.slice(1)} · ${authorName(ctx.user.email)}`), briefBlock(ctx));
  enterView(view, { key: 'resumen', selector: '.bf-hero, .bf-section', max: 6 });
}
