// Atajos de teclado: los de siempre (una letra), "g" y otra letra para ir a una pantalla, y "?" para verlos todos.
import { el } from './ui.js';
import { SHORTCUTS } from './nav-rules.js';
import { inSpace, spaceAllows } from './space-rules.js';
import { tx } from './i18n.js';

/** En un espacio solo quedan los que llevan a una de sus pantallas. */
const shortcuts = () => SHORTCUTS.filter((s) => !inSpace() || !s.href || s.keys === 'g i' || spaceAllows(s.href));

const WAIT_MS = 1200; // lo que espera la segunda letra después de "g"
const typing = (t) => /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;

// Listas con teclado: j y k eligen; las otras letras tocan el botón que lleva ese data-key (tasks.js, bugs.js). Así hacen lo mismo que el ratón.
const ITEMS = '.task, .task-card, li.bug';
let at = { hash: '', index: -1 }; // lo último elegido: al cerrar una tarea la lista se repinta y se sigue desde ahí
function onList(key) {
  const items = [...document.querySelectorAll('#content :is(.task, .task-card, li.bug)')].filter((n) => n.offsetParent);
  const current = document.activeElement?.closest?.(ITEMS);
  if (key === 'j' || key === 'k') {
    if (!items.length) return false;
    const last = at.hash === location.hash ? at.index : -1;
    const index = current ? items.indexOf(current) + (key === 'j' ? 1 : -1) : Math.max(0, last);
    at = { hash: location.hash, index: Math.min(items.length - 1, Math.max(0, index)) };
    items[at.index].tabIndex = -1;
    items[at.index].focus();
    return true;
  }
  if (!current || (key === 'Enter' && document.activeElement !== current)) return false;
  const target = current.querySelector(`[data-key="${CSS.escape(key)}"]`);
  target?.click();
  return Boolean(target);
}

function help() {
  const old = document.querySelector('.shortcuts-help');
  if (old) { old.close(); return; }
  const dialog = el('dialog', { class: 'shortcuts-help', 'aria-labelledby': 'shortcuts-title' },
    el('h2', { id: 'shortcuts-title' }, tx('Atajos de teclado')),
    el('dl', {}, shortcuts().flatMap((s) => [el('dt', {}, s.keys.split(' ').map((k) => el('kbd', {}, k))), el('dd', {}, tx(s.label))])),
    el('form', { method: 'dialog' }, el('button', { type: 'submit', class: 'ghost' }, tx('Cerrar'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** Pone el cursor en cuanto el campo aparece (la pantalla puede tardar en pintarse); se rinde a los 3 segundos. */
function focusSoon(selector, until = Date.now() + 3000) {
  const field = document.querySelector(selector);
  if (field) field.focus(); else if (Date.now() < until) setTimeout(focusSoon, 50, selector, until);
}

/** `ready()` = hay sesión. */
export function initShortcuts(ready) {
  let pressedG = 0;
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && t.form) { e.preventDefault(); t.form.requestSubmit(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || typing(t) || !ready() || document.querySelector('.search-overlay')) return;
    if (e.key === '?') { e.preventDefault(); help(); return; }
    if (document.querySelector('dialog[open]')) return;
    const second = Date.now() - pressedG < WAIT_MS;
    pressedG = !second && e.key === 'g' ? Date.now() : 0;
    if (pressedG) return;
    if (!second && onList(e.key)) { e.preventDefault(); return; }
    const hit = shortcuts().find((s) => (second ? s.keys === `g ${e.key}` : e.key === s.keys || e.key === s.also));
    if (!hit?.href) return;
    if (hit.focus) e.preventDefault(); // la letra no debe caer en el campo
    if (location.hash !== hit.href && !(hit.href === '#/' && !location.hash)) location.hash = hit.href;
    if (hit.focus) focusSoon(hit.focus);
  });
}
