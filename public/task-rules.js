// Task rules with no DOM and no network: shared by the web (tasks.js), the Worker (mcp.js) and the Node tools (sync-notes).
// Contract of tasks/{id}: status abierta|en_curso|hecha; priority alta|media|baja (optional);
// dueDate 'YYYY-MM-DD' = a day in the team's zone (optional). "Pending" = anything not hecha.
import { today, daysBetween } from './dates.js';
import { tx } from './i18n.js';

export const STATUSES = ['abierta', 'en_curso', 'hecha'];
export const PRIORITIES = [
  { value: 'alta', label: tx('Alta') },
  { value: 'media', label: tx('Media') },
  { value: 'baja', label: tx('Baja') },
];
const PRIO_RANK = { alta: 0, media: 1, baja: 2 };
export const DUE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isPending = (t) => t.status !== 'hecha';
export const isValidDueDate = (s) => typeof s === 'string' && DUE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));
export const priorityLabel = (v) => PRIORITIES.find((p) => p.value === v)?.label || '';

/** Milliseconds of a Firestore Timestamp, a REST timestamp string or a Date; 0 when missing. */
export const taskMillis = (ts) => {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts.seconds) return ts.seconds * 1000;
  const n = Date.parse(ts);
  return Number.isNaN(n) ? 0 : n;
};

/** Where the due date stands: { days, overdue, label, kind } or null without a date. days < 0 = overdue. */
export function dueInfo(t, now = today()) {
  if (!t.dueDate) return null;
  const days = daysBetween(now, t.dueDate);
  if (days < 0) return { days, overdue: true, kind: 'vencida', label: days === -1 ? tx('vencida ayer') : tx('vencida hace {n} días', { n: -days }) };
  if (days === 0) return { days, overdue: false, kind: 'hoy', label: tx('vence hoy') };
  if (days === 1) return { days, overdue: false, kind: 'manana', label: tx('vence mañana') };
  return { days, overdue: false, kind: 'futura', label: tx('vence en {n} días', { n: days }) };
}

/** Pending order: en curso first, then overdue, then priority alta>media>baja>none, then nearest due date, then newest. */
export function sortTasks(tasks, now = today()) {
  const key = (t) => {
    const due = dueInfo(t, now);
    return [t.status === 'en_curso' ? 0 : 1, due?.overdue ? 0 : 1, PRIO_RANK[t.priority] ?? 3, t.dueDate ? due.days : Infinity, -taskMillis(t.createdAt)];
  };
  return [...tasks].sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    return 0;
  });
}

/** Short plain-text summary of the extras ("en curso · prioridad alta · vence mañana"), '' when there are none. */
export function taskExtras(t, now = today()) {
  return [t.status === 'en_curso' && tx('en curso'), t.priority && tx('prioridad {p}', { p: tx(t.priority) }), dueInfo(t, now)?.label].filter(Boolean).join(' · ');
}

// ---------- recommendations of the studies → "Decidir si aplicamos…" ----------
// A task with studyId = the study whose recommendation it decides. Applying it afterwards is the agents' work, not another task.
export const RECOMMENDATION_PREFIX = 'Decidir si aplicamos: ';
export const TASK_TEXT_MAX = 500;

/** Task text for a recommendation, cut with "…" so it fits the 500 characters the rules allow. */
export function recommendationTaskText(text) {
  const full = `${RECOMMENDATION_PREFIX}${String(text).replace(/\s+/g, ' ').trim()}`;
  return full.length <= TASK_TEXT_MAX ? full : `${full.slice(0, TASK_TEXT_MAX - 1).trimEnd()}…`;
}

/**
 * Where a study's recommendation stands: { state: 'sin_decidir' | 'en_decision' | 'decidida', task }.
 * Any pending task (abierta or en curso) with that studyId = en decisión (wins over a closed one); only closed ones = decidida.
 */
export function recommendationState(tasks, studyId) {
  const mine = (tasks || []).filter((t) => studyId && t.studyId === studyId);
  const pending = mine.find(isPending);
  if (pending) return { state: 'en_decision', task: pending };
  return mine.length ? { state: 'decidida', task: mine[0] } : { state: 'sin_decidir', task: null };
}

// ---------- context of a task ----------
// Optional fields of tasks/{id}, written when the task is created (web or a Claude through create_task) and editable later:
// context (why it exists and what is already known), source { kind, label, url? } (where it came from), options (2 to 4 answers for a
// decision, so it can be decided with one tap; source.date = the day of the mail, meeting or session the task came from) and recommendation (what the assistant suggests and why). firestore.rules validates the
// same limits. A task without them still works: the web rebuilds what it can (brief-rules.js) and says it was rebuilt.
export const SOURCE_KINDS = [
  { value: 'correo', label: tx('Un correo') },
  { value: 'sesion', label: tx('Una sesión de agente') },
  { value: 'chat', label: tx('Una conversación') },
  { value: 'estudio', label: tx('Un estudio') },
  { value: 'fallo', label: tx('Un fallo') },
  { value: 'reunion', label: tx('Una reunión') },
  { value: 'pr', label: tx('Un PR de GitHub') },
  { value: 'aviso', label: tx('Un aviso del sistema') },
  { value: 'otro', label: tx('Otro') },
];
export const CONTEXT_LIMITS = { context: 1500, label: 200, url: 500, option: 100, options: 4, recommendation: 300 };
const oneLine = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const block = (s, n) => String(s ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
export const sourceKindLabel = (v) => SOURCE_KINDS.find((k) => k.value === v)?.label || tx('Otro');

/** "a | b | c", a list or nothing → up to 4 distinct non-empty answers. */
export function parseOptions(v) {
  const list = Array.isArray(v) ? v : String(v ?? '').split(/\s*\|\s*|\n+/);
  const out = [];
  for (const x of list) {
    const o = oneLine(x, CONTEXT_LIMITS.option);
    if (o && !out.some((y) => y.toLowerCase() === o.toLowerCase())) out.push(o);
  }
  return out.slice(0, CONTEXT_LIMITS.options);
}

/**
 * The context fields as firestore.rules accepts them, plus what was dropped and why: { fields, dropped: [text] }.
 * Only the given ones are returned (an empty value is left out, never written as ''). A url that is not https is dropped and said.
 */
export function cleanTaskContext({ context, sourceKind, sourceLabel, sourceUrl, sourceDate, options, recommendation } = {}) {
  const fields = {};
  const dropped = [];
  const c = block(context, CONTEXT_LIMITS.context);
  if (c) fields.context = c;
  const label = oneLine(sourceLabel, CONTEXT_LIMITS.label);
  const url = oneLine(sourceUrl, CONTEXT_LIMITS.url);
  const kind = SOURCE_KINDS.some((k) => k.value === sourceKind) ? sourceKind : (label || url ? 'otro' : null);
  if (sourceKind && !SOURCE_KINDS.some((k) => k.value === sourceKind)) dropped.push(tx('tipo de fuente "{kind}" (no existe; quedó como otro)', { kind: oneLine(sourceKind, 30) }));
  if (url && !/^https:\/\/[^\s]+$/i.test(url)) dropped.push(tx('el enlace de la fuente (solo se guardan enlaces https)'));
  const date = isValidDueDate(sourceDate) ? sourceDate : null;
  if (sourceDate && !date) dropped.push(tx('la fecha de la fuente (usa YYYY-MM-DD)'));
  if (kind) fields.source = { kind, label: label || sourceKindLabel(kind), ...(url && /^https:\/\/[^\s]+$/i.test(url) ? { url } : {}), ...(date ? { date } : {}) };
  const opts = parseOptions(options);
  if (opts.length === 1) dropped.push(tx('una sola opción (hacen falta 2 a 4)'));
  else if (opts.length) fields.options = opts;
  const r = oneLine(recommendation, CONTEXT_LIMITS.recommendation);
  if (r) fields.recommendation = r;
  return { fields, dropped };
}

/** A decision is recorded as an answer that starts like this (tasks/{id}/comments are append-only: the record cannot be edited). */
export const DECISION_PREFIX = tx('Decisión: ');
/** Both languages count: a team can switch its language and keep its history. */
export const isDecisionReply = (c) => [DECISION_PREFIX, 'Decisión: '].some((p) => String(c?.text || '').startsWith(p));
