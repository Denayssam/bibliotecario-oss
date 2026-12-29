// Manda al Worker (/client-error) lo que se le rompe a quien usa la web: errores sin atender y promesas rechazadas. Mejor esfuerzo: nunca
// debe causar un error propio. Máximo 3 por carga de página; el Worker además avisa una vez por error y día (worker/src/control.js).
import { callAi } from './ai.js';
import { errorPayload, shouldReport } from './error-rules.js';
import { el } from './ui.js';
import { tx } from './i18n.js';

const MAX_PER_PAGE = 3;
let sent = 0;
let currentUser = null;
const waiting = []; // lo que se rompió antes de entrar: el Worker solo acepta reportes con sesión, así que sale al entrar

window.addEventListener('error', report);
window.addEventListener('unhandledrejection', report);

/** Al entrar: desde aquí los reportes salen a nombre de `user`, empezando por los que esperaban. */
export function reportErrorsAs(user) {
  currentUser = user;
  for (const payload of waiting.splice(0)) send(payload);
}

const send = (payload) => callAi(currentUser, '/client-error', payload).catch(() => {});

/** Un error que la app atrapó (una pantalla que no cargó): también se avisa. */
export const reportError = (err) => report({ type: 'error', error: err });

function report(evt) {
  try {
    const payload = errorPayload(evt, location.hash);
    if (sent >= MAX_PER_PAGE || !shouldReport(payload)) return;
    sent += 1;
    if (currentUser) send(payload); else waiting.push(payload);
  } catch { /* un reporte nunca rompe la página */ }
}

// UN solo manejo de lecturas que fallan: `loadX().catch(softFail(respaldo, 'las notas'))` devuelve el respaldo, deja registro
// Y anota qué no cargó; el router (app.js) pone arriba de la pantalla UN aviso pequeño "No se pudo cargar las notas · Reintentar".
let failures = [];
export const softFail = (fallback, label = 'datos') => (err) => {
  report({ type: 'error', message: `${label}: ${err?.message || err || 'lectura fallida'}`, error: err });
  failures.push(label);
  return fallback;
};
/** Lo que no cargó desde la última vez que se preguntó (sin repetir); vacía la lista. */
export const takeFailures = () => { const f = [...new Set(failures)]; failures = []; return f; };

/** El aviso pequeño: qué no cargó y Reintentar, que repinta la ruta actual (app.js escucha `bibliotecario:retry`). */
export const loadNotice = (labels, onRetry = () => window.dispatchEvent(new Event('bibliotecario:retry'))) => el('p', { class: 'notice load-failed', role: 'status' },
  tx('No se pudo cargar {what}. ', { what: labels.join(', ') }), el('button', { type: 'button', class: 'ghost small', onclick: onRetry }, tx('Reintentar')));
