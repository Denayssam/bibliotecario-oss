// En Equipo: los asistentes conectados a la puerta MCP (se pueden cortar) y qué pidió cada uno. Los datos salen de worker/src/door-log.js.
import { el, fill, gtDay, toast } from './ui.js';
import { TZ } from './dates.js';
import { AI_API } from './ai.js';
import { isCore } from './space-rules.js';
import { callAi } from './ai.js';
import { friendlyError } from './error-rules.js';

const when = (iso) => (iso ? `${gtDay(iso)} ${new Date(iso).toLocaleTimeString('es', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}` : null);
const RESULT = { ok: 'hecho', rechazada: 'no se le permitió', error: 'falló' };

export function doorPanel(user) {
  const body = el('div', {}, el('p', { class: 'muted' }, 'Cargando…'));

  async function cut(c, button) {
    if (!window.confirm(`¿Desconectar ${c.client} de ${c.who}? Deja de leer y escribir en Bibliotecario. Para volver, hay que conectarlo otra vez.`)) return;
    button.disabled = true;
    try { await callAi(user, '/door/disconnect', { id: c.id }); } catch (err) { button.disabled = false; toast(friendlyError(err)); return; }
    toast('Desconectado. Puede tardar un minuto en notarse.');
    button.closest('li').remove();
  }

  const connection = (c) => {
    const button = el('button', { type: 'button', class: 'ghost small', 'aria-label': `Desconectar ${c.client} de ${c.who}`, onclick: () => cut(c, button) }, 'Desconectar');
    return el('li', {}, el('p', { class: 'note-text' }, `${c.client} de ${c.who}${c.read ? ' · solo lectura' : ''}`),
      el('p', { class: 'muted small' }, c.last ? `Última llamada: ${when(c.last)}` : c.since ? `Conectado: ${when(c.since)}, sin llamadas` : 'Sin llamadas desde el 24 de diciembre de 2026'), button);
  };

  callAi(user, '/door/summary', {}).then(({ connections = [], calls = [] }) => fill(body,
    connections.length ? el('ul', { class: 'note-list' }, connections.map(connection)) : el('p', { class: 'muted' }, 'Ningún asistente conectado.'),
    calls.length ? el('details', {}, el('summary', {}, `Últimas llamadas (${calls.length})`),
      el('ul', { class: 'note-list' }, calls.map((c) => el('li', {}, el('p', { class: 'small' }, `${when(c.at)} · ${c.who}${c.client ? ` (${c.client})` : ''} · ${c.tool}${c.target ? ` ${c.target}` : ''} · ${RESULT[c.result] || c.result}`))))) : '',
    el('p', { class: 'source' }, 'Guarda qué herramienta usó cada asistente y sobre qué, nunca lo que escribió. Se borra a los 90 días.')))
    .catch((err) => fill(body, el('p', { class: 'notice' }, `No se pudo leer (${friendlyError(err)}).`)));

  return el('section', { class: 'panel' }, el('h2', {}, 'Asistentes conectados'),
    isCore() ? el('p', { class: 'muted' }, 'Para conectar Claude: en Ajustes, Conectores, "Agregar conector personalizado", pega ', el('code', { class: 'inline-code' }, `${AI_API}/mcp`), ' y entra con tu correo del equipo.') : null,
    body);
}
