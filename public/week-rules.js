// "Semana por app": qué se movió en cada app de lunes a domingo (día de la zona del equipo). Sin DOM ni red; la dibuja week.js.
import { gtDay, today, weekStart } from './dates.js';
import { isPending, taskMillis } from './task-rules.js';
import { shortName } from './project-rules.js';
import { repoSlug } from './github-rules.js';
import { whereItLives } from './app-links.js';
import { tx } from './i18n.js';

export const WEEKS_BACK = 4; // hasta donde llegan los PR guardados (PR_DAYS)
const GENERAL = '_general';
const shift = (day, n) => gtDay(Date.parse(`${day}T12:00:00Z`) + n * 86400000);

/** La semana que contiene `day`: { from, to, current, prev, next }. Fuera de rango o mal escrita = la actual; prev y next son null en los bordes. */
export function weekOf(day, now = today()) {
  const last = weekStart(now), first = shift(last, -7 * WEEKS_BACK);
  const asked = day && !Number.isNaN(Date.parse(`${day}T12:00:00Z`)) ? weekStart(day) : last;
  const from = asked >= first && asked <= last ? asked : last;
  return { from, to: shift(from, 6), current: from === last, prev: from > first ? shift(from, -7) : null, next: from < last ? shift(from, 7) : null };
}

const FIXED = ['arreglado', 'verificado'];
const OPEN = ['abierto', 'visto', 'enviado'];
const dayOf = (at) => (at ? gtDay(taskMillis(at)) : '');

/** Una fila por app con algo que contar, la más movida primero, y `quiet` = las activas que no se movieron. Lo de "hoy" no depende de la semana. */
export function weekByApp({ projects, tasks, notes, prs }, { from, to }) {
  const inWeek = (day) => Boolean(day) && day >= from && day <= to;
  const count = (list, fn) => list.filter(fn).length;
  const apps = projects.filter((p) => p.status !== 'Archived').map((p) => ({ id: p.id, name: shortName(p), p }));
  const rows = [...apps, { id: GENERAL, name: tx('General (sin app)'), p: {} }].map(({ id, name, p }) => {
    const mine = tasks.filter((t) => t.projectId === id);
    const bugs = notes.filter((n) => n.projectId === id && n.type === 'fallo' && n.bug);
    const slug = repoSlug(whereItLives(p).repo)?.toLowerCase();
    const pulls = slug ? prs.filter((x) => x.repo.toLowerCase() === slug) : [];
    const git = (p.activity_weeks || []).find((w) => w.week === from) || {};
    const hist = p.metrics_history || [];
    const readiness = hist.find((h) => h.week === from)?.readiness ?? null;
    const before = hist.find((h) => h.week === shift(from, -7))?.readiness ?? null;
    const isOpen = (n) => OPEN.includes(n.bug.status);
    const row = {
      id, name, href: id === GENERAL ? '#/tareas' : `#/p/${encodeURIComponent(id)}`,
      done: count(mine, (t) => !isPending(t) && inWeek(dayOf(t.closedAt))), created: count(mine, (t) => inWeek(dayOf(t.createdAt))), pending: count(mine, isPending),
      bugsNew: count(bugs, (n) => inWeek(n.date)), bugsFixed: count(bugs, (n) => FIXED.includes(n.bug.status) && inWeek(dayOf(n.updatedAt))),
      bugsOpen: count(bugs, isOpen), blocking: count(bugs, (n) => isOpen(n) && n.bug.severity === 'bloquea'),
      merged: count(pulls, (x) => x.state === 'merged' && inWeek(x.day)), prsOpen: count(pulls, (x) => x.state === 'open' || x.state === 'draft'),
      commits: git.commits || 0, readiness, change: readiness !== null && before !== null ? readiness - before : 0,
    };
    row.moves = row.done + row.created + row.bugsNew + row.bugsFixed + row.merged + row.commits;
    return row;
  });
  const moved = rows.filter((r) => r.moves || r.change || r.blocking);
  return {
    rows: moved.sort((a, b) => b.blocking - a.blocking || b.moves - a.moves || a.name.localeCompare(b.name)),
    quiet: rows.filter((r) => !moved.includes(r) && r.id !== GENERAL),
  };
}
