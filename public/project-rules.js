// Project helpers with no DOM: shared by the web, the Node tools and the tests (same convention as dates.js and the *-rules files).

export const shortName = (p) => p?.name?.split(':')[0] || '';

/** Order of the portfolio: by status, then the vault's priority, then the name. */
export const STATUS_ORDER = ['Live', 'Beta', 'MVP', 'Archived'];
export function compareProjects(a, b) {
  const sa = STATUS_ORDER.indexOf(a.status), sb = STATUS_ORDER.indexOf(b.status);
  if (sa !== sb) return (sa < 0 ? 99 : sa) - (sb < 0 ? 99 : sb);
  const pa = a.vault?.priority ?? 999, pb = b.vault?.priority ?? 999;
  if (pa !== pb) return pa - pb;
  return a.name.localeCompare(b.name, 'es');
}
