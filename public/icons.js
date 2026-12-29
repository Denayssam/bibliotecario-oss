// One consistent icon set in the spirit of SF Symbols: 24px grid, ~1.7 stroke (set in styles.css),
// round caps and joins, rounded corners. Icons are decorative: the text next to them carries the meaning (aria-hidden).
import { svg } from './ui.js';

/** Rounded rectangle as a path, so every shape keeps the same soft corners. */
const rrect = (x, y, w, h, r) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1-${r}-${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}z`;
/** Circle as a path (two arcs). */
const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0-${2 * r} 0z`;
/** A filled part (rendered with class "fill"). */
const filled = (d) => ({ d, fill: true });

const BOOKMARK = 'M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.1a.5.5 0 0 1-.8.4L12 16.4l-5.7 4.1a.5.5 0 0 1-.8-.4V5A1.5 1.5 0 0 1 7 3.5z';

const PATHS = {
  home: ['M3.5 10.8 12 4l8.5 6.8', 'M5.8 9.2V19a1 1 0 0 0 1 1h3.4v-5a1 1 0 0 1 1-1h1.6a1 1 0 0 1 1 1v5h3.4a1 1 0 0 0 1-1V9.2'],
  grid: [rrect(4, 4, 6.5, 6.5, 1.6), rrect(13.5, 4, 6.5, 6.5, 1.6), rrect(4, 13.5, 6.5, 6.5, 1.6), rrect(13.5, 13.5, 6.5, 6.5, 1.6)],
  sparkles: [
    'M10 3.5c.6 3.6 2.4 5.4 6 6-3.6.6-5.4 2.4-6 6-.6-3.6-2.4-5.4-6-6 3.6-.6 5.4-2.4 6-6z',
    'M18 14c.3 1.8 1.2 2.7 3 3-1.8.3-2.7 1.2-3 3-.3-1.8-1.2-2.7-3-3 1.8-.3 2.7-1.2 3-3z',
    'M18 3.5c.2 1 .7 1.5 1.7 1.7-1 .2-1.5.7-1.7 1.7-.2-1-.7-1.5-1.7-1.7 1-.2 1.5-.7 1.7-1.7z',
  ],
  note: ['M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M14 3v3.5A1.5 1.5 0 0 0 15.5 8H19', 'M8.5 12.5h7', 'M8.5 16h5'],
  tag: ['M3.5 5.5v5.1a2 2 0 0 0 .6 1.4l8 8a2 2 0 0 0 2.8 0l5.1-5.1a2 2 0 0 0 0-2.8l-8-8a2 2 0 0 0-1.4-.6H5.5a2 2 0 0 0-2 2z', circle(8, 8, 1.2)],
  chart: ['M4 4v14a2 2 0 0 0 2 2h14', 'M7.5 15l3.5-4 3 2.5 5.5-6.5', 'M16 7h3.5v3.5'],
  search: [circle(10.5, 10.5, 6.5), 'M15.3 15.3 20 20'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  target: [circle(12, 12, 8.5), circle(12, 12, 4.5), filled(circle(12, 12, 1.2))],
  branch: [circle(6.5, 5.5, 2), circle(6.5, 18.5, 2), circle(17.5, 7.5, 2), 'M6.5 7.5v9', 'M17.5 9.5c0 3.5-2 5-5.5 5.2-3 .2-5.2.8-5.5 1.8'],
  clock: [circle(12, 12, 8.5), 'M12 7.5V12l3 2'],
  bolt: ['M13.2 3 5.6 13a.6.6 0 0 0 .5 1H11l-1 7 7.6-10a.6.6 0 0 0-.5-1H13z'],
  inbox: [
    'M6.6 5h10.8a1.5 1.5 0 0 1 1.4 1l1.2 6.5v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5L5.2 6a1.5 1.5 0 0 1 1.4-1z',
    'M4 13.5h4.2a1 1 0 0 1 .9.6l.6 1.3a1 1 0 0 0 .9.6h2.8a1 1 0 0 0 .9-.6l.6-1.3a1 1 0 0 1 .9-.6H20',
  ],
  mic: [rrect(9, 3, 6, 11.5, 3), 'M5.5 11a6.5 6.5 0 0 0 13 0', 'M12 17.5V21', 'M9 21h6'],
  stop: [filled(rrect(6.5, 6.5, 11, 11, 2.5))],
  play: [filled('M8 5.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4L9.2 5.1A.8.8 0 0 0 8 5.8z')],
  pause: [filled(rrect(6.5, 5, 3.8, 14, 1.3)), filled(rrect(13.7, 5, 3.8, 14, 1.3))],
  arrow: ['M5 12h14', 'M13.5 6.5 19 12l-5.5 5.5'],
  plus: ['M12 5v14', 'M5 12h14'],
  close: ['M6.5 6.5l11 11', 'M17.5 6.5l-11 11'],
  info: ['M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17z', 'M12 11v5.5', { d: 'M10.9 7.8a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0-2.2 0', fill: true }],
  more: [{ d: 'M4.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', fill: true }, { d: 'M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', fill: true }, { d: 'M16.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', fill: true }],
  calendar: [rrect(3.5, 5, 17, 15.5, 2.5), 'M3.5 10h17', 'M8 3v4', 'M16 3v4'],
  alert: ['M10.3 4.2 2.9 17.5a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z', 'M12 9.5v4', 'M12 17h.01'],
  globe: [circle(12, 12, 8.5), 'M3.5 12h17', 'M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5S9.7 5.9 12 3.5z'],
  megaphone: ['M4 10v4a1 1 0 0 0 1 1h2l8 4.5V4.5L7 9H5a1 1 0 0 0-1 1z', 'M18.5 9.5a3.5 3.5 0 0 1 0 5', 'M7.5 15l1.2 4.5h2.3L10 15'],
  control: ['M4.5 17.5A8.5 8.5 0 1 1 19.5 17.5', 'M12 13.5l3.5-4', circle(12, 13.5, 1.4), 'M12 5v1.5', 'M6.7 7.7l1 1', 'M17.3 7.7l-1 1'],
  news: [
    'M19 20H6.5A2.5 2.5 0 0 1 4 17.5V5.5A1.5 1.5 0 0 1 5.5 4h10.5a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 0 3 0V9h-3',
    rrect(7, 7.5, 7, 4, 0.8), 'M7 14.5h7', 'M7 17h5',
  ],
  bell: ['M12 3.5a5.5 5.5 0 0 0-5.5 5.5v4.2L5 15.8a.8.8 0 0 0 .7 1.2h12.6a.8.8 0 0 0 .7-1.2l-1.5-2.6V9A5.5 5.5 0 0 0 12 3.5z', 'M9.8 19.5a2.4 2.4 0 0 0 4.4 0'],
  music: ['M9 18V6l10-2.5V16', 'M9 9.5l10-2.5', circle(6.5, 18, 2.5), circle(16.5, 16, 2.5)],
  coin: [circle(12, 12, 8.5), 'M9.5 8v8', 'M9.5 8h3.3a2 2 0 0 1 0 4H9.5', 'M9.5 12h3.8a2 2 0 0 1 0 4H9.5', 'M11 6v2', 'M11 16v2'],
  server: [rrect(4, 4, 16, 6.5, 2), rrect(4, 13.5, 16, 6.5, 2), 'M7.5 7.25h.01', 'M7.5 16.75h.01', 'M11 7.25h5.5', 'M11 16.75h5.5'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2'],
  bookmark: [BOOKMARK],
  'bookmark-fill': [filled(BOOKMARK)],
  'heart-pulse': [
    'M12 20c-4.5-3-8.5-6.3-8.5-10.3A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8.5 2.7c0 4-4 7.3-8.5 10.3z',
    'M3.5 12.5H7l1.5-2.5 2.5 5 1.8-3h7.7',
  ],
  shield: ['M12 3.5 5 6v5.5c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6z'],
  cloud: ['M7 18.5a4 4 0 0 1-.6-8 5.5 5.5 0 0 1 10.6-1.2 4.6 4.6 0 0 1 .3 9.2z'],
};

export function icon(name, cls = '') {
  return svg('svg', { class: `icon ${cls}`.trim(), viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
    (PATHS[name] || PATHS.note).map((p) => (typeof p === 'string'
      ? svg('path', { d: p })
      : svg('path', { d: p.d, class: p.fill ? 'fill' : null }))));
}
