import { tx } from './i18n.js';
// Quién es del equipo. Una sola fuente: la colección members/{correo} de Firestore, que se cambia en la pantalla Equipo.
// Puro, sin DOM ni red: cada lado la lee a su manera y la entrega con usePeople() (web: app.js; Worker: members.js; sync: firestore-admin.mjs).
// `person` es el id corto que guardan las tareas y el foco. Rol 'owner' = decide (estados de fallos, propuestas, quién entra); 'member' = lo demás.
export const ANYONE = 'cualquiera';

let list = [];
const low = (email) => String(email || '').toLowerCase();
const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const millis = (v) => (typeof v === 'number' ? v : typeof v?.toMillis === 'function' ? v.toMillis() : Date.parse(v) || 0);

/** El dueño primero y los demás por orden de llegada. */
export function usePeople(members) {
  list = members.filter((m) => m?.email && m.person).map(({ email, person, name, role, addedAt }) => ({ email: low(email), person, name: name || person, role, addedAt: millis(addedAt) }))
    .sort((a, b) => (b.role === 'owner') - (a.role === 'owner') || a.addedAt - b.addedAt);
}
export const people = () => list;
export const memberOf = (email) => list.find((m) => m.email === low(email)) || null;
export const isOwner = (email) => memberOf(email)?.role === 'owner';
export const personOf = (email) => memberOf(email)?.person || null;
/** Para mostrar: el nombre, o lo de antes de la arroba si ya no está en el equipo. */
export const nameOf = (email) => memberOf(email)?.name || low(email).split('@')[0];
export const personLabel = (person) => list.find((m) => m.person === person)?.name || person;
export const personNamed = (text) => list.find((m) => plain(m.name) === plain(text) || m.person === plain(text))?.person || null;
export const owner = () => list.find((m) => m.role === 'owner') || null;
/** Para quién puede ser una tarea: [{ value, label }]. */
export const assignees = () => [...list.map((m) => ({ value: m.person, label: m.name })), { value: ANYONE, label: tx('Cualquiera') }];

export const withTeam = (text) => text.replaceAll('{dueño}', owner()?.name || tx('el dueño'))
  .replaceAll('{equipo}', list.map((m) => m.name).join(', ').replace(/, ([^,]*)$/, tx(' o $1')) || tx('el equipo'));

// ---------- invitar (la misma forma que exige firestore.rules) ----------
export const personId = (email) => low(email).replace(/[^a-z0-9]+/g, '-');
/** Lo que se guarda al invitar, sin las fechas; lanza un texto claro si algo no sirve. */
export function invitation(email, name) {
  const to = low(email).trim();
  const who = String(name || '').replace(/\s+/g, ' ').trim();
  if (!/^[^@/\s]+@[^@/\s]+\.[^@/\s]+$/.test(to) || to.length > 120) throw new Error(tx('Ese correo no está bien escrito.'));
  if (!who || who.length > 60) throw new Error(tx('Escribe el nombre (hasta 60 letras).'));
  if (memberOf(to) || list.some((m) => m.person === personId(to))) throw new Error(tx('Ese correo ya está en el equipo.'));
  return { email: to, person: personId(to), name: who, role: 'member' };
}
