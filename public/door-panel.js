// En Equipo: los asistentes conectados a la puerta MCP (se pueden cortar) y qué pidió cada uno. Los datos salen de worker/src/door-log.js.
import { el, fill, gtDay, toast } from './ui.js';
import { TZ } from './dates.js';
import { AI_API } from './ai.js';
import { isCore } from './space-rules.js';
import { callAi } from './ai.js';
import { friendlyError } from './error-rules.js';
import { tx, locale } from './i18n.js';

const when = (iso) => (iso ? `${gtDay(iso)} ${new Date(iso).toLocaleTimeString(locale(), { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}` : null);
const RESULT = { ok: tx('hecho'), rechazada: tx('no se le permitió'), error: tx('falló') };

export function doorPanel(user) {
  const body = el('div', {}, el('p', { class: 'muted' }, tx('Cargando…')));

  async function cut(c, button) {
    if (!window.confirm(tx('¿Desconectar {client} de {who}? Deja de leer y escribir en Bibliotecario. Para volver, hay que conectarlo otra vez.', { client: c.client, who: c.who }))) return;
    button.disabled = true;
    try { await callAi(user, '/door/disconnect', { id: c.id }); } catch (err) { button.disabled = false; toast(friendlyError(err)); return; }
    toast(tx('Desconectado. Puede tardar un minuto en notarse.'));
    button.closest('li').remove();
  }

  const connection = (c) => {
    const button = el('button', { type: 'button', class: 'ghost small', 'aria-label': tx('Desconectar {client} de {who}', { client: c.client, who: c.who }), onclick: () => cut(c, button) }, tx('Desconectar'));
    return el('li', {}, el('p', { class: 'note-text' }, `${tx('{client} de {who}', { client: c.client, who: c.who })}${c.read ? tx(' · solo lectura') : ''}`),
      el('p', { class: 'muted small' }, c.last ? tx('Última llamada: {when}', { when: when(c.last) }) : c.since ? tx('Conectado: {when}, sin llamadas', { when: when(c.since) }) : tx('Sin llamadas desde el 24 de diciembre de 2026')), button);
  };

  callAi(user, '/door/summary', {}).then(({ connections = [], calls = [] }) => fill(body,
    connections.length ? el('ul', { class: 'note-list' }, connections.map(connection)) : el('p', { class: 'muted' }, tx('Ningún asistente conectado.')),
    calls.length ? el('details', {}, el('summary', {}, tx('Últimas llamadas ({n})', { n: calls.length })),
      el('ul', { class: 'note-list' }, calls.map((c) => el('li', {}, el('p', { class: 'small' }, `${when(c.at)} · ${c.who}${c.client ? ` (${c.client})` : ''} · ${c.tool}${c.target ? ` ${c.target}` : ''} · ${RESULT[c.result] || c.result}`))))) : '',
    el('p', { class: 'source' }, tx('Guarda qué herramienta usó cada asistente y sobre qué, nunca lo que escribió. Se borra a los 90 días.'))))
    .catch((err) => fill(body, el('p', { class: 'notice' }, tx('No se pudo leer ({why}).', { why: friendlyError(err) }))));

  return el('section', { class: 'panel' }, el('h2', {}, tx('Asistentes conectados')),
    isCore() ? el('p', { class: 'muted' }, tx('Para conectar Claude: en Ajustes, Conectores, "Agregar conector personalizado", pega '), el('code', { class: 'inline-code' }, `${AI_API}/mcp`), tx(' y entra con tu correo del equipo.')) : null,
    body);
}
