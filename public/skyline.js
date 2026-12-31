// La ciudad del portafolio: la escena de Inicio y Resumen. Cada torre es una app
// de verdad: su altura es la madurez técnica (0-10) y sus ventanas encendidas, el readiness (0-100). La grúa marca la app donde está lo
// siguiente. De día o de noche según el tema del sistema: los colores son los tokens --tw-* y --sky (glass.css, light.css).
// `towers` y `layout` son puros (worker/test/skyline.test.mjs); `skyline` dibuja.
import { el, svg } from './ui.js';
import { shortName } from './project-rules.js';
import { tx, txn } from './i18n.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, max) => Math.min(max, Math.max(0, v));

/** Las apps que se pueden dibujar: activas y con madurez o readiness. Lo que falta queda en null: se dice, no se inventa. */
export function towers(projects = []) {
  return projects.filter((p) => p.status !== 'Archived').map((p) => ({
    id: p.id, name: shortName(p),
    maturity: num(p.metrics?.maturity) ? clamp(p.metrics.maturity, 10) : null,
    readiness: num(p.metrics?.readiness) ? clamp(p.metrics.readiness, 100) : null,
  })).filter((t) => t.maturity !== null || t.readiness !== null);
}

export const MIN_FLOORS = 3;
export const MAX_FLOORS = 15;
const COLS = 4;      // ventanas por piso de frente
const SIDE = 2;      // y de costado
const FLOOR = 13;    // alto de un piso
const ROOF = 5;
const floorsOf = (t) => MIN_FLOORS + Math.round(((t.maturity ?? 0) / 10) * (MAX_FLOORS - MIN_FLOORS));

/** Dos filas (atrás las más altas, adelante las demás), más bajas a la izquierda, donde va la cifra. Devuelve { width, height, list } en orden de pintado. */
export function layout(list, width) {
  const byHeight = [...list].sort((a, b) => floorsOf(a) - floorsOf(b) || a.id.localeCompare(b.id));
  const rows = list.length > 6 ? [byHeight.filter((_, i) => i % 2), byHeight.filter((_, i) => !(i % 2))] : [[], byHeight];
  const height = MAX_FLOORS * FLOOR + ROOF + 45; // 45 = la grúa sobre la torre más alta
  const placed = rows.flatMap((row, r) => {
    const slot = Math.min(width / Math.max(row.length, 1), 92);
    const w = Math.min(slot * 0.92, 66);
    const start = width - slot * row.length + (r ? 0 : -slot * 0.42);
    // Vecinas cambiadas de lugar: se lee como ciudad, no como gráfica de barras.
    const order = row.map((_, i) => (i % 2 ? i - 1 : Math.min(i + 1, row.length - 1)));
    return order.map((from, i) => {
      const t = row[from], floors = floorsOf(t);
      return { ...t, back: !r, x: start + slot * i + (slot - w) / 2, w, floors, h: floors * FLOOR + ROOF };
    });
  });
  return { width, height, list: placed };
}

/** Qué ventanas están encendidas: exactamente `share` de `total`, repartidas siempre igual para la misma app. */
export function litWindows(id, total, share) {
  let h = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const order = Array.from({ length: total }, (_, i) => { h = (h * 1664525 + 1013904223) >>> 0; return [h, i]; }).sort((a, b) => a[0] - b[0]);
  return new Set(order.slice(0, Math.round(total * share)).map(([, i]) => i));
}

const box = (x, y, w, h) => `M${x.toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h${(-w).toFixed(1)}z`;

function tower(t, height, crane) {
  const top = height - t.h, front = t.w * 0.7, side = t.w - front, slant = side * 0.4;
  const perFloor = COLS + SIDE;
  const lit = litWindows(t.id, t.floors * perFloor, (t.readiness ?? 0) / 100);
  const paths = { dim: '', lit: '', litSide: '' };
  for (let f = 0; f < t.floors; f++) {
    const y = top + ROOF + f * FLOOR + 2;
    for (let c = 0; c < perFloor; c++) {
      const on = lit.has(f * perFloor + c);
      if (c < COLS) {
        const cw = front / COLS;
        paths[on ? 'lit' : 'dim'] += box(c * cw + cw * 0.22, y, cw * 0.56, FLOOR - 6);
      } else {
        const cw = side / SIDE, i = c - COLS, x = front + i * cw + cw * 0.25, dy = -((i + 0.5) / SIDE) * slant * (1 - f / t.floors);
        paths[on ? 'litSide' : 'dim'] += box(x, y + dy, cw * 0.5, FLOOR - 6);
      }
    }
  }
  const mast = front * 0.78;
  return svg('g', { class: `tw${t.back ? ' is-back' : ''}`, transform: `translate(${t.x.toFixed(1)} 0)` },
    crane ? svg('path', { class: 'tw-crane', d: `M${mast} ${top}V${top - 38}M${mast + 14} ${top - 30}H${mast - 40}M${mast} ${top - 38}L${mast - 38} ${top - 30}M${mast} ${top - 38}L${mast + 14} ${top - 30}M${mast - 30} ${top - 30}v12` }) : null,
    svg('path', { class: 'tw-side', d: `M${front} ${top}L${t.w} ${top - slant}V${height}H${front}z` }),
    svg('path', { class: 'tw-front', d: box(0, top, front, t.h) }),
    svg('path', { class: 'tw-dim', d: paths.dim }),
    paths.lit ? svg('path', { class: 'tw-lit', d: paths.lit }) : null,
    paths.litSide ? svg('path', { class: 'tw-lit-side', d: paths.litSide }) : null,
    crane ? svg('path', { class: 'tw-frame', d: box(0, top, front, 2.5) + box(0, top + ROOF + FLOOR - 3, front, 2.5) }) : null);
}

/** El nombre va a la izquierda de su torre; en las torres de la izquierda, hacia la derecha: nunca se sale de la pantalla. */
export function pinSide(x, w, width) {
  const edge = x + w * 0.35, pct = (v) => `${((v / width) * 100).toFixed(1)}%`;
  return edge < width * 0.45 ? `left:${pct(Math.max(x, 0))}` : `right:min(${pct(width - edge)}, max(0px, 100% - 12rem))`;
}

/** El teléfono se compone aparte: no es el escritorio encogido. */
const SIZES = [['phone', 360], ['desk', 760]];

/**
 * La escena, o solo el cielo si ninguna app tiene números. `nextId` = la app con lo siguiente por atender: lleva la grúa y su nombre, con enlace.
 */
export function skyline(projects, nextId) {
  const list = towers(projects);
  const next = list.find((t) => t.id === nextId);
  const label = txn(list.length, 'La ciudad del portafolio: {n} app.', 'La ciudad del portafolio: {n} apps.')
    + (next ? ` ${tx('Lo siguiente está en {app}.', { app: next.name })}` : '');
  return el('div', { class: `sky${list.length ? '' : ' is-empty'}` }, list.length ? SIZES.map(([size, width]) => {
    const { height, list: placed } = layout(list, width);
    const pin = next && placed.find((t) => t.id === next.id);
    return el('div', { class: `sky-city sky-${size}` },
      svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label }, placed.map((t) => tower(t, height, t === pin))),
      pin ? el('a', { class: 'sky-pin', href: `#/p/${encodeURIComponent(pin.id)}`,
        style: `${pinSide(pin.x, pin.w, width)};top:min(${(((height - pin.h * 0.62) / height) * 100).toFixed(1)}%, 100% - var(--s-10) - 1.5rem)` }, pin.name) : null);
  }) : null);
}

/** Cómo leer la escena. null si no hay torres. */
export const skylineNote = (projects) => (towers(projects).length
  ? el('p', { class: 'sky-note' }, tx('Cada torre es una app: la altura es su madurez y las ventanas encendidas, su readiness. La grúa marca dónde está lo siguiente.')) : null);
