// Equipo (#/equipo): quién entra a Bibliotecario. El dueño invita o quita; firestore.rules lo hace cumplir y el Worker manda la invitación.
import { doc, writeBatch, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { el, fill, pageHead, toast } from './ui.js';
import { callAi } from './ai.js';
import { baseOf } from './data.js';
import { inSpace, isCore } from './space-rules.js';
import { doorPanel } from './door-panel.js';
import { friendlyError } from './error-rules.js';
import { people, usePeople, invitation, isOwner } from './people-rules.js';

/** Guarda o quita a alguien. En un espacio va junto con space_access, que dice a qué espacio entra ese correo (firestore.rules exige los dos). */
function saveMember(db, email, data) {
  const batch = writeBatch(baseOf(db));
  const put = (ref, d) => (data ? batch.set(ref, d) : batch.delete(ref));
  put(doc(db, 'members', email), data);
  if (inSpace()?.id) put(doc(baseOf(db), 'space_access', email), { space: inSpace().id });
  return batch.commit();
}

export function renderTeam(view, ctx) {
  const { db, user } = ctx;
  const decides = isOwner(user.email);
  const reload = () => renderTeam(view, ctx);
  /** El Worker relee la lista ya. Si falla, la relee solo en un minuto. */
  const tell = (body) => callAi(user, '/team/changed', body);

  async function remove(m, button) {
    if (!window.confirm(`¿Quitar a ${m.name}? Deja de entrar a la web y su asistente se desconecta. Lo que escribió se queda.`)) return;
    button.disabled = true;
    try { await saveMember(db, m.email, null); } catch (err) { button.disabled = false; toast(friendlyError(err)); return; }
    usePeople(people().filter((x) => x.email !== m.email));
    reload();
    tell({}).catch(() => {});
  }

  const row = (m) => {
    const button = decides && m.role !== 'owner' && el('button', { type: 'button', class: 'ghost small', 'aria-label': `Quitar a ${m.name}`, onclick: () => remove(m, button) }, 'Quitar');
    return el('li', {}, el('p', { class: 'note-text' }, `${m.name}${m.role === 'owner' ? ' · decide y administra' : ''}`), el('p', { class: 'muted small' }, m.email), button || '');
  };

  const msg = el('p', { class: 'muted', role: 'status' });
  const name = el('input', { type: 'text', maxlength: '60', required: true, autocomplete: 'off' });
  const email = el('input', { type: 'email', maxlength: '120', required: true, autocomplete: 'off' });
  const send = el('button', { type: 'submit' }, 'Invitar');
  const form = el('form', { class: 'link-form' }, el('div', { class: 'two' }, el('label', {}, 'Nombre', name), el('label', {}, 'Correo', email)), el('div', { class: 'row' }, send), msg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let who;
    try { who = invitation(email.value, name.value); } catch (err) { msg.textContent = err.message; return; }
    send.disabled = true;
    const { email: id, ...data } = who;
    try { await saveMember(db, id, { ...data, addedBy: user.email, addedAt: serverTimestamp() }); } catch (err) { send.disabled = false; msg.textContent = friendlyError(err); return; }
    usePeople([...people(), { ...who, addedAt: Date.now() }]);
    reload();
    const mailed = await tell({ invited: id }).then((r) => r.queued, () => false);
    toast(mailed ? `${who.name} ya puede entrar. Le llega un correo en unos minutos.` : `${who.name} ya puede entrar, pero el correo no salió: avísale tú.`);
  });

  fill(view,
    pageHead('Equipo', 'Quién entra a Bibliotecario. Nadie más puede ver nada.'),
    el('section', { class: 'panel' }, el('ul', { class: 'note-list' }, people().map(row))),
    decides
      ? el('section', { class: 'panel' }, el('h2', {}, 'Invitar a alguien'),
        el('p', { class: 'muted' }, inSpace() ? 'Verá todo lo de tu equipo. Avísale tú: entra con ese correo.' : 'Verá todo: apps, notas, tareas, costos y prospectos. Todavía no hay accesos por partes.'), form)
      : el('p', { class: 'muted' }, 'Para invitar o quitar a alguien, pídeselo a quien administra.'),
    inSpace() && !isCore() ? null : doorPanel(user));
}
