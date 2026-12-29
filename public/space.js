// La web para otro equipo (docs/espacios.md): entrar a su espacio y su pantalla de Apps. Sus tareas, fallos, semana y equipo son las mismas
// pantallas de siempre: reciben el documento spaces/{id} donde antes recibían la base, así que todo lo que leen y escriben cuelga de ahí.
import { doc, getDoc, setDoc, deleteDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { el, fill, pageHead, panelHead, emptyState, copy, toast } from './ui.js';
import { AI_API } from './ai.js';
import { friendlyError } from './error-rules.js';
import { softFail } from './error-report.js';
import { isOwner } from './people-rules.js';
import { v2View } from './home-v2.js';
import { useSpace, inSpace, isCore, appData } from './space-rules.js';

/** El documento raíz del espacio de quien entró, o null si no tiene. */
export async function enterSpace(fs, user) {
  const id = (await getDoc(doc(fs, 'space_access', user.email.toLowerCase()))).data()?.space;
  if (!id) return null;
  const root = doc(fs, 'spaces', id);
  useSpace({ id, name: (await getDoc(root)).data()?.name || id });
  return root;
}

export async function renderSpaceHome(view, ctx, reload, signOut) {
  const { db, user, projects } = ctx;
  v2View(view, 'v2-page');
  const secret = isOwner(user.email) && !isCore() ? (await getDoc(doc(db, 'private', 'github')).catch(softFail(null, 'la llave de GitHub')))?.data()?.secret : null;

  function form(app) {
    const name = el('input', { type: 'text', maxlength: '80', required: true, autocomplete: 'off', value: app?.name || '' });
    const repo = el('input', { type: 'text', maxlength: '160', autocomplete: 'off', placeholder: 'equipo/nombre', value: app?.slug || '' });
    const msg = el('p', { class: 'muted', role: 'status' });
    const save = el('button', { type: 'submit' }, app ? 'Guardar' : 'Agregar app');
    return el('form', { class: 'link-form', onsubmit: async (e) => {
      e.preventDefault();
      let data;
      try { data = appData(name.value, repo.value, projects.map((p) => p.id), app?.id); } catch (err) { msg.textContent = err.message; return; }
      save.disabled = true;
      try { await setDoc(doc(db, 'projects', data.id), { ...data, updatedBy: user.email, updatedAt: serverTimestamp() }); await reload(); } catch (err) { save.disabled = false; msg.textContent = friendlyError(err); }
    } }, el('div', { class: 'two' }, el('label', {}, 'Nombre', name), el('label', {}, 'Repositorio de GitHub (opcional)', repo)), el('div', { class: 'row' }, save), msg);
  }

  /** Public edition: the owner removes an app (its tasks and bugs stay, under its id). firestore.rules let only an owner delete. */
  async function remove(p, button) {
    if (!window.confirm(`¿Quitar ${p.name} de la lista? Sus tareas y fallos no se borran.`)) return;
    button.disabled = true;
    try { await deleteDoc(doc(db, 'projects', p.id)); await reload(); } catch (err) { button.disabled = false; toast(friendlyError(err)); }
  }

  const row = (p) => {
    const quit = isCore() && isOwner(user.email) && el('button', { type: 'button', class: 'ghost small', 'aria-label': `Quitar ${p.name}`, onclick: () => remove(p, quit) }, 'Quitar');
    const li = el('li', { 'data-id': p.id },
      el('p', { class: 'note-text' }, p.name), p.slug ? el('p', { class: 'muted small' }, p.slug) : null,
      el('button', { type: 'button', class: 'ghost small', 'aria-label': `Editar ${p.name}`, onclick: () => li.replaceChildren(form(p)) }, 'Editar'), quit || null);
    return li;
  };
  const copyRow = (label, value) => {
    const button = el('button', { type: 'button', class: 'ghost small', 'aria-label': `Copiar ${label}`, onclick: () => copy(value, button) }, 'Copiar');
    return el('div', { class: 'row' }, el('span', {}, `${label}: `), label === 'Llave' ? el('span', { class: 'muted' }, 'oculta') : el('code', { class: 'inline-code' }, value), button);
  };

  fill(view,
    pageHead('Apps', `${inSpace().name} · solo tu equipo ve lo que hay aquí`),
    el('section', { class: 'panel' }, panelHead('Tus apps', 'grid'),
      projects.length ? el('ul', { class: 'note-list' }, projects.map(row)) : emptyState('grid', 'Todavía no hay apps', 'Agrega la primera: las tareas y los fallos van unidos a una app.')),
    el('section', { class: 'panel' }, el('h2', {}, 'Agregar una app'), form(null)),
    secret ? el('section', { class: 'panel' }, el('h2', {}, 'Conectar GitHub'),
      el('p', { class: 'muted' }, 'GitHub avisa aquí cuando se abre o se mezcla un PR. Bibliotecario no recibe permiso para leer tu código.'),
      el('ol', {},
        el('li', {}, 'En GitHub abre tu organización (o un repositorio), Settings, Webhooks y "Add webhook".'),
        el('li', {}, copyRow('Payload URL', `${AI_API}/github/${inSpace().id}`)),
        el('li', {}, 'En "Content type" elige application/json.'),
        el('li', {}, copyRow('Llave', secret), 'Pégala en "Secret". No la compartas.'),
        el('li', {}, 'En los eventos elige "Let me select individual events", marca solo "Pull requests" y guarda.')),
      el('p', { class: 'muted' }, 'Desde entonces, un PR con el enlace de una tarea o un fallo queda unido, y con "Cierra" delante lo cierra al mezclarse. Tarda hasta 30 minutos en verse.')) : null,
    el('div', { class: 'row' }, el('span', { class: 'muted small' }, user.email), el('button', { type: 'button', class: 'ghost small', onclick: signOut }, 'Cerrar sesión'))); // en el teléfono no se ve el pie del menú
}
