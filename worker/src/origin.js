// Where each fact of get_app comes from, so an agent does not repeat something old as if it were true today.
// [código]   = read from the code or from git by a machine or by an agent reading the repo.
// [dicho]    = somebody wrote it (the vault note, the portfolio CSV, a note, a task, a bug report). Not checked by anyone.
// [registro] = Bibliotecario or a store recorded it by itself (focus time, store versions).
// Pure: used by mcp.js and worker/test/origin.test.mjs. It only adds text at the end of lines; it never removes any.
import { gtDay, daysBetween } from '../../public/dates.js';
import { tx } from '../../public/i18n.js';

export const OLD_AFTER_DAYS = 30;

export const LEGEND = 'Origen de cada dato: [código] = leído del código o de git · [dicho] = lo escribió alguien y nadie lo comprobó · [registro] = lo anotó solo Bibliotecario o la tienda. '
  + 'No presentes un [dicho] como verificado, y di la fecha cuando lo cites.';

const DAY = /^\d{4}-\d{2}-\d{2}/;

/** "[dicho · 2026-10-01 · hace 73 días: confírmalo]". `detail` goes after the date (for example where it was read). */
export function mark(kind, date, now = gtDay(), detail = '') {
  const day = DAY.exec(String(date || ''))?.[0];
  const age = day ? daysBetween(day, now) : null;
  return `[${[tx(kind), day || tx('sin fecha'), detail, age > OLD_AFTER_DAYS && tx('hace {n} días: confírmalo', { n: age })].filter(Boolean).join(' · ')}]`;
}

/** The mark of a ficha field from its provenance ({source, date}); the CSV is agent data that nobody verified. */
export function fieldMark(provenance, now = gtDay()) {
  const csv = /\.csv$/i.test(String(provenance?.source || ''));
  return mark('dicho', provenance?.date, now, csv ? 'CSV del portafolio' : '');
}

/**
 * The mark of the feature catalog. It is [código] only when the note says so: `fuente: código de …` (sales.basis, written
 * by the sync) or, for catalogs synced before that field existed, its own "verificado en el código" line. The date is the
 * note's `actualizado` (sales.checked); sales.date is the last edit of any line and only the fallback. When the repo has
 * commits after that date it says so: what is new may be missing.
 */
export function catalogMark(sales, git, now = gtDay()) {
  const basis = String(sales?.basis || '');
  const fromCode = basis ? /^c[oó]digo\b/i.test(basis) : /verificad[oa] en el c[oó]digo/i.test(String(sales?.raw || ''));
  const date = sales?.checked || sales?.date;
  const commit = /\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/.exec(basis)?.[0];
  const head = mark(fromCode ? 'código' : 'dicho', date, now, fromCode && commit ? `commit ${commit}` : '');
  const last = DAY.exec(String(git?.last_commit_date || ''))?.[0];
  const checked = DAY.exec(String(date || ''))?.[0];
  return last && checked && last > checked
    ? `${head} OJO: el repo tiene commits posteriores (último ${last}); lo nuevo puede no estar en este catálogo.`
    : head;
}
