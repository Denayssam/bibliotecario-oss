// #/tarea/<id>: una tarea con su hilo de respuestas (tasks/{id}/comments). Es el enlace del correo "Tarea para ti" (worker/src/task-mail.js) y
// el lugar para subir la captura que un Claude no puede mandar (reply_task). Contestar no cierra: lo decide la casilla.
import { collection, doc, getDoc, getDocs } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { el, fill, pageHead, skeleton, withMic, gtDay, toast, linked } from './ui.js';
import { photoPicker, photoStrip } from './photos.js';
import { friendlyError } from './error-rules.js';
import { taskChips, taskAppName, assigneeLabel, setTaskDone, isPending } from './tasks.js';
import { taskMillis, isDecisionReply } from './task-rules.js';
import { saveReply } from './decide-actions.js';
import { contextPanel } from './brief.js';
import { loadNotes, authorName } from './notes.js';
import { logUse, callAi } from './ai.js';
import { v2View, enterView } from './home-v2.js';
import { loadPrs, prItems } from './prs.js';
import { prsFor } from './github-rules.js';

function replyForm(ctx, t, onDone) {
  const text = el('textarea', { rows: 4, maxlength: 2000, placeholder: 'Qué decidiste, qué viste o qué te falta… (puedes dictarlo)', 'aria-label': 'Tu respuesta' });
  const done = el('input', { type: 'checkbox' });
  const send = el('button', { type: 'submit' }, 'Enviar respuesta');
  const msg = el('p', { class: 'notice', role: 'status' });
  const form = el('form', { class: 'note-form' });
  const picker = photoPicker(form);
  form.append(withMic(text), picker.node, isPending(t) ? el('label', { class: 'row' }, done, 'Con esto la tarea queda hecha') : '', el('div', { class: 'row' }, send), msg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const answer = text.value.trim();
    const photos = picker.getPhotos();
    if (!answer && !photos.length) { msg.textContent = 'Escribe algo o agrega una captura.'; text.focus(); return; }
    send.disabled = true; msg.textContent = 'Enviando…';
    try { await saveReply(ctx, t.id, answer, photos); } catch (err) {
      msg.textContent = `No se pudo enviar (${err.code || friendlyError(err) || 'error'}). Tu respuesta sigue aquí: vuelve a intentar.`;
      send.disabled = false;
      return;
    }
    logUse(ctx.user, 'responder');
    let closed = false;
    if (done.checked) {
      try { await setTaskDone(ctx.db, ctx.user, t, true); closed = true; } catch { toast('La respuesta se guardó, pero la tarea no se pudo cerrar.'); }
    }
    if (closed || !done.checked) toast(closed ? 'Respuesta enviada y tarea hecha' : 'Respuesta enviada');
    await onDone();
  });
  return form;
}

const RECEIPT = [['changed', 'Qué cambió'], ['links', 'Enlaces'], ['tests', 'Pruebas'], ['left', 'No se hizo']];
/** Cómo la cerró un agente (close_task). */
const receiptPanel = (r) => el('section', { class: 'panel' }, el('h2', {}, 'Recibo de cierre'),
  el('dl', { class: 'receipt' }, RECEIPT.filter(([k]) => r[k]).flatMap(([k, label]) => [el('dt', {}, label), el('dd', { class: 'note-text' }, linked(r[k]))])));

export async function renderTask(view, ctx, id) {
  const { db, user, projects } = ctx;
  v2View(view, 'v2-page');
  fill(view, pageHead('Tarea'), skeleton({ lines: 4 }));
  const snap = await getDoc(doc(db, 'tasks', id));
  if (!snap.exists()) {
    fill(view, pageHead('Tarea'), el('p', { class: 'notice' }, 'Esa tarea ya no existe. ', el('a', { href: '#/tareas' }, 'Ver todas las tareas')));
    return;
  }
  const t = { id, ...snap.data() };
  const [allPrs, notes] = await Promise.all([loadPrs(db), loadNotes(db).catch(() => [])]);
  const prs = prsFor(allPrs, `tarea:${id}`, t.receipt?.links);
  const thread = (await getDocs(collection(db, 'tasks', id, 'comments'))).docs.map((d) => d.data())
    .sort((a, b) => (taskMillis(a.createdAt) || Infinity) - (taskMillis(b.createdAt) || Infinity));
  const reload = () => renderTask(view, ctx, id);
  const toggle = el('button', { type: 'button', class: 'ghost', onclick: async () => {
    toggle.disabled = true;
    try { await setTaskDone(db, user, t, isPending(t)); await reload(); } catch (err) { toggle.disabled = false; toast(`No se pudo guardar (${err.code || 'error'})`); }
  } }, isPending(t) ? 'Marcar como hecha' : 'Reabrir');
  const claim = el('p', { class: 'muted', role: 'status' });
  if (isPending(t)) callAi(user, '/claims', { id }).then((r) => { claim.textContent = r.text ? `Ahora ${r.text}.` : ''; }).catch(() => {}); // es un extra: sin él la tarea se lee igual
  fill(view,
    pageHead('Tarea', `${taskAppName(projects, t.projectId)} · para ${assigneeLabel(t.assignee)} · la creó ${authorName(t.createdBy)}${t.createdAt ? ` el ${gtDay(taskMillis(t.createdAt))}` : ''}`),
    el('section', { class: 'panel' }, el('p', { class: 'note-text' }, t.text), taskChips(t) || '', claim,
      el('div', { class: 'row' }, isPending(t) ? '' : el('span', { class: 'muted' }, 'Hecha'), toggle)),
    el('section', { class: 'panel' }, el('h2', {}, 'De dónde viene'), contextPanel(t, { notes, projects, prs: [] }),
      isPending(t) ? el('div', { class: 'row' }, el('a', { class: 'tn-link', href: `#/decidir/${id}` }, 'Decidir con un toque')) : ''),
    t.receipt && !isPending(t) ? receiptPanel(t.receipt) : '',
    prs.length ? el('section', { class: 'panel' }, el('h2', {}, 'En GitHub'), prItems(prs)) : '',
    el('section', { class: 'panel' }, el('h2', {}, thread.length ? `Respuestas (${thread.length})` : 'Respuestas'),
      thread.length ? el('ul', { class: 'note-list' }, thread.map((c) => el('li', { class: isDecisionReply(c) ? 'is-decision' : null },
        el('span', { class: 'muted small' }, `${authorName(c.createdBy)}${c.via === 'claude' ? ' (por su Claude)' : ''} · ${c.createdAt ? gtDay(taskMillis(c.createdAt)) : 'ahora'}`),
        c.text ? el('p', { class: 'note-text' }, c.text) : '', photoStrip(db, c.photos) || '')))
        : el('p', { class: 'muted' }, 'Nadie ha contestado todavía.'),
      replyForm(ctx, t, reload)),
    el('p', {}, el('a', { href: '#/tareas' }, 'Todas las tareas')));
  enterView(view, { key: 'tarea', selector: '.panel', max: 4 });
}

/** Abrirla cuenta como uso; repintarla después de contestar, no. */
export function openTask(view, ctx, id) {
  logUse(ctx.user, 'ver_tarea');
  return renderTask(view, ctx, id);
}
