import { tx } from './i18n.js';
// "Ficha atrasada": cuántas notas de una app siguen sin pasar a su ficha (Proyectos/<App>.md de la bóveda). Reglas puras (sin DOM): las usan
// get_app (worker/src/mcp.js), la campanita (alerts-bell.js, vía alerts-rules.js) y worker/test/ficha-rules.test.mjs. Nada se escribe en la ficha.

/** Una ficha está atrasada cuando tiene MÁS de este número de notas (hechos) posteriores a su last_verified. */
export const STALE_FICHA_NOTES = 5;

export const noteDate = (n) => String(n?.date || '').slice(0, 10);

/**
 * Notas de la app escritas desde el last_verified de su ficha (el mismo día cuenta: una ficha verificada hoy puede ser anterior a una nota
 * de hoy; sin last_verified, todas). Los fallos no son notas de estado. Las propuestas van aparte: no se pasan a la ficha como hechos.
 */
export function freshNotes(notes, lastVerified) {
  const since = String(lastVerified || '').slice(0, 10);
  const fresh = (notes || []).filter((n) => n.type !== 'fallo' && !n.bug && (!since || noteDate(n) >= since))
    .sort((a, b) => noteDate(b).localeCompare(noteDate(a)));
  return { since, facts: fresh.filter((n) => !n.proposal), proposals: fresh.filter((n) => n.proposal) };
}

/** { stale, count, since }: ¿la ficha está atrasada? `count` = notas de hecho sin pasar (no cuenta propuestas). */
export function fichaStatus(notes, lastVerified) {
  const { since, facts } = freshNotes(notes, lastVerified);
  return { stale: facts.length > STALE_FICHA_NOTES, count: facts.length, since };
}

/** Texto del aviso, o null si la ficha está al día. */
export const fichaWarning = (status) => (status.stale ? tx('Ficha atrasada: {n} notas sin pasar', { n: status.count }) : null);

/** Una entrada por cada app con la ficha atrasada: [{ projectId, name, count }], la más atrasada primero. `notes` = todas las notas de todas las apps. */
export function staleFichas(projects, notes) {
  const byApp = new Map();
  for (const n of notes || []) {
    if (!byApp.has(n.projectId)) byApp.set(n.projectId, []);
    byApp.get(n.projectId).push(n);
  }
  return (projects || [])
    .map((p) => ({ projectId: p.id, name: String(p.name || p.id).split(':')[0], ...fichaStatus(byApp.get(p.id) || [], p.vault?.last_verified) }))
    .filter((x) => x.stale)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map(({ projectId, name, count }) => ({ projectId, name, count }));
}
