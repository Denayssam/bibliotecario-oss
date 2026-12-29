// Quién entra al Worker. La lista vive en Firestore (members/{correo}, pantalla Equipo de la web) y se lee con la sesión de quien llama: si las
// reglas no lo dejan leerla, no es del equipo. Copia en KV para lo que llega sin sesión de Firebase: conector, scripts de correo, bots, avisos.
import { verifyToken, AuthError } from './auth.js';
import { firestoreClient } from './firestore.js';
import { usePeople, people, memberOf } from '../../public/people-rules.js';

const KEY = 'members';
const FRESH_MS = 60 * 1000; // lo más que tarda en notarse un cambio que no avisó nadie
let loadedAt = 0;

/** El equipo para rutas sin sesión, desde la copia de KV. */
export async function loadTeam(env) {
  if (people().length && Date.now() - loadedAt < FRESH_MS) return people();
  const saved = JSON.parse(await env.USAGE.get(KEY) || 'null');
  if (saved) { usePeople(saved); loadedAt = Date.now(); }
  if (!people().length) throw new Error('members_missing'); // se arregla sola cuando alguien del equipo abre la web
  return people();
}

/** Lee la lista con la sesión de quien llama y deja la copia al día. Lanza AuthError si las reglas dicen que no es del equipo. */
export async function refreshTeam(env, token) {
  let members;
  try { members = await firestoreClient(env.FIREBASE_PROJECT_ID, token).listMembers(); } catch (err) {
    if (err.status === 401 || err.status === 403) throw new AuthError('not_member');
    console.log('[bibliotecario-ai]', 'members_fallback', err.message);
    return loadTeam(env); // Firestore con problemas: vale la última lista buena
  }
  usePeople(members);
  loadedAt = Date.now();
  const now = JSON.stringify(people());
  if (await env.USAGE.get(KEY) !== now) await env.USAGE.put(KEY, now);
  return people();
}

/** { email, person, name, role } de una sesión de Firebase válida y del equipo; si no, AuthError. */
export async function memberFromToken(env, token) {
  const email = String((await verifyToken(token, env.FIREBASE_PROJECT_ID)).email).toLowerCase();
  if (Date.now() - loadedAt >= FRESH_MS || !memberOf(email)) await refreshTeam(env, token);
  const me = memberOf(email);
  if (!me) throw new AuthError('not_member');
  return me;
}
