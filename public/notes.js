// Notes ("bitácora") and ideas. Owners create, edit and delete; firestore.rules validates the shape.
// An idea is a note with type 'idea' and a structured `idea` map; projectId '_ideas' = "Por clasificar".
import { friendlyError } from './error-rules.js';
import { nameOf } from './people-rules.js';
import { originalToKeep } from './message-rules.js';
import {
  collection, query, where, addDoc, updateDoc, deleteDoc, doc, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { el, fill, tag, today, withMic, skeleton, deleteWithUndo } from './ui.js';
import { readDocs } from './data.js';
import { photoStrip } from './photos.js';
import { PRIORITIES } from './task-rules.js';
// Circular on purpose (tasks.js uses newNoteData): both sides only call these at run time, never while loading.
import { taskForm, noteToTask, taskAppName } from './tasks.js';

export const NOTE_TYPES = [
  { value: 'idea', label: 'Idea' },
  { value: 'feedback', label: 'Feedback' },
  { value: 'pendiente', label: 'Pendiente (antes de Tareas)' }, // history only: new pending items are tasks (tasks.js)
  { value: 'decision', label: 'Decisión' },
  { value: 'fallo', label: 'Fallo' },
];
export { PRIORITIES };
export const IDEAS_PROJECT_ID = '_ideas';
export const IDEAS_PROJECT_LABEL = 'Por clasificar (proyecto nuevo)';
const MAX_TEXT = 5000;
const typeLabel = (v) => NOTE_TYPES.find((t) => t.value === v)?.label || v;
const prioLabel = (v) => PRIORITIES.find((t) => t.value === v)?.label || v;
export const authorName = nameOf;

// ---------- data ----------
const stamp = (user) => ({ updatedBy: user.email, updatedAt: serverTimestamp() });
const sortNotes = (notes) => notes.sort((a, b) =>
  (b.date + String(b.createdAt?.seconds ?? 9e9)).localeCompare(a.date + String(a.createdAt?.seconds ?? 9e9)));

/** Text stored for an idea when the form has no extra notes. */
export function ideaText(idea, extra) {
  const t = String(extra || '').trim();
  if (t) return t;
  return [idea.problem && `Problema: ${idea.problem}`, idea.audience && `Para quién: ${idea.audience}`, idea.solution && `Solución: ${idea.solution}`]
    .filter(Boolean).join('\n') || idea.title;
}

/** The exact document shape firestore.rules accepts for a new note (also used in batched writes). */
export function newNoteData(user, { projectId, date, type, text, source = 'user', idea = null, actionId = null, photos = [], original = '' }) {
  const keep = originalToKeep(original, text);
  return {
    projectId, date, type, text: String(text).trim().slice(0, MAX_TEXT), source,
    ...(keep ? { original: keep } : {}),
    ...(idea ? { idea } : {}),
    // Photo ids (photos/): rules allow them only with an action answer or source 'ai-chat'.
    ...(photos.length ? { photos } : {}),
    ...(actionId ? { actionId } : {}),
    createdBy: user.email, createdAt: serverTimestamp(), ...stamp(user),
  };
}

export function addNote(db, user, fields) {
  return addDoc(collection(db, 'notes'), newNoteData(user, fields));
}

export const updateNote = (db, user, id, changes) => updateDoc(doc(db, 'notes', id), { ...changes, ...stamp(user) });
export const removeNote = (db, id) => deleteDoc(doc(db, 'notes', id));

export async function loadNotes(db, projectId) {
  const q = projectId ? query(collection(db, 'notes'), where('projectId', '==', projectId)) : collection(db, 'notes');
  const snap = await readDocs(q, `notes:${projectId || 'all'}`);
  return sortNotes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
}

// ---------- forms ----------
function select(options, value, label) {
  return el('select', { 'aria-label': label }, options.map((o) => el('option', { value: o.value, selected: o.value === value }, o.label)));
}

function submitHandler(form, button, msg, run) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    button.disabled = true;
    try { await run(); } catch (err) {
      msg.textContent = `No se pudo guardar (${err.code || friendlyError(err) || 'error'}).`;
      button.disabled = false;
    }
  });
}

/** Generic note form (date, type, text). */
function noteForm({ date = today(), type = 'idea', text = '' }, submitLabel, onSubmit, onCancel) {
  const dateIn = el('input', { type: 'date', value: date, required: true, 'aria-label': 'Fecha' });
  // Bug reports have their own form (Fallos page).
  const typeIn = select(NOTE_TYPES.filter((t) => t.value !== 'fallo' && (t.value !== 'pendiente' || type === 'pendiente')), type, 'Tipo');
  const textIn = el('textarea', { rows: 3, maxlength: MAX_TEXT, required: true, placeholder: 'Escribe una nota…', 'aria-label': 'Texto' });
  textIn.value = text;
  const msg = el('p', { class: 'notice', role: 'status' });
  const submit = el('button', { type: 'submit' }, submitLabel);
  const form = el('form', { class: 'note-form' },
    el('div', { class: 'row' }, dateIn, typeIn), withMic(textIn),
    el('div', { class: 'row' }, submit, onCancel && el('button', { type: 'button', class: 'ghost', onclick: onCancel }, 'Cancelar')), msg);
  dateIn.style.width = 'auto'; typeIn.style.width = 'auto';
  submitHandler(form, submit, msg, () => onSubmit({ date: dateIn.value, type: typeIn.value, text: textIn.value }));
  return form;
}

/**
 * Fixed idea format: title, problem, audience, solution, project (or new), priority (+ optional notes).
 * Used by the manual form and by the AI flow (prefilled, editable before saving).
 */
export function ideaForm({ projects, initial = {}, submitLabel = 'Guardar idea', onSubmit, onCancel, projectLocked = false }) {
  const i = initial.idea || {};
  const field = (label, input) => el('label', {}, label, input);
  const title = el('input', { required: true, maxlength: 200, value: i.title || '', placeholder: 'Nombre corto de la idea' });
  const problem = el('textarea', { rows: 2, maxlength: 2000, placeholder: '¿Qué problema resuelve?' });
  const audience = el('input', { maxlength: 2000, value: i.audience || '', placeholder: 'Para quién es' });
  const solution = el('textarea', { rows: 2, maxlength: 2000, placeholder: '¿Cómo lo resolvería?' });
  const extra = el('textarea', { rows: 3, maxlength: MAX_TEXT, placeholder: 'Notas (opcional)' });
  problem.value = i.problem || ''; solution.value = i.solution || ''; extra.value = initial.text || '';
  const projectOptions = [
    ...projects.filter((p) => p.status !== 'Archived').map((p) => ({ value: p.id, label: p.name })),
    { value: IDEAS_PROJECT_ID, label: IDEAS_PROJECT_LABEL },
  ];
  const project = select(projectOptions, initial.projectId || IDEAS_PROJECT_ID, 'Proyecto');
  const priority = select(PRIORITIES, i.priority || 'media', 'Prioridad');
  const msg = el('p', { class: 'notice', role: 'status' });
  const submit = el('button', { type: 'submit' }, submitLabel);
  const form = el('form', { class: 'idea-form' },
    field('Título', withMic(title)), field('Problema', withMic(problem)), field('Para quién', withMic(audience)), field('Solución', withMic(solution)),
    projectLocked ? field('Prioridad', priority) : el('div', { class: 'two' }, field('Proyecto', project), field('Prioridad', priority)),
    field('Notas', withMic(extra)),
    el('div', { class: 'row' }, submit, onCancel && el('button', { type: 'button', class: 'ghost', onclick: onCancel }, 'Cancelar')), msg);
  submitHandler(form, submit, msg, () => {
    const idea = {
      title: title.value.trim(), problem: problem.value.trim(), audience: audience.value.trim(),
      solution: solution.value.trim(), priority: priority.value,
    };
    if (!idea.title) throw new Error('falta el título');
    return onSubmit({ projectId: project.value, idea, text: ideaText(idea, extra.value) });
  });
  return form;
}

// ---------- rendering ----------
export function ideaFields(idea) {
  if (!idea) return null;
  const line = (k, v) => v && el('div', {}, el('b', {}, `${k}: `), v);
  return el('div', { class: 'idea-fields' },
    line('Problema', idea.problem), line('Para quién', idea.audience), line('Solución', idea.solution));
}

/**
 * One note/idea row with edit, delete and (for ideas) move-to-project.
 * `ctx` = { db, user, projects, onChange }
 */
export function noteItem(n, ctx) {
  const { db, user, projects, onChange } = ctx;
  const li = el('li', { class: 'note' });
  const projectName = (id) => (id === IDEAS_PROJECT_ID ? 'Por clasificar' : projects.find((p) => p.id === id)?.name || id);

  // replaceChildren() would print null/false as text, so drop empty parts first.
  // Bug reports are managed on the Fallos page; here they are a compact, read-only row.
  if (n.bug) {
    fill(li,
      el('div', { class: 'row' }, tag('Fallo', 'type-fallo'), tag(n.bug.status, 'plain'),
        el('a', { href: `#/p/${encodeURIComponent(n.projectId)}`, class: 'small' }, projectName(n.projectId)),
        el('span', { class: 'muted small' }, `${n.date} · ${authorName(n.createdBy)} ${n.bug.severity ? ` · gravedad ${n.bug.severity}` : ''}`)),
      el('h2', {}, n.bug.title),
      el('a', { href: `#/control/fallos/app/${encodeURIComponent(n.projectId)}`, class: 'small' }, 'Ver y gestionar en Fallos'));
    return li;
  }
  const view = () => li.replaceChildren(...[
    el('div', { class: 'row' },
      tag(typeLabel(n.type), `type-${n.type}`),
      n.proposal && tag('Propuesta de Claude', 'type-idea'),
      n.idea && tag(`Prioridad ${prioLabel(n.idea.priority)}`, `prio-${n.idea.priority}`),
      el('a', { href: `#/p/${encodeURIComponent(n.projectId)}`, class: 'small' }, projectName(n.projectId)),
      el('span', { class: 'muted small' }, `${n.date} · ${authorName(n.createdBy)}${n.source === 'ai-chat' ? ' · con IA' : ''}`)),
    n.idea ? el('h2', {}, n.idea.title) : null,
    ideaFields(n.idea),
    (!n.idea || n.text !== ideaText(n.idea, '')) && el('p', { class: 'note-text' }, n.text),
    n.original && el('details', { class: 'note-original' }, el('summary', { class: 'small' }, 'Lo que escribiste tal cual'), el('p', { class: 'note-text' }, n.original)),
      n.proposal && el('p', { class: 'muted small' }, 'Es una propuesta, no un hecho: la decide quien administra.'),
    photoStrip(db, n.photos),
    n.source === 'ai-chat' && (n.photos?.length || 0) < 4 && el('a', { href: `#/foto/${n.id}`, class: 'small' }, 'Subir foto'),
    el('div', { class: 'row' }, ...[
      el('button', { type: 'button', class: 'ghost small', onclick: edit }, 'Editar'),
      // Ideas have their own flow; a note with photos would lose them (tasks carry text only).
      !n.idea && !n.photos?.length && el('button', { type: 'button', class: 'ghost small', onclick: toTask, title: 'Es algo por hacer: pásala a Tareas (sale de la bitácora)' }, 'Pasar a tarea'),
      el('button', { type: 'button', class: 'ghost small', onclick: askDelete }, 'Borrar')].filter(Boolean)),
  ].filter(Boolean));

  const toTask = () => li.replaceChildren(taskForm({
    projects, user, initial: { text: n.text.slice(0, 500), projectId: n.projectId }, submitLabel: 'Crear tarea y quitar la nota',
    notice: n.text.length > 500 ? `La nota tiene ${n.text.length} caracteres y una tarea admite 500: revisa el texto recortado.` : '',
    onCancel: view,
    onSubmit: async (v) => {
      await noteToTask(db, user, n, v);
      li.replaceChildren(el('p', { class: 'small' }, `✓ Pasada a tarea en ${taskAppName(projects, v.projectId)}. `, el('a', { href: '#/tareas' }, 'Ver tareas')));
      setTimeout(onChange, 2500);
    },
  }));

  const edit = () => li.replaceChildren(n.idea
    ? ideaForm({
      projects, initial: { projectId: n.projectId, idea: n.idea, text: n.text === ideaText(n.idea, '') ? '' : n.text },
      submitLabel: 'Guardar', onCancel: view,
      onSubmit: async (v) => { await updateNote(db, user, n.id, v); await onChange(); },
    })
    : noteForm(n, 'Guardar', async (v) => {
      await updateNote(db, user, n.id, { ...v, text: v.text.trim().slice(0, MAX_TEXT) });
      await onChange();
    }, view));

  // No question: hidden now, "Deshacer" for a few seconds, then really deleted (ui.js deleteWithUndo).
  const askDelete = () => deleteWithUndo({
    node: li, message: 'Nota borrada',
    commit: async () => { await removeNote(db, n.id); await onChange(); },
  });

  view();
  return li;
}

/** Bitácora panel for one project (inside the project detail). */
export function notesPanel(ctx, projectId) {
  const body = el('div', {}, skeleton());
  const section = el('section', { class: 'panel panel-wide', id: 'bitacora' }, el('h3', {}, 'Bitácora'), body);
  async function refresh() {
    let notes;
    try { notes = await loadNotes(ctx.db, projectId); } catch (err) {
      body.replaceChildren(el('p', { class: 'notice' }, `No se pudieron cargar las notas (${err.code || 'error'}).`));
      return;
    }
    const itemCtx = { ...ctx, onChange: refresh };
    fill(body,
      noteForm({}, 'Agregar nota', async (v) => { await addNote(ctx.db, ctx.user, { projectId, ...v }); await refresh(); }),
      notes.length ? el('ul', { class: 'note-list' }, notes.map((n) => noteItem(n, itemCtx))) : el('p', { class: 'muted' }, 'Sin notas todavía.'));
  }
  refresh();
  return section;
}
