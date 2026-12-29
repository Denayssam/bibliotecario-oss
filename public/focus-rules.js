import { gtDay, daysBetween, today, TZ, weekStart } from './dates.js';
import { people, personLabel } from './people-rules.js';

export const MIN = 60000;
export const FOCUS_CHOICES = [15, 25, 50]; // minutes offered on the Inicio card
export const DEFAULTS = { focusMin: 25, breakMin: 5 };
export const MAX_MIN = 180; // firestore.rules: minutes and plannedMinutes are 1..180
export const EXTRA_MS = 5 * MIN;
export const DAILY_BAR_MIN = 240; // the "Enfocado hoy" bar is full at 4 h (a visual scale, not a goal)
// tasks.js (a "Foco" button on every pending task) asks focus.js to start through this window event: no import cycle.
export const FOCUS_TASK_EVENT = 'bibliotecario:focus-task';

/** { person: value } for everyone on the team. */
export const perPerson = (value) => Object.fromEntries(people().map(({ person }) => [person, value(person)]));
const inTeam = (person) => people().some((m) => m.person === person);
export const minutesText = (byPerson) => Object.entries(byPerson || {}).filter(([, m]) => m > 0).map(([p, m]) => `${personLabel(p)} ${hoursLabel(m)}`).join(' · ');

/** A new timer. `now` is a ms instant. */
export const startTimer = ({ kind = 'focus', taskId = null, projectId, label = '', minutes }, now = Date.now()) => ({
  kind, taskId: taskId || null, projectId, label: String(label || '').slice(0, 200),
  plannedMs: Math.max(1, Math.min(MAX_MIN, Math.round(minutes))) * MIN, startedAt: now, pausedAt: null, pausedMs: 0, extraMs: 0,
});

const totalMs = (s) => s.plannedMs + s.extraMs;

/** Milliseconds actually focused (pauses excluded), capped at the planned time plus the extras. */
export function elapsedFocused(s, now = Date.now()) {
  const end = s.pausedAt ?? now;
  return Math.max(0, Math.min(totalMs(s), end - s.startedAt - s.pausedMs));
}
export const remaining = (s, now = Date.now()) => Math.max(0, totalMs(s) - elapsedFocused(s, now));
/** Instant (ms) at which a running (not paused) timer reaches 0. */
export const dueAt = (s) => s.startedAt + s.pausedMs + totalMs(s);
export const isPaused = (s) => s.pausedAt != null;
export const isDone = (s, now = Date.now()) => !isPaused(s) && remaining(s, now) === 0;

export const add5 = (s) => ({ ...s, extraMs: s.extraMs + EXTRA_MS });
export const pause = (s, now = Date.now()) => (isPaused(s) ? s : { ...s, pausedAt: now });
export const resume = (s, now = Date.now()) => (isPaused(s) ? { ...s, pausedAt: null, pausedMs: s.pausedMs + Math.max(0, now - s.pausedAt) } : s);

/** Whole minutes to save: round(focused / 1 min), capped at 180; 0 (do not save) when under half a minute. */
export const minutesToSave = (s, now = Date.now()) => Math.min(MAX_MIN, Math.round(elapsedFocused(s, now) / MIN));
export const plannedMinutes = (s) => Math.max(1, Math.min(MAX_MIN, Math.round(s.plannedMs / MIN)));

/** The document exactly as firestore.rules validates a focus session (endedAt / createdAt are added by the caller). */
export const focusDoc = (s, person, email) => ({
  taskId: s.taskId || null, projectId: s.projectId, person, minutes: minutesToSave(s), plannedMinutes: plannedMinutes(s),
  startedAt: new Date(s.startedAt), createdBy: email,
});

/** "24:58" (or "1:05:00" from an hour). */
export function clock(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`;
}

/** Sanity check of what comes back from localStorage (a hand-edited or old value must not break the island). */
export function isValidTimer(s) {
  return !!s && typeof s === 'object' && (s.kind === 'focus' || s.kind === 'break') && typeof s.projectId === 'string' && s.projectId.length > 0 && typeof s.label === 'string'
    && (s.taskId === null || typeof s.taskId === 'string')
    && [s.plannedMs, s.startedAt, s.pausedMs, s.extraMs].every((n) => Number.isFinite(n) && n >= 0) && s.plannedMs > 0
    && (s.pausedAt === null || Number.isFinite(s.pausedAt));
}

// ---------- totals ----------
export function minutesBy(docs, { person = null, projectId = null, from = null, to = null } = {}) {
  let minutes = 0;
  let sessions = 0;
  for (const d of docs) {
    if ((person && d.person !== person) || (projectId && d.projectId !== projectId)) continue;
    const day = gtDay(d.endedAt);
    if (!day || (from && day < from) || (to && day > to)) continue;
    minutes += d.minutes || 0;
    sessions += 1;
  }
  return { minutes, sessions };
}

/** Today's focus of one person. */
export const todayFocus = (docs, person, now = today()) => minutesBy(docs, { person, from: now, to: now });

/** The last `n` weeks, oldest first: [{ week: 'YYYY-MM-DD' (Monday), <person>: minutes… }]. `app` limits it to one app. */
export function weeklyMinutes(docs, { n = 12, now = today(), projectId = null } = {}) {
  const thisWeek = weekStart(now);
  const weeks = Array.from({ length: n }, (_, i) => gtDay(Date.parse(`${thisWeek}T12:00:00Z`) - (n - 1 - i) * 7 * 86400000))
    .map((week) => ({ week, ...perPerson(() => 0) }));
  const index = new Map(weeks.map((w) => [w.week, w]));
  for (const d of docs) {
    if ((projectId && d.projectId !== projectId) || !inTeam(d.person)) continue;
    const day = gtDay(d.endedAt);
    if (!day || daysBetween(day, now) < 0) continue;
    const w = index.get(weekStart(day));
    if (w) w[d.person] += d.minutes || 0;
  }
  return weeks;
}

/** The compact shape saved in projects/{id}.focus by the sync: minutes of the last 4 weeks per person and the last 12 weeks. */
export function focusSummary(docs, projectId, now = today()) {
  const weeks = weeklyMinutes(docs, { n: 12, now, projectId });
  const last4 = weeks.slice(-4);
  return { minutes_4w: perPerson((p) => last4.reduce((s, w) => s + w[p], 0)), weeks };
}

/** 90 → "1.5 h", 25 → "25 min", 0 → "0 min". */
export function hoursLabel(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.round(minutes / 6) / 10; // one decimal
  return `${h % 1 === 0 ? h.toFixed(0) : h.toFixed(1)} h`;
}

export function focusLine(focus) {
  const text = minutesText(focus?.minutes_4w);
  return text && `Foco (4 semanas): ${text}`;
}

// ---------- "Ahora": who is in focus ----------
// Written when a session starts, on +5 min / pause / resume and deleted when it ends or is cancelled. An abandoned one (closed tab,
// phone off) expires by itself: nobody has to delete it for the web to stop showing it (isLive), and the sync / the next load clean it up.
export const LIVE_GRACE_MS = 10 * MIN;   // a running session counts as live until endsAt + this
export const LIVE_PAUSE_MAX_MS = 60 * MIN; // a paused one counts as live until updatedAt + this
export const LIVE_MAX_MS = 6 * 3600000;  // firestore.rules: endsAt - startedAt <= 6 h
export const LIVE_LABEL_MAX = 120;

/** Milliseconds of a Firestore Timestamp, Date, number or null. */
const msOf = (v) => (v == null ? null : typeof v.toMillis === 'function' ? v.toMillis() : v instanceof Date ? v.getTime() : Number.isFinite(v) ? v : null);

/**
 * focus_live document of a running FOCUS timer (updatedAt is added by the caller as serverTimestamp()). endsAt = expected end:
 * start + plan + extras + the pauses so far (a paused timer: now + what is left, as if it resumed now), never more than 6 h after the start.
 */
export function liveDoc(s, person, email, now = Date.now()) {
  const end = isPaused(s) ? now + remaining(s, now) : dueAt(s);
  const endsAt = Math.min(Math.max(end, s.startedAt + MIN), s.startedAt + LIVE_MAX_MS);
  return {
    person, taskId: s.taskId || null, projectId: s.projectId, label: String(s.label || '').slice(0, LIVE_LABEL_MAX),
    startedAt: new Date(s.startedAt), endsAt: new Date(endsAt), paused: isPaused(s), updatedBy: email,
  };
}

/** Is the document still a live session at `now`? An old, abandoned or half-written one is not: the web never shows it. */
export function isLive(d, now = Date.now()) {
  const startedAt = msOf(d?.startedAt);
  const endsAt = msOf(d?.endsAt);
  if (startedAt === null || endsAt === null) return false;
  if (now >= startedAt + LIVE_MAX_MS + LIVE_GRACE_MS) return false; // nothing lives longer than the 6 h the rules allow
  if (d.paused) return now - (msOf(d.updatedAt) ?? now) <= LIVE_PAUSE_MAX_MS; // endsAt of a paused one is only a guess
  return now < endsAt + LIVE_GRACE_MS;
}

export const liveHour = (ms) => new Date(ms).toLocaleTimeString('es', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

/** The live sessions of the OTHER person (or people), oldest first: [{ person, label, paused, endsAt }]. */
export const liveOthers = (docs, me, now = Date.now()) => docs
  .filter((d) => d.person !== me && inTeam(d.person) && isLive(d, now))
  .map((d) => ({ person: d.person, label: d.label || '', paused: !!d.paused, endsAt: msOf(d.endsAt) }))
  .sort((a, b) => a.endsAt - b.endsAt);

export const liveText = (x) => [`${personLabel(x.person)} está en foco`, x.label, x.paused ? 'en pausa' : `hasta las ${liveHour(x.endsAt)}`].filter(Boolean).join(' · ');

// ---------- the island's place on screen: draggable on desktop, docked above the tab bar on a phone ----------
export const UI_MARGIN = 8;     // px the island keeps from every edge of the window
export const UI_TOP = 12;       // default distance from the top (desktop)
export const NARROW_PX = 760;   // same breakpoint as styles.css: at or under it the tab bar replaces the sidebar

/** Desktop = a wide window AND a fine pointer (mouse / trackpad). Anything else (a phone, a tablet by touch) is "phone mode": docked, no dragging. */
export const isDesktopMode = ({ width, finePointer }) => !!finePointer && Number.isFinite(width) && width > NARROW_PX;

/** Keeps a box ({ x, y } = its top-left corner) fully inside the window with `margin` px to spare; a box bigger than the window sticks to the margin. */
export function clampPos(pos, size, view, margin = UI_MARGIN) {
  const maxX = Math.max(margin, view.width - size.width - margin);
  const maxY = Math.max(margin, view.height - size.height - margin);
  return { x: Math.round(Math.min(Math.max(pos.x, margin), maxX)), y: Math.round(Math.min(Math.max(pos.y, margin), maxY)) };
}

/** Where the island sits when nobody moved it: centered at the top. */
export const defaultPos = (size, view) => clampPos({ x: (view.width - size.width) / 2, y: UI_TOP }, size, view);

/** The place to draw: the saved one (clamped to the current window) or the default one. */
export const resolvePos = (saved, size, view) => (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? clampPos(saved, size, view) : defaultPos(size, view));

/** What comes back from localStorage -> { x, y, collapsed } (x / y null = default place); anything odd falls back to the default. */
export function parseUi(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const ok = Number.isFinite(o.x) && Number.isFinite(o.y);
  return { x: ok ? o.x : null, y: ok ? o.y : null, collapsed: o.collapsed === true };
}

/** Arrow-key nudge of the grip (keyboard alternative to dragging); null when the key is not an arrow. */
export function nudgePos(pos, key, step = 16) {
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
  return d ? { x: pos.x + d[0], y: pos.y + d[1] } : null;
}
