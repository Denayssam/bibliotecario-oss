// Client for the Cloudflare Worker (worker/): the MCP door's panel and the usage log. Every call carries the user's Firebase ID token.
import { inSpace, isCore } from './space-rules.js';
import { CONFIG } from './config.js';
import { tx } from './i18n.js';

export const AI_API = CONFIG.api;

const ERROR_TEXT = {
  unauthorized: tx('Tu sesión no tiene acceso a la IA. Sal y vuelve a entrar.'),
};

/** What the public edition's Worker answers (worker/src/index-core.js): no AI there. */
const CORE_CALLS = new Set(['/activity', '/claims', '/door/summary', '/door/disconnect', '/team/changed', '/bug/notify', '/task/notify']);

export async function callAi(user, route, body) {
  if (inSpace() && !(isCore() && CORE_CALLS.has(route))) throw new Error(tx('Esto todavía no está disponible para tu equipo.')); // el Worker solo conoce los datos de la raíz (y también lo rechaza)
  const token = await user.getIdToken();
  let res;
  try {
    res = await fetch(`${AI_API}${route}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(tx('La IA no está disponible (sin conexión con el servicio).'));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(ERROR_TEXT[data.error] || tx('La IA no está disponible ({why}).', { why: data.error || res.status }));
  return data;
}

/** Cuenta el uso de la web a nombre de quien entró (worker/src/activity.js; se ve en Insights). Si falla, no molesta. */
export const logUse = (user, action) => callAi(user, '/activity', { action }).catch(() => {});

export const quotaText = (q) => (q ? tx('IA usada hoy: {used} de {limit}', { used: q.used, limit: q.limit }) : '');
