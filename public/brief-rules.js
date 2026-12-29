// Resumen ejecutivo: no las tareas una por una, sino las siguientes decisiones, y de cada pendiente de dónde viene, de qué app es
// y cuándo se tomó la decisión. Reglas puras, sin DOM ni red: las usan public/brief.js, public/decide.js y worker/test/brief-rules.test.mjs.
// No guarda nada nuevo: lee las tareas, las notas y los PR que ya existen. Lo que deduce del texto lo marca como deducido.
import { today, daysBetween, gtDay, weekStart } from './dates.js';
import { isPending, dueInfo, taskMillis, RECOMMENDATION_PREFIX, sourceKindLabel } from './task-rules.js';

/**
 * Qué tipo de acto pide cada tarea. El orden importa: gana el primero que encaja. `batch` = se puede cerrar en lote con una sola
 * respuesta (porque la respuesta es la misma para todas). `weight` = cuánto pesa en "las siguientes decisiones".
 */
export const ACTS = [
  { id: 'seguridad', label: 'Avisos de seguridad', one: 'Aviso de seguridad', verb: 'Confirmar', batch: 'Todo en orden', weight: 40,
    // Solo lo que pide confirmar que fuiste tú (o revisar una alerta de acceso): "Confirmar con Ana el monto" no es un aviso de seguridad.
    re: /^confirmar (que fuiste|que fue|quien|con \S+ que fue)|^revisar la alerta\b|si no (fuiste|fue|la reconoces|lo reconoces)\b/ },
  { id: 'pagar', label: 'Pagos y facturas', one: 'Pago', verb: 'Pagar', weight: 70, re: /^pagar\b|\bfactura\b(?!.*\bsat\b)/ },
  { id: 'decidir', label: 'Decisiones', one: 'Decisión', verb: 'Decidir', weight: 100, re: /^(decidir|elegir|definir|escoger)\b|\bdecidir (si|que|el|la|las|los|cual|con)\b/ },
  { id: 'probar', label: 'Pruebas en un dispositivo', one: 'Prueba', verb: 'Probar', weight: 60, re: /^probar\b|testflight|en (tu|el) (celular|iphone|tel[eé]fono)|en android/ },
  { id: 'revisar', label: 'Revisar y aprobar', one: 'Revisión', verb: 'Revisar', weight: 80, re: /^(revisar|autorizar|aprobar|aceptar|mezclar|publicar)\b/ },
  { id: 'consola', label: 'Entrar a una consola', one: 'Consola', verb: 'Configurar', weight: 50, re: /^(activar|configurar|crear|agregar|poner|conectar|instalar|retirar|eliminar)\b|wrangler|botfather|cloudflare|consola/ },
  { id: 'contactar', label: 'Hacer o contactar', one: 'Encargo', verb: 'Hacer', weight: 55, re: /^(llamar|escribir|contestar|responder|dar seguimiento|entregar|pedir|conseguir|grabar|preparar|hacer)\b/ },
  { id: 'otro', label: 'Otras', one: 'Pendiente', verb: 'Resolver', weight: 45, re: /./ },
];
const ACT = Object.fromEntries(ACTS.map((a) => [a.id, a]));
export const actOf = (id) => ACT[id] || ACT.otro;

/** Sin acentos y en minúsculas, para comparar. */
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** El tipo de acto de una tarea (id de ACTS). Una tarea de un estudio siempre es decisión. */
export function classifyTask(t) {
  if (t.studyId || (Array.isArray(t.options) && t.options.length >= 2)) return 'decidir';
  const text = plain(t.text);
  return ACTS.find((a) => a.re.test(text))?.id || 'otro';
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** "13 dic" (con el año si no es el de `now`); '' sin día. */
export function dayLabel(day, now = today()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!m) return '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}${m[1] !== String(now).slice(0, 4) ? ` ${m[1]}` : ''}`;
}

/** Días que lleva esperando (desde que se creó, día de la zona del equipo). */
export const waitingDays = (t, now = today()) => {
  const ms = taskMillis(t.createdAt);
  return ms ? Math.max(0, daysBetween(gtDay(ms), now)) : 0;
};

/** Una tarea con fecha límite a más de LATER_DAYS días sale de la fila hasta que se acerque (así "La próxima semana" la saca de verdad). */
export const LATER_DAYS = 3;
export const isLater = (t, now = today()) => Boolean(t.dueDate) && (dueInfo(t, now)?.days ?? 0) > LATER_DAYS;

/** Los tipos que son decisiones de verdad (lo que el gerente decide); el resto se ve como cuenta por tipo. */
export const DECISION_ACTS = ['decidir', 'revisar'];

/** Si una opción es la que recomienda el asistente: la recomendación empieza con ella, o la nombra entera (no "sí" dentro de "así"). */
export function isRecommended(t, option) {
  const r = plain(t.recommendation);
  const o = plain(option);
  if (!r || !o) return false;
  return r.startsWith(o) || new RegExp(`(^|[^a-z0-9])${o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(r) && o.length >= 4;
}

/** Una tarea vieja sin movimiento: más de 21 días, sin respuestas y sin fecha límite. Puede que ya se haya hecho por fuera. */
export const STALE_DAYS = 21;
export const isStale = (t, now = today()) => isPending(t) && !t.dueDate && !t.replyCount && waitingDays(t, now) > STALE_DAYS;

/**
 * Qué tan pronto conviene tocarla: vencida y prioridad alta arriba; luego el peso del tipo de acto y lo que lleva esperando.
 * Es una regla, no una IA: el número no se muestra, solo el orden y la razón (`why`).
 */
export function urgency(t, now = today()) {
  const due = dueInfo(t, now);
  const act = actOf(classifyTask(t));
  let score = act.weight;
  if (due?.overdue) score += 1000 + Math.min(-due.days, 30) * 10;
  else if (due?.kind === 'hoy') score += 600;
  else if (due?.kind === 'manana') score += 400;
  else if (due && due.days <= LATER_DAYS) score += 200;
  score += { alta: 300, media: 120, baja: 0 }[t.priority] ?? 40;
  if (t.status === 'en_curso') score += 80;
  score += Math.min(waitingDays(t, now), 60) * 2;
  if (isStale(t, now)) score -= 150; // a stale one goes to "¿Siguen vigentes?" first
  return score;
}

/** Por qué está donde está, en palabras: ["vencida hace 2 días", "prioridad alta", "espera hace 15 días"]. */
export function urgencyWhy(t, now = today()) {
  const due = dueInfo(t, now);
  const d = waitingDays(t, now);
  return [
    due?.label,
    t.priority === 'alta' && 'prioridad alta',
    t.status === 'en_curso' && 'en curso',
    d >= 2 && `espera hace ${d} días`,
    d === 1 && 'desde ayer',
    d === 0 && 'nueva de hoy',
  ].filter(Boolean);
}

// ---------- context of one task ----------
const ORIGIN = { web: 'en la web', claude: 'con su asistente (Claude)' };
const URL_RE = /https:\/\/[^\s)<>"']+/g;
/** Quien manda un aviso o un correo, dicho en el texto: "aviso de Apple del 14-dic", "Apple avisó el 17-dic", "GitHub avisó". */
const SENDER_RES = [
  /\bavisos? (?:de|del banco|de la) ([A-ZÁÉÍÓÚ][\w.&-]*(?: [A-ZÁÉÍÓÚ][\w.&-]*){0,2})/,
  /\b([A-ZÁÉÍÓÚ][\w.&-]*(?: [A-ZÁÉÍÓÚ][\w.&-]*){0,2}) (?:avisó|avisa|mandó|lo pide|pide por correo|te mandó)/,
  /\bcorreo de ([A-ZÁÉÍÓÚ][\w.&-]*(?: [A-ZÁÉÍÓÚ][\w.&-]*){0,2})/,
];
const MAIL_HINT = /\b(?:avis[oó]|avisa|avisos?|correo|mand[oó])(?![a-z])/i; // no \b at the end: "avisó" ends in a non-ASCII letter
const DATE_HINT = /\b(\d{1,2})-(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\b/i;

/**
 * De dónde vino una tarea. Si la tarea trae `source`, eso; si no, lo que dice su texto, marcado `inferred: true`
 * ("deducido del texto"); si el texto no dice nada, solo el canal por el que se creó. { kind, label, url?, inferred }.
 */
export function sourceOf(t) {
  if (t.source?.kind) return { kind: t.source.kind, label: t.source.label || sourceKindLabel(t.source.kind), url: t.source.url || null, date: t.source.date || null, inferred: false };
  const text = String(t.text || '');
  if (t.studyId) return { kind: 'estudio', label: 'Recomendación de un estudio de Investigación', url: null, inferred: false };
  if (MAIL_HINT.test(text)) {
    const sender = SENDER_RES.map((re) => re.exec(text)?.[1]).find(Boolean);
    const day = DATE_HINT.exec(text);
    return {
      kind: 'correo', inferred: true, url: null,
      label: `${sender ? `Correo o aviso de ${sender.replace(/\s+(del?|el|la)$/i, '')}` : 'Un correo o aviso'}${day ? ` del ${day[1]}-${day[2].toLowerCase()}` : ''}`,
    };
  }
  if (/\bPR\s?#?\d+/i.test(text)) return { kind: 'pr', label: 'Trabajo de un agente de código (un PR)', url: null, inferred: true };
  return null;
}

/** Enlaces https que trae el texto o el contexto, sin repetir. */
export const linksIn = (...texts) => [...new Set(texts.flatMap((s) => String(s || '').match(URL_RE) || []).map((u) => u.replace(/[.,;:]+$/, '')))];

/**
 * Todo lo que se sabe de una tarea, para el panel "De dónde viene": { app, act, created: { by, via, day, days }, source, context,
 * options, recommendation, links, related, replies, decided, rebuilt }. `rebuilt` = no trae contexto propio: lo que se muestra
 * se armó de su texto, su fecha y las notas de la app de esos días.
 * `notes` = notas de la bitácora (las de la misma app, de un día antes a dos después de creada, salen como `related`, máximo 3).
 */
export function taskContext(t, { notes = [], appName = (id) => id, nameOf = (e) => e, now = today() } = {}) {
  const ms = taskMillis(t.createdAt);
  const day = ms ? gtDay(ms) : null;
  const related = day && t.projectId && !t.projectId.startsWith('_') ? notes
    .filter((n) => n.projectId === t.projectId && n.date && n.type !== 'fallo' && Math.abs(daysBetween(day, n.date) - 0.5) <= 1.5)
    .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 3)
    .map((n) => ({ id: n.id, date: n.date, text: String(n.text || '').replace(/\s+/g, ' ').slice(0, 220), by: n.createdBy ? nameOf(n.createdBy) : null }))
    : [];
  const decided = !isPending(t) && t.closedAt ? { day: gtDay(taskMillis(t.closedAt)), by: t.updatedBy ? nameOf(t.updatedBy) : null } : null;
  return {
    app: appName(t.projectId),
    act: actOf(classifyTask(t)),
    created: { by: t.createdBy ? nameOf(t.createdBy) : null, via: ORIGIN[t.origin] || t.origin || null, day, days: waitingDays(t, now) },
    source: sourceOf(t),
    context: t.context || null,
    options: Array.isArray(t.options) ? t.options : [],
    recommendation: t.recommendation || null,
    links: linksIn(t.text, t.context, t.source?.url),
    related,
    replies: t.replyCount || 0,
    lastReplyDay: t.lastReplyAt ? gtDay(taskMillis(t.lastReplyAt)) : null,
    decided,
    rebuilt: !t.context && !t.source,
  };
}

/** El título corto de una tarea en una tarjeta (sin el prefijo "Decidir si aplicamos:"). */
export const cardTitle = (t) => (String(t.text || '').startsWith(RECOMMENDATION_PREFIX) ? String(t.text).slice(RECOMMENDATION_PREFIX.length) : String(t.text || ''));

// ---------- the brief ----------
const mineFor = (person) => (t) => person === 'cualquiera' || t.assignee === person || t.assignee === 'cualquiera' || !t.assignee;
const closedDay = (t) => (t.closedAt ? gtDay(taskMillis(t.closedAt)) : null);

/**
 * Días seguidos, hasta hoy (o hasta ayer si hoy todavía no), con al menos una tarea cerrada por `email`. 0 si ayer y hoy no hubo.
 * Se cuenta quien la cerró (`updatedBy` de la tarea hecha), no para quién era.
 */
export function streak(tasks, email, now = today()) {
  const days = new Set(tasks.filter((t) => !isPending(t) && t.updatedBy === email).map(closedDay).filter(Boolean));
  let n = 0;
  let d = days.has(now) ? now : gtDay(Date.parse(`${now}T18:00:00Z`) - 86400000);
  while (days.has(d)) { n += 1; d = gtDay(Date.parse(`${d}T18:00:00Z`) - 86400000); }
  return n;
}

/** La meta del anillo de hoy: cerrar 3, o las que queden si son menos. */
export const DAILY_GOAL = 3;

/**
 * El resumen ejecutivo de `person` (id del equipo) con su correo `email`:
 * { headline, stats: { pending, decisions, oldest, closedToday, closedWeek, streak, goal }, next (las siguientes decisiones, máximo `top`),
 *   queue (todas en orden, para el modo decidir), batches (lotes que se cierran con una respuesta), stale (las viejas sin movimiento),
 *   byApp [{ projectId, pending, decisions, oldest, top }], others [{ person, pending, oldest }], since { created, closed, notes, apps },
 *   proposals (notas de propuesta, solo si `decides`: el dueño), bugs { open, blocking } }.
 */
const OPEN_BUG = new Set(['abierto', 'visto', 'enviado']);

export function brief({ tasks = [], notes = [], person = 'cualquiera', email = '', now = today(), top = 5, nowMs = Date.now(), decides = false }) {
  const pending = tasks.filter(isPending);
  const mine = pending.filter(mineFor(person));
  const staleList = mine.filter((t) => isStale(t, now));
  const actOfTask = new Map(mine.map((t) => [t.id, classifyTask(t)]));
  const batchable = ACTS.filter((a) => a.batch).map((a) => ({ act: a, tasks: mine.filter((t) => actOfTask.get(t.id) === a.id && !isStale(t, now)) }))
    .filter((b) => b.tasks.length >= 2);
  const inBatch = new Set(batchable.flatMap((b) => b.tasks.map((t) => t.id)));
  const staleIds = new Set(staleList.map((t) => t.id));
  const byUrgency = (a, b) => urgency(b, now) - urgency(a, now) || taskMillis(a.createdAt) - taskMillis(b.createdAt);
  const later = mine.filter((t) => isLater(t, now) && !inBatch.has(t.id));
  const laterIds = new Set(later.map((t) => t.id));
  const queue = mine.filter((t) => !inBatch.has(t.id) && !staleIds.has(t.id) && !laterIds.has(t.id)).sort(byUrgency);
  const decisionQueue = queue.filter((t) => DECISION_ACTS.includes(actOfTask.get(t.id)));
  const decisions = decisionQueue.length;
  // El resto de la fila, contado por tipo de acto (sin listar cada tarea): { act, count, oldest, first }.
  const byAct = ACTS.filter((a) => !DECISION_ACTS.includes(a.id)).map((a) => {
    const list = queue.filter((t) => actOfTask.get(t.id) === a.id);
    return { act: a, count: list.length, oldest: list.reduce((m, t) => Math.max(m, waitingDays(t, now)), 0), first: list[0] || null, tasks: list };
  }).filter((x) => x.count);
  const oldest = mine.reduce((m, t) => Math.max(m, waitingDays(t, now)), 0);
  const closed = tasks.filter((t) => !isPending(t) && t.updatedBy === email);
  const closedToday = closed.filter((t) => closedDay(t) === now).length;
  const monday = weekStart(now);
  const closedWeek = closed.filter((t) => closedDay(t) >= monday).length;
  const apps = new Map();
  for (const t of mine) {
    const a = apps.get(t.projectId) || { projectId: t.projectId, pending: 0, decisions: 0, oldest: 0, top: null };
    a.pending += 1;
    if (decisionQueue.includes(t)) a.decisions += 1; // the same count as the headline
    a.oldest = Math.max(a.oldest, waitingDays(t, now));
    if (!a.top || byUrgency(t, a.top) < 0) a.top = t;
    apps.set(t.projectId, a);
  }
  const byApp = [...apps.values()].sort((a, b) => (b.top ? urgency(b.top, now) : 0) - (a.top ? urgency(a.top, now) : 0));
  const others = [...new Set(pending.map((t) => t.assignee).filter((p) => p && p !== person && p !== 'cualquiera'))]
    .map((p) => {
      const list = pending.filter((t) => t.assignee === p);
      return { person: p, pending: list.length, oldest: list.reduce((m, t) => Math.max(m, waitingDays(t, now)), 0) };
    });
  const dayAgo = nowMs - 86400000;
  const recent = (ts) => taskMillis(ts) >= dayAgo;
  const recentNotes = notes.filter((n) => recent(n.createdAt) || (n.date && n.date >= gtDay(dayAgo) && !n.createdAt));
  const since = {
    created: tasks.filter((t) => recent(t.createdAt)).length,
    closed: tasks.filter((t) => !isPending(t) && recent(t.closedAt)).length,
    notes: recentNotes.length,
    apps: [...new Set(recentNotes.map((n) => n.projectId).filter((id) => id && !id.startsWith('_')))],
  };
  const goal = Math.min(DAILY_GOAL, closedToday + mine.length) || DAILY_GOAL;
  const stats = { pending: mine.length, decisions, oldest, closedToday, closedWeek, streak: streak(tasks, email, now), goal };
  // Lo que no es tarea pero también espera: las propuestas de función que dejó un asistente (las decide el dueño) y los fallos abiertos.
  const proposals = decides ? notes.filter((n) => n.proposal && n.type !== 'fallo').sort((a, b) => String(b.date).localeCompare(String(a.date))) : [];
  const bugs = notes.filter((n) => n.type === 'fallo' && OPEN_BUG.has(n.bug?.status));
  return {
    headline: headline({ stats, queue, batches: batchable, stale: staleList, appCount: new Set(decisionQueue.map((t) => t.projectId)).size }),
    stats: { ...stats, later: later.length }, next: decisionQueue.slice(0, top), decisionQueue, byAct, queue, later,
    batches: batchable, stale: staleList.sort(byUrgency), byApp, others, since,
    proposals, bugs: { open: bugs.length, blocking: bugs.filter((n) => n.bug.severity === 'bloquea').length },
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Una o dos frases que dicen cómo está todo, para leer primero (lo más importante adelante). */
export function headline({ stats, queue, batches, stale, appCount }) {
  if (!stats.pending) return 'No te espera nada. Todo lo tuyo está al día.';
  const overdue = queue.filter((t) => dueInfo(t)?.overdue).length;
  const batchTotal = batches.reduce((n, b) => n + b.tasks.length, 0);
  const first = overdue
    ? `${plural(overdue, 'pendiente está vencido', 'pendientes están vencidos')}; ${stats.decisions ? `${plural(stats.decisions, 'decisión espera', 'decisiones esperan')} tu criterio` : 'no hay decisiones abiertas'}.`
    : stats.decisions ? `${plural(stats.decisions, 'decisión espera', 'decisiones esperan')} tu criterio, en ${plural(appCount, 'app', 'apps')}.`
      : `No hay decisiones abiertas: ${plural(queue.length, 'encargo te espera', 'encargos te esperan')}.`;
  const rest = [
    batchTotal && `${plural(batchTotal, 'aviso se cierra', 'avisos se cierran')} con una sola respuesta`,
    stale.length && `${plural(stale.length, 'lleva', 'llevan')} más de ${STALE_DAYS} días sin moverse`,
  ].filter(Boolean);
  return rest.length ? `${first} Además, ${rest.join(' y ')}.` : first;
}
