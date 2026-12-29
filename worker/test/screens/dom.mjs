// Un navegador mínimo (jsdom) para montar las pantallas de public/ en Node. Debe importarse ANTES que cualquier pantalla.
import { JSDOM } from 'jsdom';

export const dom = new JSDOM('<!doctype html><html lang="es"><body><div id="content"></div></body></html>', { url: 'https://bibliotecario.test/#/', pretendToBeVisual: true });
const w = dom.window;
w.matchMedia = w.matchMedia || ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
w.scrollTo = () => {};
w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
w.HTMLElement.prototype.scrollIntoView = () => {};
w.HTMLCanvasElement.prototype.getContext = () => null;
w.HTMLDialogElement && (w.HTMLDialogElement.prototype.showModal = w.HTMLDialogElement.prototype.showModal || function () { this.open = true; });
w.Notification = class { static permission = 'denied'; static requestPermission() { return Promise.resolve('denied'); } };

for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'location', 'history', 'CustomEvent', 'Event', 'KeyboardEvent', 'MouseEvent', 'Node', 'HTMLElement', 'Element', 'SVGElement', 'DocumentFragment', 'MutationObserver', 'FileReader', 'Blob', 'FormData', 'DOMParser', 'getComputedStyle', 'matchMedia', 'IntersectionObserver', 'ResizeObserver', 'Notification', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  Object.defineProperty(globalThis, k, { value: w[k] ?? globalThis[k], configurable: true, writable: true });
}
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
globalThis.window = w;

/** El Worker, simulado: respuesta fija por ruta (o error de red). */
export function fakeWorker(handler = () => ({})) {
  globalThis.fetch = async (url, opts = {}) => {
    const route = String(url).replace(/^https?:\/\/[^/]+/, '');
    const out = handler(route, opts.body ? JSON.parse(opts.body) : {});
    if (out instanceof Error) throw out;
    const status = out?.__status || 200;
    return { ok: status < 400, status, json: async () => out, text: async () => JSON.stringify(out) };
  };
}
fakeWorker();
w.fetch = globalThis.fetch;

export const FAKE = (globalThis.__FAKE ??= { data: {}, writes: [], fail: new Set() });
export const user = { email: 'ana@example.com', uid: 'u1', getIdToken: async () => 'token-de-prueba' };
