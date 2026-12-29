// Lo que se puede hacer con una tarea desde el Resumen y desde Decidir. Todo pasa por las mismas escrituras de siempre
// (firestore.rules): la decisión queda como respuesta (tasks/{id}/comments, solo agregar: es el registro de quién decidió y cuándo) y la
// tarea se cierra con setTaskDone. Deshacer = reabrirla; la respuesta queda, porque las respuestas no se borran.
import { collection, doc, updateDoc, writeBatch, increment, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { baseOf } from './data.js';
import { uploadPhotos } from './photos.js';
import { setTaskDone } from './tasks.js';
import { DECISION_PREFIX } from './task-rules.js';
import { today, gtDay } from './dates.js';
import { logUse } from './ai.js';
import { tx } from './i18n.js';

/** La respuesta y el contador de la tarea van juntos: firestore.rules exige los dos. */
export async function saveReply({ db, user }, taskId, text, photos) {
  const ids = await uploadPhotos(db, user, photos);
  const task = doc(db, 'tasks', taskId);
  const batch = writeBatch(baseOf(db));
  batch.set(doc(collection(db, 'tasks', taskId, 'comments')), {
    text, via: 'web', ...(ids.length ? { photos: ids } : {}), createdBy: user.email, createdAt: serverTimestamp(),
  });
  batch.update(task, { replyCount: increment(1), lastReplyBy: user.email, lastReplyAt: serverTimestamp() });
  await batch.commit();
}

const ctxOf = ({ db, user }) => ({ db, user });

/** "Decisión: <texto>" en el hilo y la tarea hecha. */
export async function recordDecision(ctx, t, text) {
  const answer = String(text || '').trim().slice(0, 2000 - DECISION_PREFIX.length);
  if (!answer) throw new Error('empty');
  await saveReply(ctxOf(ctx), t.id, `${DECISION_PREFIX}${answer}`, []);
  await setTaskDone(ctx.db, ctx.user, t, true);
  logUse(ctx.user, 'decidir');
}

/** Hecha, sin escribir nada. */
export async function markDone(ctx, t) {
  await setTaskDone(ctx.db, ctx.user, t, true);
  logUse(ctx.user, 'decidir');
}

/** Ya no aplica: queda dicho en el hilo, para que se sepa por qué se cerró. */
export async function notApplicable(ctx, t, why = '') {
  await saveReply(ctxOf(ctx), t.id, why ? tx('Ya no aplica: {why} (la cerré desde el Resumen)', { why: String(why).trim() }) : tx('Ya no aplica. (la cerré desde el Resumen)'), []);
  await setTaskDone(ctx.db, ctx.user, t, true);
}

/** Para después: le pone fecha límite dentro de `days` días (sale de la fila de hoy y vuelve sola ese día). */
export function postpone(ctx, t, days = 7) {
  const due = gtDay(Date.parse(`${today()}T18:00:00Z`) + days * 86400000);
  return updateDoc(doc(ctx.db, 'tasks', t.id), { dueDate: due, updatedBy: ctx.user.email, updatedAt: serverTimestamp() }).then(() => due);
}

/** Quita lo que hizo postpone (vuelve a su fecha de antes, o a ninguna). */
export const restoreDue = (ctx, t) => updateDoc(doc(ctx.db, 'tasks', t.id), { dueDate: t.dueDate || null, updatedBy: ctx.user.email, updatedAt: serverTimestamp() });

/** Reabrir (deshacer un cierre). */
export const reopen = (ctx, t) => setTaskDone(ctx.db, ctx.user, t, false);

/**
 * La misma respuesta para varias tareas (un lote), una por una. `onStep(done, total)` avisa el avance. Devuelve { closed, failed }:
 * si una falla, las demás siguen, y se dice cuántas no se pudieron.
 */
export async function closeBatch(ctx, tasks, answer, onStep = () => {}) {
  const closed = [];
  const failed = [];
  for (const t of tasks) {
    try { await saveReply(ctxOf(ctx), t.id, answer, []); await setTaskDone(ctx.db, ctx.user, t, true); closed.push(t); } catch (err) { console.error(err); failed.push(t); }
    onStep(closed.length + failed.length, tasks.length);
  }
  logUse(ctx.user, 'decidir');
  return { closed, failed };
}
