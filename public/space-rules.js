import { tx } from './i18n.js';
// Espacios (docs/espacios.md): otro equipo con sus datos en spaces/{id}. Reglas puras, sin DOM ni red.
let current = null;
/** { id, name } cuando quien entró es de otro equipo; null para el equipo de la raíz. */
export const useSpace = (space) => { current = space; };
export const inSpace = () => current;
/** The public edition: one team at the root of Firestore, with the screens of a space plus its MCP door (app.js sets it). */
export const isCore = () => Boolean(current?.core);

/** Lo único que un espacio puede abrir. Lo demás (costos, estudios, el asistente…) es de la edición completa y no tiene ni ruta. */
export const SPACE_NAV = [
  { id: 'home', href: '#/', label: tx('Apps'), icon: 'grid' },
  { id: 'brief', href: '#/resumen', label: tx('Resumen'), icon: 'bolt' },
  { id: 'tasks', href: '#/tareas', label: tx('Tareas'), icon: 'check' },
  { id: 'control-fallos', href: '#/control/fallos', label: tx('Fallos'), icon: 'alert' },
  { id: 'week', href: '#/semana', label: tx('Semana'), icon: 'chart' },
  { id: 'team', href: '#/equipo', label: tx('Equipo'), icon: 'shield' },
];
/** La barra del teléfono lleva 5 como mucho (la de la edición completa también): Semana queda en el menú lateral. */
export const SPACE_TABS = SPACE_NAV.filter((i) => i.id !== 'week');
const ALLOWED = /^#\/(resumen|decidir(\/[A-Za-z0-9_-]+)?(\?[a-z]+=[A-Za-z0-9_,-]*)?|tareas|tarea\/[A-Za-z0-9_-]+|semana(\/\d{4}-\d{2}-\d{2})?|equipo|control\/fallos(\/.+)?)$/;
/** The public edition also opens #/foto/<id>: the page where a person adds the screenshot to a note its assistant left (add_note). */
export const spaceAllows = (hash) => ALLOWED.test(hash) || (isCore() && /^#\/foto\/[A-Za-z0-9_-]+$/.test(hash));

/** Lo que se guarda de una app (la forma que exige validApp en firestore.rules); lanza un texto claro si algo no sirve. */
export function appData(name, repo, taken = [], id = null) {
  const clean = String(name || '').replace(/\s+/g, ' ').trim();
  const slug = String(repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, '');
  if (!clean || clean.length > 80) throw new Error(tx('Escribe el nombre de la app (hasta 80 letras).'));
  if (slug && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)) throw new Error(tx('El repositorio va así: equipo/nombre, como sale en GitHub.'));
  const to = id || clean.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '');
  if (!to) throw new Error(tx('El nombre necesita al menos una letra o un número.'));
  if (!id && taken.includes(to)) throw new Error(tx('Ya hay una app con ese nombre.'));
  return { id: to, name: clean, ...(slug ? { repo: slug } : {}) };
}

/** Un aviso "pull_request" de GitHub → la misma fila que da `gh search prs` (prList en github-rules.js). null = no sirve. */
export function prEvent(body) {
  const p = body?.pull_request, repo = body?.repository?.full_name;
  if (!p?.number || !repo) return null;
  return { number: p.number, title: String(p.title || '').slice(0, 300), body: String(p.body || '').slice(0, 20000), state: p.merged || p.merged_at ? 'merged' : p.state, isDraft: Boolean(p.draft),
    repository: { nameWithOwner: repo }, updatedAt: p.updated_at, closedAt: p.closed_at };
}
