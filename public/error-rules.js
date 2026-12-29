import { tx, lang } from './i18n.js';
// Errores: reglas puras, sin DOM ni red, probadas en worker/test/error-rules.test.mjs.
// - friendlyError: lo que se le muestra a una persona cuando algo falla (nunca el mensaje crudo de JavaScript).
// - errorPayload / shouldReport: qué manda la web al Worker (/client-error) cuando se le rompe algo, y qué es ruido que no se manda.

const NETWORK = /failed to fetch|networkerror|load failed|network request failed|err_internet_disconnected|sin conexi[oó]n/i;
// The English edition's own words for it (its "Sin conexión…" texts read "No connection…"); Spanish keeps the list above.
const NETWORK_EN = /no connection/i;
const isNetwork = (msg) => NETWORK.test(msg) || (lang() === 'en' && NETWORK_EN.test(msg));
const PERMISSION = /permission-denied|missing or insufficient permissions/i;
// Mensajes de motor de JavaScript: no sirven para una persona.
const TECHNICAL = /\b(undefined|null|NaN|is not a function|is not defined|is not iterable|Cannot (read|set|access|destructure)|Unexpected (token|end)|not valid JSON|TypeError|ReferenceError|RangeError|SyntaxError)\b/i;

export const MESSAGES = {
  network: 'No hay conexión con el servicio. Revisa tu internet e intenta de nuevo.',
  permission: 'Tu sesión no tiene permiso para esto. Sal y vuelve a entrar.',
  generic: 'Algo salió mal en la pantalla. Ya quedó avisado; si se repite, recarga la página.',
};

/** Texto para la persona. Los errores que la app escribe a propósito (en español, claros) pasan tal cual; los de JavaScript o de red, no. */
export function friendlyError(err) {
  const msg = String(err?.message ?? err ?? '').trim();
  if (err?.code === 'permission-denied' || PERMISSION.test(msg)) return tx(MESSAGES.permission);
  if (isNetwork(msg)) return tx(MESSAGES.network);
  const engine = err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError || err instanceof SyntaxError;
  if (!msg || engine || TECHNICAL.test(msg)) return tx(MESSAGES.generic);
  return msg;
}

const NOISE = [
  /ResizeObserver loop/i, /^Script error\.?$/i, /auth\/(popup-closed-by-user|cancelled-popup-request)/i,
  /AbortError|The operation was aborted|The user aborted/i, NETWORK, /Non-Error promise rejection captured/i,
];
const EXTENSION = /^(chrome|moz|safari)-extension:/i;

/** Quita el origen: "https://host/public/app.js:402:5" → "public/app.js:402". */
export const shortSource = (s) => String(s || '').replace(/^[a-z-]+:\/\/[^/]+\//i, '').replace(/:(\d+):\d+$/, ':$1').slice(0, 200);

/** {message, source, route, kind} a partir de un evento `error` o `unhandledrejection`; null si no hay nada que decir. */
export function errorPayload(evt, route = '') {
  if (!evt) return null;
  const rejection = evt.type === 'unhandledrejection';
  const reason = rejection ? evt.reason : evt.error;
  const message = String(evt.message || reason?.message || (typeof reason === 'string' ? reason : '') || '').trim().slice(0, 300);
  if (!message) return null;
  const fromStack = String(reason?.stack || '').split('\n').find((l) => /\.m?js:\d+/.test(l)) || '';
  const source = shortSource(evt.filename ? `${evt.filename}:${evt.lineno || 0}` : (/([^\s()]+\.m?js:\d+(?::\d+)?)/.exec(fromStack) || [])[1]);
  return { message, source, route: String(route).startsWith('#/') ? String(route).slice(0, 80) : '', kind: rejection ? 'rejection' : 'error' };
}

/** ¿Vale la pena avisar? Falso para ruido conocido, extensiones del navegador y problemas de red de quien navega. */
export function shouldReport(payload) {
  if (!payload?.message) return false;
  if (EXTENSION.test(payload.source || '') || EXTENSION.test(payload.message)) return false;
  return !NOISE.some((re) => re.test(payload.message));
}
