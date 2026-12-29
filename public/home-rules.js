import { gtDay, today } from './dates.js';
import { isPending, dueInfo } from './task-rules.js';
import { minutesBy } from './focus-rules.js';

export const DEFAULT_GOAL_MIN = 120; // daily focus goal when the person has not chosen one
export const GOAL_CHOICES = [30, 60, 90, 120, 150, 180, 240, 300, 360];

/** A stored goal → minutes, or the default when it is missing or odd. */
export const goalOrDefault = (v) => (Number.isInteger(v) && v >= 15 && v <= 720 ? v : DEFAULT_GOAL_MIN);

export const tasksOf = (tasks, assignee) => tasks.filter((t) => t.assignee === assignee || t.assignee === 'cualquiera');

const clamp01 = (x) => Math.max(0, Math.min(1, x));

/**
 * Tasks of the day: done = closed today; due = pending ones that fall due today or are overdue.
 * The ring is done / (done + due); with 0 in the denominator there is nothing planned for today (`empty`).
 */
export function taskDay(tasks, now = today()) {
  const done = tasks.filter((t) => t.status === 'hecha' && t.closedAt && gtDay(t.closedAt) === now).length;
  const open = tasks.filter(isPending).map((t) => dueInfo(t, now));
  const overdue = open.filter((d) => d?.overdue).length;
  const dueToday = open.filter((d) => d?.kind === 'hoy').length;
  const total = done + overdue + dueToday;
  return { done, overdue, dueToday, total, empty: total === 0, frac: total ? clamp01(done / total) : 0 };
}

/** Focus of the day against the person's goal. */
export function focusDay(focusDocs, person, goalMin, now = today()) {
  const { minutes, sessions } = minutesBy(focusDocs, { person, from: now, to: now });
  const goal = goalOrDefault(goalMin);
  return { minutes, sessions, goal, frac: clamp01(minutes / goal), reached: minutes >= goal };
}

/** Everything Inicio needs for its cards and rings. */
export const homeNumbers = ({ tasks, focusDocs, person, assignee, goalMin, now = today() }) => ({
  tasks: taskDay(tasksOf(tasks, assignee), now),
  focus: focusDay(focusDocs, person, goalMin, now),
});
