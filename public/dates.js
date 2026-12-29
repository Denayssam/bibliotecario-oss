// Date helpers with no DOM: shared by the web (ui.js re-exports them), the Node tools and the Worker (worker/src imports
// this file; wrangler bundles it).
// RULE: a calendar day is ALWAYS the day in the team's zone (TZ, from public/config.js). Never `toISOString().slice(0, 10)`
// on an instant: that is the UTC day, and in the evening west of UTC it is already tomorrow. Timestamps are stored as instants
// (correct); only the conversion to a day goes through gtDay().
import { CONFIG } from './config.js';

export const TZ = CONFIG.timeZone || 'UTC'; // the deployment's zone (public/config.js)
const gtFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD in TZ (the team's zone) for an instant: Date, ms, ISO string or Firestore Timestamp (default: now). '' if invalid. */
export function gtDay(at = Date.now()) {
  const d = at?.toDate ? at.toDate() : at instanceof Date ? at : new Date(at ?? Date.now());
  return Number.isNaN(d.getTime()) ? '' : gtFormat.format(d);
}

/** Whole calendar days between two days in TZ (YYYY-MM-DD), b − a. */
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/** Monday (YYYY-MM-DD) of the week of a calendar day. Pure calendar math: the machine's time zone does not matter. */
export function weekStart(day) {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return ''; // the day is not valid
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`; // calendar math in UTC: right in every zone, also UTC+12 and beyond
}

export const today = () => gtDay();
export const daysAgo = (n) => gtDay(Date.now() - n * 86400000);
export const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
