// Turnos: un agente toma una tarea o un fallo por un rato y nadie más lo trabaja mientras tanto. Vive en D1 porque ahí tomar es una sola
// operación: si dos piden a la vez, gana uno. Vence solo, para que un agente que se cayó no lo deje trabado. La clave distingue a dos
// agentes de la misma persona, que comparten conexión.
import { nameOf } from '../../public/people-rules.js';
import { TZ } from '../../public/dates.js';
import { tx, lang } from '../../public/i18n.js';

export const CLAIM_MIN = 120;
const iso = (ms) => new Date(ms).toISOString();
const hour = (at) => (lang() === 'en'
  ? new Date(at).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
  : new Date(at).toLocaleTimeString('es-GT', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }));

/** { ok, code, until }, o { ok: false, claim } si otro la tiene. `code` = la clave de quien ya la tenía (renueva); `force` = quitársela. */
export async function takeClaim(env, { item, email, agent, code = '', force = false }, now = Date.now()) {
  const mine = code || crypto.randomUUID().slice(0, 8);
  const until = iso(now + CLAIM_MIN * 60000);
  const { meta } = await env.DB.prepare(`INSERT INTO claims (item, code, person, agent, until) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT (item) DO UPDATE SET code = ?2, person = ?3, agent = ?4, until = ?5 WHERE claims.until <= ?6 OR claims.code = ?2 OR ?7 = 1`)
    .bind(item, mine, email, agent, until, iso(now), force ? 1 : 0).run();
  return meta.changes ? { ok: true, code: mine, until } : { ok: false, claim: (await liveClaims(env, now)).get(item) };
}

/** Map(item → { code, person, agent, until }) de los turnos vigentes. Si la base falla, nadie se queda sin leer sus tareas. */
export async function liveClaims(env, now = Date.now()) {
  try {
    const { results } = await env.DB.prepare('SELECT * FROM claims WHERE until > ?').bind(iso(now)).all();
    return new Map(results.map((c) => [c.item, c]));
  } catch (err) {
    console.log('[bibliotecario-ai]', 'claims_error', err.message);
    return new Map();
  }
}

/** Sin `code` lo suelta sea de quien sea (la tarea ya se cerró). */
export async function releaseClaim(env, item, code = null) {
  try {
    const { meta } = await env.DB.prepare('DELETE FROM claims WHERE item = ?1 AND (?2 IS NULL OR code = ?2)').bind(item, code).run();
    return meta.changes > 0;
  } catch (err) { console.log('[bibliotecario-ai]', 'claims_error', err.message); return false; }
}

export const claimText = (c) => (c ? tx('la trabaja {agent} (de {who}) hasta las {time}', { agent: c.agent, who: nameOf(c.person), time: hour(c.until) }) : '');

export const claimRoutes = {
  '/claims': async (env, body) => ({ text: claimText((await liveClaims(env)).get(`tarea:${body.id}`)) }),
};
