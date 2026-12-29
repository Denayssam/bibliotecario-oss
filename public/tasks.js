// Tareas: the ONLY place where a pending item lives. Firestore tasks/{id} = { text, projectId, status: abierta|en_curso|hecha,
// assignee (a person of members/ or cualquiera), origin: web|claude, createdBy/At, updatedBy/At, closedAt,
// priority?: alta|media|baja, dueDate?: 'YYYY-MM-DD', studyId?, receipt?: { changed, left, links?, tests? } = how an agent closed
// it (close_task), only while hecha, replyCount?, lastReplyBy?, lastReplyAt?: move only with an answer in tasks/{id}/comments
// (task-page.js, #/tarea/<id>) }. The rules validate. Pending = anything not hecha. Created and closed here and through the
// Claude connector; the whole team sees and does the same. #/tareas is a board (Abiertas · En curso · Hechas); the pure rules
// (order, due dates) live in task-rules.js.
import { shortName } from './project-rules.js';
import {
  collection, doc, addDoc, updateDoc, deleteDoc, deleteField, getDoc, writeBatch, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { el, fill, tag, emptyState, withMic, skeleton, pageHead, today, gtDay, daysBetween, toast, deleteWithUndo, goButton } from './ui.js';
import { callAi } from './ai.js';
import { icon } from './icons.js';
import { readDocs, baseOf } from './data.js';
import { inSpace } from './space-rules.js';
import { authorName, newNoteData } from './notes.js';
import { assignees, personOf, personLabel, owner, ANYONE } from './people-rules.js';
import { isPending, sortTasks, dueInfo, priorityLabel, taskMillis, PRIORITIES, recommendationTaskText, cleanTaskContext, SOURCE_KINDS, CONTEXT_LIMITS } from './task-rules.js';
import { FOCUS_TASK_EVENT } from './focus-rules.js';
import { statCard, v2View, enterView } from './home-v2.js';
import { gs, calm, plugin, loadPlugins, flipSwap, celebrateDone } from './motion.js';
import { softFail } from './error-report.js';
import { tx, lang } from './i18n.js';

export { isPending, sortTasks, dueInfo, PRIORITIES };
export const GENERAL_ID = '_general';
/** What an empty list of pending tasks suggests. */
const emptyHint = () => tx('Crea la primera arriba.');
const ORIGIN = { web: 'web', claude: tx('un Claude') };
const TRIAGE_DOC = 'acciones-2026-11';
const TRIAGE_DRAFT = 'triage-draft-v1';
const DONE_DAYS = 14; // the board's "Hechas" column shows the last two weeks; "ver más" shows the rest

export const myAssignee = (email) => personOf(email) || ANYONE;
export const assigneeLabel = (v) => (!v || v === ANYONE ? tx('Cualquiera') : personLabel(v)); // una tarea vieja puede venir sin responsable
export const taskAppName = (projects, id) => (id === GENERAL_ID ? tx('General') : shortName(projects.find((p) => p.id === id)) || id);
const millis = (ts) => (ts ? taskMillis(ts) : Date.now()); // a pending server timestamp (just written) counts as now
const ago = (ts) => {
  const d = daysBetween(gtDay(millis(ts)), today());
  return d <= 0 ? tx('hoy') : d === 1 ? tx('ayer') : tx('hace {n} días', { n: d });
};
const lowerName = (s) => (lang() === 'en' ? String(s).replace(/^Anyone$/, 'anyone') : String(s).toLowerCase());

// ---------- data ----------
export async function loadTasks(db) {
  const snap = await readDocs(collection(db, 'tasks'), 'tasks');
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
}

/** The document exactly as firestore.rules validates a new task. priority, dueDate and studyId are written only when set. */
export function newTaskData(user, { text, projectId, assignee, origin = 'web', priority = null, dueDate = null, studyId = null, context = null }) {
  return {
    ...(context ? cleanTaskContext(context).fields : {}),
    text: String(text).trim().slice(0, 500), projectId: projectId || GENERAL_ID, status: 'abierta',
    assignee: assignees().some((a) => a.value === assignee) ? assignee : myAssignee(user.email), origin,
    createdBy: user.email, createdAt: serverTimestamp(), updatedBy: user.email, updatedAt: serverTimestamp(), closedAt: null,
    ...(PRIORITIES.some((p) => p.value === priority) ? { priority } : {}), ...(dueDate ? { dueDate } : {}), ...(studyId ? { studyId } : {}),
  };
}

/** Una tarea para otra persona le llega por correo (worker/src/task-mail.js). La tarea ya está guardada: si el aviso falla, se dice y no se pierde nada. */
function mailAssignee(user, id, assignee) {
  if (assignee === ANYONE || assignee === personOf(user.email)) return;
  callAi(user, '/task/notify', { id }).catch(() => toast(tx('La tarea se guardó, pero no se le pudo avisar por correo.')));
}

export async function createTask(db, user, data) {
  const task = newTaskData(user, data);
  const ref = await addDoc(collection(db, 'tasks'), task);
  mailAssignee(user, ref.id, task.assignee);
  return ref;
}

/** Task "Decidir si aplicamos: <recommendation>" linked to its study (studyId); for the person who creates it. Returns the new task as the board holds it. */
export async function createRecommendationTask(db, user, { text, projectId, studyId }) {
  const data = { text: recommendationTaskText(text), projectId, assignee: myAssignee(user.email), origin: 'web', studyId };
  const ref = await createTask(db, user, data);
  return { id: ref.id, ...data, status: 'abierta' };
}

/** Moves a task to abierta | en_curso | hecha (closedAt = request time only for hecha). An agent's closing receipt belongs to that closing only. */
export function setTaskStatus(db, user, task, status) {
  return updateDoc(doc(db, 'tasks', task.id), {
    status, closedAt: status === 'hecha' ? serverTimestamp() : null, receipt: deleteField(), updatedBy: user.email, updatedAt: serverTimestamp(),
  });
}

export const setTaskDone = (db, user, task, done) => setTaskStatus(db, user, task, done ? 'hecha' : 'abierta');

async function editTask(db, user, task, { text, projectId, assignee, priority = null, dueDate = null, context = null }) {
  // Context: what the form sends replaces what the task had; an emptied field is removed (the rules never accept '').
  const ctxFields = context ? cleanTaskContext(context).fields : null;
  const ctxChange = ctxFields ? Object.fromEntries(['context', 'source'].map((k) => [k, ctxFields[k] ?? deleteField()])) : {};
  await updateDoc(doc(db, 'tasks', task.id), {
    ...ctxChange,
    text: String(text).trim().slice(0, 500), projectId, assignee, priority: priority || null, dueDate: dueDate || null,
    updatedBy: user.email, updatedAt: serverTimestamp(),
  });
  if (assignee !== task.assignee) mailAssignee(user, task.id, assignee);
}

/** Task → note in the app's bitácora (it was notes, not something to do). One batch: the note appears and the task goes. */
export function taskToNote(db, user, task, { text, projectId }) {
  const batch = writeBatch(baseOf(db));
  batch.set(doc(collection(db, 'notes')), newNoteData(user, { projectId, date: today(), type: 'feedback', text }));
  batch.delete(doc(db, 'tasks', task.id));
  return batch.commit();
}

/** Note → task (it was something to do). One batch: the task appears and the note goes. */
export async function noteToTask(db, user, note, data) {
  const batch = writeBatch(baseOf(db));
  const ref = doc(collection(db, 'tasks'));
  const task = newTaskData(user, { ...data, origin: 'web' });
  batch.set(ref, task);
  batch.delete(doc(db, 'notes', note.id));
  await batch.commit();
  mailAssignee(user, ref.id, task.assignee);
}

/**
 * Changes the status and, when the task is closed, shows "Hecho · Deshacer" (undo = the previous status, closedAt null).
 * Shared by the list rows, the board buttons and the board drag & drop.
 */
export async function moveTask(ctx, t, status, onChange) {
  const before = t.status;
  if (status === before) return;
  // Closing: the check draws and the card slides off before the save; if the save fails the card comes back.
  const bringBack = status === 'hecha' ? await celebrateDone([...document.querySelectorAll('[data-flip-id]')].find((n) => n.dataset.flipId === t.id)) : () => {};
  try { await setTaskStatus(ctx.db, ctx.user, t, status); } catch (err) { bringBack(); throw err; }
  if (status === 'hecha') {
    toast(tx('Hecho'), { action: { label: tx('Deshacer'), run: async () => {
      try { await setTaskStatus(ctx.db, ctx.user, t, before); } catch (err) { toast(tx('No se pudo deshacer ({code})', { code: err.code || 'error' })); return; }
      await onChange();
    } } });
  }
  await onChange();
}

// ---------- the minimal form (manual backup when the assistant or the AI quota is not available) ----------
export function taskForm({ projects, user, initial = {}, submitLabel = tx('Crear tarea'), onSubmit, onCancel = null, onDelete = null, onToNote = null, notice = '' }) {
  const apps = projects.filter((p) => p.status !== 'Archived' || p.id === initial.projectId);
  const text = el('textarea', { rows: 2, maxlength: 500, required: true, placeholder: tx('Qué hay que hacer (empieza con un verbo)… ⌘/Ctrl + Enter guarda'), 'aria-label': tx('Tarea') });
  text.value = initial.text || '';
  const app = el('select', { 'aria-label': 'App' },
    el('option', { value: GENERAL_ID }, tx('General (sin app)')),
    ...apps.map((p) => el('option', { value: p.id }, shortName(p))));
  app.value = initial.projectId || GENERAL_ID;
  const who = el('select', { 'aria-label': tx('Para quién') }, assignees().map((a) => el('option', { value: a.value }, tx('Para {who}', { who: lowerName(a.label) }))));
  who.value = initial.assignee || myAssignee(user.email);
  const priority = el('select', { 'aria-label': tx('Prioridad') }, el('option', { value: '' }, tx('Sin prioridad')),
    PRIORITIES.map((p) => el('option', { value: p.value }, tx('Prioridad {p}', { p: p.label.toLowerCase() }))));
  priority.value = initial.priority || '';
  const due = el('input', { type: 'date', 'aria-label': tx('Fecha límite (opcional)'), title: tx('Fecha límite (opcional)') });
  due.value = initial.dueDate || '';
  // Context: why the task exists and where it came from, so whoever closes it does not have to go looking.
  const why = el('textarea', { rows: 2, maxlength: CONTEXT_LIMITS.context, placeholder: tx('Por qué existe y lo que ya se sabe (opcional)'), 'aria-label': tx('Contexto (opcional)') });
  why.value = initial.context || '';
  const kind = el('select', { 'aria-label': tx('De dónde viene') }, el('option', { value: '' }, tx('De dónde viene…')), SOURCE_KINDS.map((k) => el('option', { value: k.value }, k.label)));
  kind.value = initial.source?.kind || '';
  const srcLabel = el('input', { type: 'text', maxlength: CONTEXT_LIMITS.label, placeholder: tx('Cuál (p. ej. correo de Apple del 14-dic)'), 'aria-label': tx('Fuente, en pocas palabras') });
  srcLabel.value = initial.source?.label || '';
  const srcUrl = el('input', { type: 'url', maxlength: CONTEXT_LIMITS.url, placeholder: tx('Enlace https (opcional)'), 'aria-label': tx('Enlace a la fuente') });
  srcUrl.value = initial.source?.url || '';
  const contextBox = el('details', { class: 'task-context', open: Boolean(initial.context || initial.source) },
    el('summary', {}, tx('Contexto y de dónde viene')), withMic(why), el('div', { class: 'two' }, kind, srcLabel), srcUrl);
  const submit = el('button', { type: 'submit' }, submitLabel);
  const msg = el('p', { class: 'notice', role: 'status' });
  const toNote = onToNote && el('button', {
    type: 'button', class: 'ghost', title: tx('No es algo por hacer: pásala a la bitácora de la app como nota (sale de Tareas)'),
    onclick: async () => {
      msg.textContent = '';
      if (!text.value.trim()) { text.focus(); return; }
      if (app.value === GENERAL_ID) { msg.textContent = tx('Elige la app: una nota va en la bitácora de una app.'); app.focus(); return; }
      toNote.disabled = true;
      try { await onToNote({ text: text.value.trim(), projectId: app.value }); } catch (err) {
        msg.textContent = tx('No se pudo pasar a nota ({code}).', { code: err.code || 'error' }); toNote.disabled = false;
      }
    },
  }, tx('Pasar a nota'));
  const form = el('form', { class: 'task-form' }, ...[
    notice && el('p', { class: 'muted small' }, notice),
    withMic(text), el('div', { class: 'two' }, app, who), el('div', { class: 'two' }, priority, due), contextBox,
    el('div', { class: 'row' }, ...[submit,
      onCancel && el('button', { type: 'button', class: 'ghost', onclick: onCancel }, tx('Cancelar')),
      toNote,
      onDelete && el('button', { type: 'button', class: 'ghost danger', onclick: async () => {
        msg.textContent = '';
        try { await onDelete(); } catch (err) { msg.textContent = tx('No se pudo borrar ({code}).', { code: err.code || 'error' }); }
      } }, tx('Borrar'))].filter(Boolean)), msg].filter(Boolean));
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!text.value.trim()) { text.focus(); return; }
    submit.disabled = true; msg.textContent = '';
    try {
      const context = { context: why.value, sourceKind: kind.value || null, sourceLabel: srcLabel.value, sourceUrl: srcUrl.value };
      await onSubmit({ text: text.value.trim(), projectId: app.value, assignee: who.value, priority: priority.value || null, dueDate: due.value || null, context });
    } catch (err) { msg.textContent = tx('No se pudo guardar ({code}).', { code: err.code || 'error' }); } finally { submit.disabled = false; }
  });
  return form;
}

// ---------- one item: a row in the lists, a card on the board ----------
/** "En curso", priority and due date as chips (overdue in red). null when the task has none of them. */
export function taskChips(t) {
  const due = t.status === 'hecha' ? null : dueInfo(t);
  const chips = [
    t.status === 'en_curso' && tag(tx('En curso'), 'task-en-curso'),
    t.priority && tag(tx('Prioridad {p}', { p: priorityLabel(t.priority).toLowerCase() }), `prio-${t.priority}`),
    due && tag(due.label, `due-${due.kind}`),
  ].filter(Boolean);
  return chips.length ? el('div', { class: 'task-chips' }, chips) : null;
}

function taskItem(ctx, t, { showApp = true, onChange, card = false }) {
  const done = t.status === 'hecha';
  const li = el('li', { class: card ? `task-card${done ? ' done' : ''}` : `task${done ? ' done' : ''}`, 'data-id': t.id, 'data-flip-id': t.id });
  const body = el('div');
  const act = (label, status, extra = '') => el('button', {
    type: 'button', class: `small${extra ? ` ${extra}` : ''}`, 'data-key': done || status === 'hecha' ? 'x' : 's', onclick: (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      moveTask(ctx, t, status, onChange).catch((err) => { btn.disabled = false; btn.title = tx('No se pudo guardar ({code})', { code: err.code || 'error' }); });
    },
  }, tx(label));
  const edit = el('button', { type: 'button', class: 'ghost small', 'data-key': 'e' }, tx('Editar'));
  const answer = goButton(`#/tarea/${t.id}`, t.replyCount ? tx('Respuestas ({n})', { n: t.replyCount }) : tx('Contestar'), { class: 'ghost small', 'data-key': 'Enter' });
  // focus.js listens for this event (no import cycle): it starts the session and moves an 'abierta' task to 'en_curso'.
  const focus = !done && !inSpace() && el('button', {
    type: 'button', class: 'ghost small', title: 'Empezar una sesión de foco con esta tarea',
    onclick: () => window.dispatchEvent(new CustomEvent(FOCUS_TASK_EVENT, { detail: t })),
  }, 'Foco');
  const startPause = !done && (t.status === 'en_curso' ? act('Pausar', 'abierta', 'ghost') : act('Empezar', 'en_curso', 'ghost'));
  // replaceChildren (unlike el()) would print a null child as the text "null": taskChips is null without chips.
  const paint = () => body.replaceChildren(...[
    el('p', { class: 'task-text' }, t.text),
    taskChips(t),
    el('div', { class: 'row task-foot' },
      el('span', { class: 'source' }, [
        showApp && taskAppName(ctx.projects, t.projectId),
        tx('para {who}', { who: lowerName(assigneeLabel(t.assignee)) }),
        done ? tx('hecha {when} · {who}', { when: ago(t.closedAt), who: authorName(t.updatedBy) }) : [ago(t.createdAt), authorName(t.createdBy), (ORIGIN[t.origin] || t.origin) && `(${ORIGIN[t.origin] || t.origin})`].filter(Boolean).join(' · '),
      ].filter(Boolean).join(' · ')),
      el('div', { class: 'task-actions' }, card
        ? [focus, startPause, !done && act('Hecha', 'hecha'), done && act('Reabrir', 'abierta', 'ghost'), answer, edit]
        : [focus, startPause, answer, edit]))].filter(Boolean));
  edit.addEventListener('click', () => { body.replaceChildren(taskForm({
    projects: ctx.projects, user: ctx.user, initial: t, submitLabel: tx('Guardar'),
    onSubmit: async (v) => { await editTask(ctx.db, ctx.user, t, v); await onChange(); },
    onCancel: paint,
    // Una tarea contestada no se borra ni se vuelve nota: sus respuestas son la constancia (firestore.rules lo exige).
    onDelete: t.replyCount ? null : async () => deleteWithUndo({
      node: li, message: tx('Tarea borrada'),
      commit: async () => { await deleteDoc(doc(ctx.db, 'tasks', t.id)); await onChange(); },
    }),
    onToNote: t.replyCount ? null : async (v) => {
      await taskToNote(ctx.db, ctx.user, t, v);
      li.replaceChildren(el('p', { class: 'small task-moved' }, tx('✓ Pasada a nota en {app}. ', { app: taskAppName(ctx.projects, v.projectId) }),
        el('a', { href: `#/p/${encodeURIComponent(v.projectId)}` }, tx('Ver la bitácora'))));
      setTimeout(onChange, 2500);
    },
  })); body.querySelector('textarea').focus(); });
  paint();
  if (card) {
    li.draggable = !softDrag; // HTML5 drag & drop until Draggable is here (then wireBoardDrag takes over); the buttons always work, also on the phone
    li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; li.classList.add('dragging'); });
    li.addEventListener('dragend', () => li.classList.remove('dragging'));
    li.append(body);
    return li;
  }
  const toggle = el('button', {
    type: 'button', class: `check${done ? ' on' : ''}`, 'data-key': 'x',
    'aria-label': done ? tx('Reabrir la tarea') : tx('Marcar como hecha'), title: done ? tx('Reabrir') : tx('Hecha'),
  }, done ? icon('check') : null);
  toggle.addEventListener('click', async () => {
    toggle.disabled = true;
    try { await moveTask(ctx, t, done ? 'abierta' : 'hecha', onChange); } catch (err) {
      toggle.disabled = false; toggle.title = tx('No se pudo guardar ({code})', { code: err.code || 'error' });
    }
  });
  li.append(toggle, body);
  return li;
}

const VIEWS = [['mine', 'Para mí'], ['all', 'Todas'], ['done', 'Hechas']];
function filterTasks(tasks, view, user) {
  const me = myAssignee(user.email);
  if (view === 'done') return tasks.filter((t) => t.status === 'hecha').sort((a, b) => millis(b.closedAt) - millis(a.closedAt));
  const open = sortTasks(tasks.filter(isPending));
  return view === 'mine' ? open.filter((t) => t.assignee === me || t.assignee === 'cualquiera') : open;
}

/**
 * Panel with the tasks (all apps, or one with `projectId`): Inicio and each project's page.
 * `ctx` = { db, user, projects }
 */
export function tasksPanel(ctx, { projectId = null, limit = 0 } = {}) {
  const body = el('div', {}, skeleton());
  const title = el('h3', {}, icon('check'), 'Tareas');
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Vista' });
  const addBtn = el('button', { type: 'button', class: 'ghost small' }, '+ Nueva');
  const formBox = el('div');
  const section = el('section', { class: 'panel panel-wide', id: 'tareas' },
    el('div', { class: 'panel-head' }, title, el('div', { class: 'row' }, seg, addBtn)), formBox, body);
  let view = projectId ? 'all' : 'mine';
  let expanded = false;
  loadPlugins(['Flip']); // the rows slide when a filter or a close changes the list (no-op offline)

  addBtn.addEventListener('click', () => {
    if (formBox.firstChild) { formBox.replaceChildren(); return; }
    formBox.replaceChildren(taskForm({
      projects: ctx.projects, user: ctx.user, initial: { projectId: projectId || GENERAL_ID },
      onSubmit: async (v) => { await createTask(ctx.db, ctx.user, v); formBox.replaceChildren(); await paint(); },
      onCancel: () => formBox.replaceChildren(),
    }));
    formBox.querySelector('textarea')?.focus();
  });

  async function paint() {
    let tasks;
    try { tasks = (await loadTasks(ctx.db)).filter((t) => !projectId || t.projectId === projectId); } catch (err) {
      body.replaceChildren(el('p', { class: 'notice' }, `No se pudieron cargar las tareas (${err.code || 'error'}).`));
      return;
    }
    const open = tasks.filter(isPending).length;
    fill(title, icon('check'), `Tareas (${open})`);
    seg.replaceChildren(...VIEWS.map(([v, label]) => el('button', {
      type: 'button', class: 'small', 'aria-pressed': String(view === v), onclick: () => { view = v; expanded = false; paint(); },
    }, label)));
    const list = filterTasks(tasks, view, ctx.user);
    const shown = limit && !expanded ? list.slice(0, limit) : list;
    flipSwap(() => body.querySelectorAll('.task'), () => body.replaceChildren(...[
      shown.length
        ? el('ul', { class: 'task-list' }, shown.map((t) => taskItem(ctx, t, { showApp: !projectId, onChange: paint })))
        : emptyState('check', view === 'done' ? 'Nada hecho todavía' : 'Nada pendiente',
          view === 'done' ? 'Las tareas cerradas aparecen aquí.' : emptyHint()),
      list.length > shown.length && el('button', { type: 'button', class: 'ghost small', onclick: () => { expanded = true; paint(); } }, `Ver ${list.length - shown.length} más`),
      !projectId && el('p', { class: 'muted small' }, el('a', { href: '#/tareas' }, 'Todas las tareas →')),
    ].filter(Boolean)));
  }

  paint();
  return section;
}

// ---------- the board's drag (GSAP Draggable): the card follows the pointer and falls into a column, or springs back ----------
// Desktop: press and drag. Touch: press and hold ~250 ms, then drag (a normal swipe keeps scrolling the page). The buttons of every card
// (Empezar / Pausar / Hecha) stay the accessible way. Without Draggable the HTML5 drag & drop of before keeps working.
const LONG_PRESS_MS = 250;
const PRESS_SLOP = 8; // px of finger travel that turn a press into a scroll
let softDrag = false; // true once Draggable is wired: cards stop being HTML5-draggable
const columnAt = (x, y) => document.elementsFromPoint(x, y).find((n) => n.classList?.contains('task-col')) || null;

/** `taskOf(id)` = the task of a card; `drop(task, status)` = the move (same one the buttons and the old drag use). Wired once per board. */
function wireBoardDrag(board, { taskOf, drop }) {
  const g = gs();
  const Draggable = plugin('Draggable');
  if (!g || !Draggable || softDrag) return;
  softDrag = true;
  board.classList.add('soft-drag');
  for (const c of board.querySelectorAll('.task-card')) c.draggable = false;
  let press = null; // a touch that may become a long press: { card, x, y, last, timer }
  let dragging = false;
  const block = (e) => { if (dragging && e.cancelable) e.preventDefault(); }; // the page must not scroll under a card that is being dragged
  const endPress = () => { if (press) clearTimeout(press.timer); press = null; document.removeEventListener('touchmove', block); };
  const overOf = () => board.querySelector('.task-col.drag-over');
  const markOver = (col) => { const old = overOf(); if (old !== col) { old?.classList.remove('drag-over'); col?.classList.add('drag-over'); } };

  const springBack = (card) => {
    const settle = () => g.set(card, { clearProps: 'transform,zIndex,willChange' });
    if (calm()) { settle(); return; }
    g.to(card, { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.55, ease: 'elastic.out(1, 0.65)', overwrite: true, onComplete: settle });
  };

  const begin = (card, e) => {
    const task = taskOf(card.dataset.id);
    if (!task || dragging) return;
    const [d] = Draggable.create(card, {
      type: 'x,y', zIndexBoost: false, minimumMovement: 4, autoScroll: 1, allowEventDefault: false,
      onDragStart() {
        dragging = true;
        card.classList.add('is-lifted');
        board.classList.add('is-dragging');
        g.set(card, { willChange: 'transform' });
        if (!calm()) g.to(card, { scale: 1.03, rotation: 1.2, duration: 0.15, overwrite: 'auto' });
      },
      onDrag() { const p = this.pointerEvent; if (p) markOver(columnAt(p.clientX, p.clientY)); },
      onDragEnd() {
        const p = this.pointerEvent;
        const col = p ? columnAt(p.clientX, p.clientY) : null;
        const status = col?.dataset.status;
        dragging = false;
        endPress();
        markOver(null);
        board.classList.remove('is-dragging');
        d.kill();
        const finish = () => card.classList.remove('is-lifted');
        if (status && status !== task.status) {
          g.killTweensOf(card);
          g.set(card, { rotation: 0, scale: 1 }); // the board repaints and Flip carries the card from here to its place
          Promise.resolve(drop(task, status)).catch(() => {}).finally(() => { if (card.isConnected) { finish(); springBack(card); } });
        } else { finish(); springBack(card); }
      },
    });
    d.startDrag(e);
  };

  board.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button > 0 || press || dragging) return;
    const card = e.target.closest?.('.task-card');
    if (!card || e.target.closest('button, a, select, input, textarea, label, form')) return;
    if (e.pointerType !== 'touch') { begin(card, e); return; }
    document.addEventListener('touchmove', block, { passive: false });
    press = {
      card, x: e.clientX, y: e.clientY, last: e,
      timer: setTimeout(() => { const p = press; press = null; if (p) begin(p.card, p.last); }, LONG_PRESS_MS),
    };
  });
  board.addEventListener('pointermove', (e) => {
    if (!press) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > PRESS_SLOP) endPress(); else press.last = e;
  });
  for (const ev of ['pointerup', 'pointercancel']) board.addEventListener(ev, () => { if (!dragging) endPress(); });
  board.addEventListener('contextmenu', (e) => { if (press || dragging) e.preventDefault(); });
}

// ---------- #/tareas: the board ----------
/** Numbers above the board, over the tasks that pass the filters. "Abiertas" = the Abiertas column (not en curso). */
export function boardStats(tasks, now = today()) {
  const pending = tasks.filter(isPending);
  const dueDays = (t) => dueInfo(t, now)?.days;
  return {
    abiertas: tasks.filter((t) => t.status === 'abierta').length,
    venceSemana: pending.filter((t) => dueDays(t) >= 0 && dueDays(t) <= 6).length,
    vencidas: pending.filter((t) => dueInfo(t, now)?.overdue).length,
    hechasSemana: tasks.filter((t) => t.status === 'hecha' && t.closedAt && daysBetween(gtDay(millis(t.closedAt)), now) <= 6).length,
  };
}

export async function renderTasks(view, ctx) {
  const { db, user, projects } = ctx;
  const state = { app: '', mine: false, priority: '', moreDone: false };
  const board = el('div', {}, skeleton({ lines: 4 }));
  const byId = new Map(); // the tasks of the last paint, for the drag
  const moveTo = (t, status) => moveTask(ctx, t, status, paint).catch((err) => { toast(tx('No se pudo mover ({code})', { code: err.code || 'error' })); throw err; });
  v2View(view, 'v2-page'); // glass board, big-number counters, one-time entrance
  // Flip (cards slide to their new place) and Draggable (drag with the pointer): lazy, the board works without them
  loadPlugins(['Flip', 'Draggable']).then(() => wireBoardDrag(board, { taskOf: (id) => byId.get(id), drop: moveTo }));
  const stats = el('div', { class: 'hv-statrow' });
  const banner = el('div');
  const mineBtn = el('button', { type: 'button', class: 'small', 'aria-pressed': 'false', title: tx('Solo las asignadas a mí o a cualquiera') }, tx('Para mí'));
  const appFilter = el('select', { 'aria-label': tx('Filtrar por app') });
  const prioFilter = el('select', { 'aria-label': tx('Filtrar por prioridad') }, el('option', { value: '' }, tx('Todas las prioridades')),
    PRIORITIES.map((p) => el('option', { value: p.value }, tx('Prioridad {p}', { p: p.label.toLowerCase() }))));
  const msg = el('p', { class: 'notice', role: 'status' });
  const form = taskForm({
    projects, user,
    onSubmit: async (v) => {
      await createTask(db, user, v);
      form.reset(); msg.textContent = tx('Tarea creada en {app}.', { app: taskAppName(projects, v.projectId) });
      await paint();
    },
  });

  const column = (status, label, items, onDrop, extra) => {
    const col = el('section', { class: 'task-col', 'data-status': status },
      el('h3', {}, label, el('span', { class: 'muted small' }, String(items.length))),
      items.length ? el('ul', { class: 'task-cards' }, items.map((t) => taskItem(ctx, t, { showApp: true, onChange: paint, card: true })))
        : el('p', { class: 'muted small' }, status === 'hecha' ? tx('Nada cerrado en estos días.') : tx('Nada aquí. Arrastra una tarea o usa sus botones.')),
      extra);
    col.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; col.classList.add('drag-over'); });
    col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('drag-over'); });
    col.addEventListener('drop', (e) => { e.preventDefault(); col.classList.remove('drag-over'); onDrop(e.dataTransfer.getData('text/plain')); });
    return col;
  };

  async function paint() {
    let all;
    try { all = await loadTasks(db); } catch (err) {
      board.replaceChildren(el('p', { class: 'notice' }, tx('No se pudieron cargar las tareas ({code}).', { code: err.code || 'error' })));
      return;
    }
    const me = myAssignee(user.email);
    mineBtn.setAttribute('aria-pressed', String(state.mine));
    const withTasks = [...new Set(all.map((t) => t.projectId))];
    fill(appFilter, el('option', { value: '' }, tx('Todas las apps')),
      withTasks.map((id) => el('option', { value: id }, taskAppName(projects, id))).sort((a, b) => a.textContent.localeCompare(b.textContent)));
    appFilter.value = withTasks.includes(state.app) ? state.app : '';
    prioFilter.value = state.priority;
    const tasks = all.filter((t) => (!state.app || t.projectId === state.app) && (!state.mine || t.assignee === me || t.assignee === 'cualquiera')
      && (!state.priority || t.priority === state.priority));
    const s = boardStats(tasks);
    const enCurso = tasks.filter((t) => t.status === 'en_curso').length;
    // the same four numbers as big cards, like Inicio's (each says where it comes from in its sub-line; nothing invented)
    fill(stats, [
statCard({ label: tx('Abiertas'), count: { n: s.abiertas, fmt: 'int' }, text: String(s.abiertas), sub: enCurso ? tx('{n} en curso', { n: enCurso }) : tx('nada en curso'), tone: 'hv-accent' }),
      statCard({ label: tx('Vencen esta semana'), count: { n: s.venceSemana, fmt: 'int' }, text: String(s.venceSemana), sub: tx('en los próximos 7 días') }),
      statCard({ label: tx('Vencidas'), count: { n: s.vencidas, fmt: 'int' }, text: String(s.vencidas), sub: s.vencidas ? tx('toca ponerse al día') : tx('nada atrasado'), tone: s.vencidas ? 'hv-alert' : '' }),
      statCard({ label: tx('Hechas esta semana'), count: { n: s.hechasSemana, fmt: 'int' }, text: String(s.hechasSemana), sub: tx('últimos 7 días') })]);
    byId.clear();
    for (const t of all) byId.set(t.id, t);
    const drop = (status) => async (id) => {
      const t = byId.get(id);
      if (t) await moveTo(t, status).catch(() => {});
    };
    const doneAll = tasks.filter((t) => t.status === 'hecha').sort((a, b) => millis(b.closedAt) - millis(a.closedAt));
    const recent = doneAll.filter((t) => daysBetween(gtDay(millis(t.closedAt)), today()) <= DONE_DAYS);
    const doneShown = state.moreDone ? doneAll : recent;
    flipSwap(() => board.querySelectorAll('.task-card'), () => board.replaceChildren(el('div', { class: 'task-board' },
      column('abierta', tx('Abiertas'), sortTasks(tasks.filter((t) => t.status === 'abierta')), drop('abierta')),
      column('en_curso', tx('En curso'), sortTasks(tasks.filter((t) => t.status === 'en_curso')), drop('en_curso')),
      column('hecha', tx('Hechas'), doneShown, drop('hecha'),
        !state.moreDone && doneAll.length > recent.length
          ? el('button', { type: 'button', class: 'ghost small', onclick: () => { state.moreDone = true; paint(); } }, tx('Ver {n} más (de hace más de {d} días)', { n: doneAll.length - recent.length, d: DONE_DAYS }))
          : null))));
  }
  mineBtn.addEventListener('click', () => { state.mine = !state.mine; paint(); });
  appFilter.addEventListener('change', () => { state.app = appFilter.value; paint(); });
  prioFilter.addEventListener('change', () => { state.priority = prioFilter.value; paint(); });

  fill(view,
    pageHead(tx('Tareas'), tx('El único lugar donde vive un pendiente: todo el equipo ve lo mismo.')),
    banner,
    el('section', { class: 'panel' }, el('h3', {}, tx('Nueva tarea')), form, msg),
    stats,
    el('div', { class: 'row tasks-filters' }, appFilter, prioFilter, el('div', { class: 'seg', role: 'group', 'aria-label': tx('Para quién') }, mineBtn)),
    board);
  triageBanner(db).then((node) => fill(banner, node)).catch(() => {});
  await paint();
  enterView(view, { key: 'tareas', selector: '.hv-stat, .task-col, .task-card, .panel' });
}

/** "Triage pendiente" notice while the old actions have not been decided. */
export async function triageBanner(db) {
  if (inSpace()) return null;
  const snap = await getDoc(doc(db, 'triage', TRIAGE_DOC)).catch(softFail(null, 'el aviso de triage'));
  if (!snap?.exists() || snap.data().doneAt) return null;
  const n = (snap.data().items || []).filter((x) => !x.done).length;
  return el('a', { class: 'panel triage-banner', href: '#/tareas/triage' },
    el('strong', {}, `Triage pendiente: ${n} acciones viejas por revisar`),
    el('span', { class: 'muted small' }, 'Marca cuáles son reales (pasan a tareas) y cuáles mueren. 10-15 min. →'));
}

// ---------- #/tareas/triage: one-time decision on the old actions extracted from the markdown ----------
export async function renderTriage(view, ctx) {
  const { db, user } = ctx;
  v2View(view, 'v2-page');
  fill(view, pageHead('Triage de acciones viejas'), skeleton({ lines: 6 }));
  const ref = doc(db, 'triage', TRIAGE_DOC);
  const snap = await getDoc(ref);
  if (!snap.exists()) { fill(view, pageHead('Triage de acciones viejas'), emptyState('check', 'No hay triage', 'No hay acciones viejas por revisar.')); return; }
  const data = snap.data();
  const pending = (data.items || []).filter((x) => !x.done);
  const already = (data.items || []).filter((x) => x.done);

  if (data.doneAt) {
    const real = Object.values(data.decisions || {}).filter((v) => String(v).startsWith('real')).length;
    fill(view, pageHead('Triage de acciones viejas'),
      el('section', { class: 'panel' },
        el('p', {}, `✓ Hecho el ${data.doneAt.toDate().toLocaleDateString('es')} por ${authorName(data.doneBy)}: ${real} pasaron a tareas y ${pending.length - real} murieron.`),
        el('p', { class: 'muted small' }, data.vault_marked_at
          ? 'Sus líneas ya están tachadas en la bóveda ("→ en Bibliotecario" o "descartado").'
          : 'Sus líneas se tachan en la bóveda con el próximo sync de notas (esta noche o al correr npm run sync:notes).'),
        el('a', { href: '#/tareas' }, 'Ver las tareas →')));
    return;
  }

  // Draft in this browser only (a convenience if the page reloads); the decision is saved once, at the end.
  let draft = {};
  try { draft = JSON.parse(localStorage.getItem(TRIAGE_DRAFT) || '{}') || {}; } catch { draft = {}; }
  const saveDraft = () => { try { localStorage.setItem(TRIAGE_DRAFT, JSON.stringify(draft)); } catch { /* private mode */ } };
  const counts = el('p', { class: 'triage-counts' });
  const finish = el('button', { type: 'button' });
  const msg = el('p', { class: 'notice', role: 'status' });

  const paintBar = () => {
    const real = pending.filter((x) => draft[x.id]?.v === 'real').length;
    const dead = pending.filter((x) => draft[x.id]?.v === 'muere').length;
    const left = pending.length - real - dead;
    counts.textContent = `Reales ${real} · Mueren ${dead} · Sin decidir ${left}`;
    finish.textContent = left ? `Terminar: crear ${real} tarea(s) (las ${left} sin decidir mueren)` : `Terminar: crear ${real} tarea(s)`;
  };

  function item(x) {
    const d = draft[x.id] || (draft[x.id] = { v: null, text: x.text, assignee: owner().person, projectId: x.projectId });
    const card = el('li', { class: 'triage-item' });
    const textIn = el('textarea', { rows: 2, maxlength: 500, 'aria-label': 'Texto de la tarea' });
    textIn.value = d.text;
    textIn.addEventListener('input', () => { d.text = textIn.value; saveDraft(); });
    const who = el('select', { 'aria-label': tx('Para quién') }, assignees().map((a) => el('option', { value: a.value }, tx('Para {who}', { who: lowerName(a.label) }))));
    who.value = d.assignee;
    who.addEventListener('change', () => { d.assignee = who.value; saveDraft(); });
    const realBox = el('div', { class: 'triage-edit' }, textIn, who);
    const btn = (v, label) => el('button', {
      type: 'button', class: `small triage-${v}`, 'aria-pressed': String(d.v === v),
      onclick: () => { d.v = d.v === v ? null : v; saveDraft(); paint(); paintBar(); },
    }, label);
    const paint = () => {
      card.className = `triage-item${d.v ? ` is-${d.v}` : ''}`;
      realBox.hidden = d.v !== 'real';
      fill(card,
        el('p', { class: 'triage-text' }, x.text),
        el('p', { class: 'source' }, [x.source, x.section, x.date].filter(Boolean).join(' · ')),
        el('div', { class: 'row' }, btn('real', 'Real → tarea'), btn('muere', 'Muere')),
        realBox);
    };
    paint();
    return card;
  }

  finish.addEventListener('click', async () => {
    finish.disabled = true; msg.textContent = 'Guardando…';
    try {
      const batch = writeBatch(baseOf(db));
      const decisions = {};
      for (const x of pending) {
        const d = draft[x.id];
        if (d?.v === 'real' && String(d.text || '').trim()) {
          const tRef = doc(collection(db, 'tasks'));
          batch.set(tRef, newTaskData(user, { text: d.text, projectId: d.projectId, assignee: d.assignee, origin: 'migrada' }));
          decisions[x.id] = `real:${tRef.id}`;
        } else decisions[x.id] = 'muere';
      }
      batch.update(ref, { decisions, doneBy: user.email, doneAt: serverTimestamp() });
      await batch.commit();
      try { localStorage.removeItem(TRIAGE_DRAFT); } catch { /* ignore */ }
      location.hash = '#/tareas';
    } catch (err) { msg.textContent = `No se pudo guardar (${err.code || 'error'}). No se creó nada; vuelve a intentar.`; finish.disabled = false; }
  });

  const groups = new Map();
  for (const x of pending) groups.set(x.projectName, [...(groups.get(x.projectName) || []), x]);
  paintBar();
  fill(view,
    pageHead('Triage de acciones viejas', `${pending.length} acciones que el sistema viejo sacaba del markdown. Marca las reales: pasan a tareas. El resto muere. Después, sus líneas se tachan en la bóveda.`),
    ...[...groups].map(([name, items]) => el('section', { class: 'panel' }, el('h3', {}, name),
      el('ul', { class: 'triage-list' }, items.map(item)))),
    ...(already.length ? [el('details', { class: 'panel' },
      el('summary', {}, `Ya estaban marcadas hechas en la web (${already.length}): solo se tachan en la bóveda`),
      el('ul', { class: 'muted small' }, already.map((x) => el('li', {}, `${x.projectName}: ${x.text}`))))] : []),
    el('div', { class: 'triage-bar' }, counts, finish, msg));
  enterView(view, { key: 'triage', selector: '.panel', max: 12 });
}
