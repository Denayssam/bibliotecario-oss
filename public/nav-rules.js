// Navegación: el menú por grupos, las pestañas del Centro de control y las direcciones viejas que
// siguen funcionando. Reglas puras (sin DOM): las usan app.js (menú, barra del teléfono y rutas), search.js y worker/test/nav-rules.test.mjs.

/** Una sola fuente para el menú izquierdo, la barra inferior del móvil y las pantallas de sección. */
export const NAV_GROUPS = [
  { id: 'hoy', label: 'Hoy', items: [
    { id: 'home', href: '#/', label: 'Inicio', icon: 'home' },
    // Resumen ejecutivo: en el teléfono se llega desde Inicio (su versión corta va arriba), por eso `fromHome`.
    { id: 'brief', href: '#/resumen', label: 'Resumen', icon: 'bolt', fromHome: true },
    { id: 'tasks', href: '#/tareas', label: 'Tareas', icon: 'check' },
  ] },
  { id: 'portafolio', label: 'Portafolio', items: [
    { id: 'week', href: '#/semana', label: 'Semana por app', icon: 'chart' },
  ] },
  { id: 'control', label: 'Centro de control', items: [
    { id: 'control-fallos', href: '#/control/fallos', label: 'Fallos', icon: 'alert' },
  ] },
];

export const TEAM_LINK = { id: 'team', href: '#/equipo', label: 'Equipo', icon: 'shield' };

/** Atajos de teclado (shortcuts.js los ejecuta y "?" los muestra). `focus` = qué queda listo para escribir. */
export const SHORTCUTS = [
  { keys: '?', label: 'Ver estos atajos' },
  { keys: 't', label: 'Tareas', href: '#/tareas' },
  { keys: 'g r', label: 'Ir al Resumen ejecutivo', href: '#/resumen' },
  { keys: 'g d', label: 'Empezar a decidir (una a la vez)', href: '#/decidir' },
  { keys: 'c', label: 'Crear una tarea', href: '#/tareas', focus: '.task-form textarea' },
  { keys: 'b', label: 'Reportar un fallo', href: '#/control/fallos/nuevo', focus: '.bug-what' },
  { keys: 'j', label: 'Siguiente tarea o fallo de la lista' },
  { keys: 'k', label: 'Tarea o fallo anterior' },
  { keys: 'Enter', label: 'Abrir lo elegido con j o k' },
  { keys: 'e', label: 'Editar la tarea elegida' },
  { keys: 's', label: 'Empezar o pausar la tarea; avanzar el fallo' },
  { keys: 'x', label: 'Marcar la tarea como hecha, o reabrirla' },
  { keys: 'g i', label: 'Ir a Inicio', href: '#/' },
  { keys: 'g s', label: 'Ir a Semana por app', href: '#/semana' },
  { keys: 'g f', label: 'Ir a Fallos', href: '#/control/fallos' },
  { keys: 'g e', label: 'Ir a Equipo', href: '#/equipo' },
  { keys: 'Ctrl+Enter', label: 'Enviar lo que estás escribiendo' },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

/**
 * Barra del teléfono: 5 secciones que solo navegan, sin "Más". Hoy y Tareas van directo a su
 * pantalla; las otras tres abren la lista de su sección (#/s/<id>) con lo del grupo y lo que antes solo estaba en "Más".
 */
export const BAR_TABS = [
  { id: 'home', label: 'Hoy', icon: 'home', href: '#/' },
  { id: 'tasks', label: 'Tareas', icon: 'check', href: '#/tareas' },
  { id: 'portafolio', label: 'Portafolio', icon: 'grid', href: '#/s/portafolio' },
  { id: 'control', label: 'Control', icon: 'server', href: '#/s/control' },
];

export const SECTION_IDS = ['portafolio', 'control'];

/** Entradas que no son del grupo pero se listan en su sección en el teléfono. */
const EXTRA = {};

/** { id, label (título de la sección), items } de una sección del teléfono; null si no existe. */
export function sectionOf(id) {
  if (!SECTION_IDS.includes(id)) return null;
  const group = NAV_GROUPS.find((g) => g.id === id);
  return { id, label: group.label, items: [...group.items, ...(EXTRA[id]?.() || [])] };
}

/** Qué pestaña de la barra se ilumina para una entrada del menú (o para "s-<sección>"); null si ninguna. */
export function tabOf(navId) {
  if (navId === 'home' || navId === 'tasks') return navId;
  if (navId === 'brief') return 'home';
  return SECTION_IDS.find((id) => navId === `s-${id}` || sectionOf(id).items.some((i) => i.id === navId)) ?? null;
}

/** La sección a la que regresa el botón de atrás en el teléfono: solo desde la pantalla propia de una entrada, no desde sus detalles. */
export function backSection(hash) {
  const id = SECTION_IDS.find((s) => sectionOf(s).items.some((i) => i.href === hash));
  return id ? sectionOf(id) : null;
}

export const CONTROL_TABS = [
  { id: 'panorama', label: 'Panorama' },
  { id: 'sistema', label: 'Sistema' },
  { id: 'fallos', label: 'Fallos' },
];
const CONTROL_IDS = CONTROL_TABS.map((t) => t.id);
const CONTROL_HASH = /^#\/control(?:\/([a-z]+))?(?:\/(.+))?$/;

export const controlHref = (tab, rest = '') => `#/control/${tab}${rest ? `/${rest}` : ''}`;

/** Qué entrada del menú se ilumina para una pestaña del Centro de control. */
export const controlNav = (tab) => `control-${CONTROL_IDS.includes(tab) ? tab : 'panorama'}`;

export function parseControl(hash) {
  const m = String(hash || '').match(CONTROL_HASH);
  return m ? { tab: m[1] || null, rest: m[2] || '' } : null;
}

/** De dónde viene un reporte: una dirección web sin parámetros (pueden traer datos de clientes), o el texto corto que mande la app. */
export function cleanPlace(raw) {
  const s = String(raw || '').trim();
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname}`.slice(0, 200) : ''; } catch { return s.split(/[?#]/)[0].slice(0, 200); }
}

/** Lo que va después de "fallos": '' = lista, 'nuevo[/<app>][?desde=…&v=…]' = formulario abierto, 'app/<id>' = una app, 'ver/<id>' = un fallo. */
export function parseFallosRest(rest) {
  const r = String(rest || '');
  const one = r.match(/^ver\/([A-Za-z0-9_-]+)$/);
  if (one) return { only: one[1] };
  const report = r.match(/^nuevo(?:\/([^/?]+))?(?:\?(.*))?$/);
  if (report) {
    const q = new URLSearchParams(report[2] || '');
    const place = cleanPlace(q.get('desde'));
    const version = String(q.get('v') || '').trim().slice(0, 40);
    let projectId;
    try { projectId = report[1] && decodeURIComponent(report[1]); } catch { /* dirección mal escrita: la persona elige la app */ }
    return { compose: true, ...(projectId ? { projectId } : {}), ...(place ? { place } : {}), ...(version ? { version } : {}) };
  }
  const m = r.match(/^app\/(.+)$/);
  if (m) {
    try { return { projectId: decodeURIComponent(m[1]) }; } catch { return {}; }
  }
  return {};
}

/**
 * Direcciones viejas que siguen funcionando: devuelve { to, bell } (la dirección nueva y si hay que abrir la campanita) o null
 * si la dirección ya es la buena. app.js la aplica con location.replace (sin romper "atrás").
 */
export function resolveLegacy(hash) {
  const h = String(hash || '');
  const control = parseControl(h);
  if (control) {
    const { tab } = control;
    if (tab && CONTROL_IDS.includes(tab)) return null;
    if (tab === 'avisos') return { to: controlHref('sistema'), bell: true };
    if (tab === 'flujos') return { to: controlHref('sistema', 'flujos'), bell: false };
    if (tab === 'servicios') return { to: controlHref('sistema'), bell: false };
    if (tab === 'costos') return { to: controlHref('panorama'), bell: false }; // Costos ahora vive al final de Panorama
    return { to: controlHref('panorama'), bell: false }; // "#/control", "servicios" and any unknown tab
  }
  // Los enlaces cortos: el que cada app le da al equipo para reportar, y el de un solo fallo (Telegram y PR).
  const report = h.match(/^#\/reportar((?:\/[^/?]+)?(?:\?.*)?)$/);
  if (report) return { to: `#/control/fallos/nuevo${report[1]}`, bell: false };
  const bug = h.match(/^#\/fallo\/([A-Za-z0-9_-]+)$/);
  if (bug) return { to: controlHref('fallos', `ver/${bug[1]}`), bell: false };
  const bugs = h.match(/^#\/fallos(\/.*)?$/);
  if (bugs) return { to: `#/control/fallos${bugs[1] || ''}`, bell: false };
  if (/^#\/costos\/?$/.test(h)) return { to: controlHref('panorama'), bell: false };
  return null;
}
