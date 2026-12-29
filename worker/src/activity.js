import { gtDay, daysAgo } from '../../public/dates.js';

const WEB_ACTIONS = ['abrir', 'ver_tarea', 'responder', 'decidir'];
export const USAGE_DAYS = 28;

/** Nunca rompe lo que se está contando. */
export async function logActivity(env, email, action) {
  try {
    await env.DB.prepare('INSERT INTO activity (day, person, action, count, last_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT (day, person, action) DO UPDATE SET count = count + 1, last_at = excluded.last_at')
      .bind(gtDay(), email, action, new Date().toISOString()).run();
  } catch (err) { console.log('[bibliotecario-ai]', 'activity_error', err.message); }
}

/** [{ person, days, web, claude, replies, last_at }] de los últimos USAGE_DAYS días. */
export async function usageByPerson(env) {
  const { results } = await env.DB.prepare(`SELECT person, COUNT(DISTINCT day) AS days,
    SUM(CASE WHEN action = 'web:abrir' THEN count ELSE 0 END) AS web, SUM(CASE WHEN action LIKE 'claude:%' THEN count ELSE 0 END) AS claude,
    SUM(CASE WHEN action IN ('web:responder', 'claude:reply_task') THEN count ELSE 0 END) AS replies, MAX(last_at) AS last_at
    FROM activity WHERE day > ? GROUP BY person ORDER BY person`).bind(daysAgo(USAGE_DAYS)).all();
  return results;
}

export const activityRoutes = {
  '/activity': async (env, body, user) => {
    if (WEB_ACTIONS.includes(body.action)) await logActivity(env, user.email, `web:${body.action}`);
    return { ok: true };
  },
  '/activity/summary': async (env) => ({ days: USAGE_DAYS, people: await usageByPerson(env) }),
};
