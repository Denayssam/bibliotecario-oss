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
import { tx } from './i18n.js';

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
    const repo = el('input', { type: 'text', maxlength: '160', autocomplete: 'off', placeholder: tx('equipo/nombre'), value: app?.slug || '' });
    const msg = el('p', { class: 'muted', role: 'status' });
    const save = el('button', { type: 'submit' }, app ? tx('Guardar') : tx('Agregar app'));
    return el('form', { class: 'link-form', onsubmit: async (e) => {
      e.preventDefault();
      let data;
      try { data = appData(name.value, repo.value, projects.map((p) => p.id), app?.id); } catch (err) { msg.textContent = err.message; return; }
      save.disabled = true;
      try { await setDoc(doc(db, 'projects', data.id), { ...data, updatedBy: user.email, updatedAt: serverTimestamp() }); await reload(); } catch (err) { save.disabled = false; msg.textContent = friendlyError(err); }
    } }, el('div', { class: 'two' }, el('label', {}, tx('Nombre'), name), el('label', {}, tx('Repositorio de GitHub (opcional)'), repo)), el('div', { class: 'row' }, save), msg);
  }

  /** Public edition: the owner removes an app (its tasks and bugs stay, under its id). firestore.rules let only an owner delete. */
  async function remove(p, button) {
    if (!window.confirm(tx('¿Quitar {name} de la lista? Sus tareas y fallos no se borran.', { name: p.name }))) return;
    button.disabled = true;
    try { await deleteDoc(doc(db, 'projects', p.id)); await reload(); } catch (err) { button.disabled = false; toast(friendlyError(err)); }
  }

  const row = (p) => {
    const quit = isCore() && isOwner(user.email) && el('button', { type: 'button', class: 'ghost small', 'aria-label': tx('Quitar {name}', { name: p.name }), onclick: () => remove(p, quit) }, tx('Quitar'));
    const li = el('li', { 'data-id': p.id },
      el('p', { class: 'note-text' }, p.name), p.slug ? el('p', { class: 'muted small' }, p.slug) : null,
      el('button', { type: 'button', class: 'ghost small', 'aria-label': tx('Editar {name}', { name: p.name }), onclick: () => li.replaceChildren(form(p)) }, tx('Editar')), quit || null);
    return li;
  };
  const copyRow = (label, value) => {
    const button = el('button', { type: 'button', class: 'ghost small', 'aria-label': tx('Copiar {what}', { what: label }), onclick: () => copy(value, button) }, tx('Copiar'));
    return el('div', { class: 'row' }, el('span', {}, `${tx(label)}: `), label === 'Llave' ? el('span', { class: 'muted' }, tx('oculta')) : el('code', { class: 'inline-code' }, value), button);
  };

  fill(view,
    pageHead(tx('Apps'), tx('{team} · solo tu equipo ve lo que hay aquí', { team: inSpace().name })),
    el('section', { class: 'panel' }, panelHead(tx('Tus apps'), 'grid'),
      projects.length ? el('ul', { class: 'note-list' }, projects.map(row)) : emptyState('grid', tx('Todavía no hay apps'), tx('Agrega la primera: las tareas y los fallos van unidos a una app.'))),
    el('section', { class: 'panel' }, el('h2', {}, tx('Agregar una app')), form(null)),
    secret ? el('section', { class: 'panel' }, el('h2', {}, tx('Conectar GitHub')),
      el('p', { class: 'muted' }, tx('GitHub avisa aquí cuando se abre o se mezcla un PR. Bibliotecario no recibe permiso para leer tu código.')),
      el('ol', {},
        el('li', {}, tx('En GitHub abre tu organización (o un repositorio), Settings, Webhooks y "Add webhook".')),
        el('li', {}, copyRow('Payload URL', `${AI_API}/github/${inSpace().id}`)),
        el('li', {}, tx('En "Content type" elige application/json.')),
        el('li', {}, copyRow('Llave', secret), tx('Pégala en "Secret". No la compartas.')),
        el('li', {}, tx('En los eventos elige "Let me select individual events", marca solo "Pull requests" y guarda.'))),
      el('p', { class: 'muted' }, tx('Desde entonces, un PR con el enlace de una tarea o un fallo queda unido, y con "Cierra" delante lo cierra al mezclarse. Tarda hasta 30 minutos en verse.'))) : null,
    el('div', { class: 'row' }, el('span', { class: 'muted small' }, user.email), el('button', { type: 'button', class: 'ghost small', onclick: signOut }, tx('Cerrar sesión')))); // en el teléfono no se ve el pie del menú
}
