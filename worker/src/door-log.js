// Quién usa la puerta MCP: una fila por llamada (herramienta e id, nunca lo escrito) y las conexiones abiertas, que se pueden cortar.
// Se ve en la pantalla Equipo. El dueño ve todas; los demás, las suyas.
import { isOwner, nameOf } from '../../public/people-rules.js';
import { tx } from '../../public/i18n.js';

export const CALLS_KEEP_DAYS = 90;
const SHOWN = 50;
export const connId = (rtHash) => String(rtHash).slice(0, 10);

/** Nunca rompe la llamada que registra. */
export async function logCall(env, auth, tool, args, result) {
  try {
    await env.DB.prepare('INSERT INTO door_calls (at, person, conn, client, tool, target, result) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(new Date().toISOString(), auth.email, connId(auth.rtHash), auth.rt?.client || null, String(tool).slice(0, 64), String(args?.id ?? args?.app ?? '').slice(0, 80) || null, result).run();
  } catch (err) { console.log('[bibliotecario-ai]', 'door_log_error', err.message); }
}

async function connections(env, user) {
  const { keys } = await env.USAGE.list({ prefix: 'rt:', limit: 200 });
  const seen = new Map((await env.DB.prepare('SELECT conn, MAX(at) AS at FROM door_calls GROUP BY conn').all()).results.map((r) => [r.conn, r.at]));
  const all = await Promise.all(keys.map(async ({ name }) => {
    const rt = JSON.parse(await env.USAGE.get(name) || 'null');
    if (!rt || (rt.email !== user.email && !isOwner(user.email))) return null;
    const id = name.slice(3);
    const client = rt.client || JSON.parse(await env.USAGE.get(`client:${rt.clientId}`) || 'null')?.name || tx('Asistente');
    return { id, who: nameOf(rt.email), client, read: rt.read === true, since: rt.since || null, last: seen.get(connId(id)) || null };
  }));
  return all.filter(Boolean).sort((a, b) => String(b.last || b.since || '').localeCompare(String(a.last || a.since || '')));
}

export const doorRoutes = (HttpError) => ({
  '/door/summary': async (env, _body, user) => {
    const { results } = await env.DB.prepare('SELECT at, person, client, tool, target, result FROM door_calls WHERE ?1 = 1 OR person = ?2 ORDER BY at DESC LIMIT ?3')
      .bind(isOwner(user.email) ? 1 : 0, user.email, SHOWN).all();
    return { connections: await connections(env, user), calls: results.map(({ person, ...c }) => ({ ...c, who: nameOf(person) })) };
  },
  '/door/disconnect': async (env, body, user) => {
    const key = `rt:${String(body.id || '')}`;
    const rt = JSON.parse(await env.USAGE.get(key) || 'null');
    if (rt && rt.email !== user.email && !isOwner(user.email)) throw new HttpError(403, 'not_yours');
    await env.USAGE.delete(key);
    return { ok: true };
  },
});
