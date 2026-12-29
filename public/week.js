// #/semana[/<día>]: el tablero semanal, una fila por app. Las cuentas viven en week-rules.js.
import { el, fill, tag, pageHead, panelHead, emptyState, skeleton, today, dataTable } from './ui.js';
import { loadTasks } from './tasks.js';
import { loadNotes } from './notes.js';
import { loadPrs } from './prs.js';
import { softFail } from './error-report.js';
import { v2View, enterView, statRow } from './home-v2.js';
import { weekByApp, weekOf, WEEKS_BACK } from './week-rules.js';
import { tx, txn } from './i18n.js';

const HEADS = ['App', tx('Tareas'), tx('Fallos'), 'PR', 'Commits', 'Readiness'];
const zero = () => el('span', { class: 'muted' }, '—');
/** "3 hechas · 1 nueva", sin los ceros; una raya si no hay nada. */
const parts = (...pairs) => {
  const on = pairs.filter(([n]) => n);
  return on.length ? el('span', {}, on.map(([n, one, many]) => txn(n, `{n} ${one}`, `{n} ${many}`)).join(' · ')) : zero();
};

function appRow(r) {
  return el('tr', {},
    el('td', {}, el('a', { href: r.href }, r.name)),
    el('td', {}, parts([r.done, 'hecha', 'hechas'], [r.created, 'nueva', 'nuevas'], [r.pending, 'pendiente hoy', 'pendientes hoy'])),
    el('td', {}, el('span', {}, r.blocking ? [tag(txn(r.blocking, '{n} bloquea', '{n} bloquean'), 'alert'), ' '] : null,
      parts([r.bugsFixed, 'arreglado', 'arreglados'], [r.bugsNew, 'nuevo', 'nuevos'], [r.bugsOpen, 'abierto hoy', 'abiertos hoy']))),
    el('td', {}, parts([r.merged, 'mezclado', 'mezclados'], [r.prsOpen, 'abierto hoy', 'abiertos hoy'])),
    el('td', { class: 'num' }, r.commits || zero()),
    el('td', { class: 'num' }, r.readiness === null ? zero() : `${r.readiness}${r.change ? ` (${r.change > 0 ? '+' : ''}${r.change})` : ''}`));
}

export async function renderWeek(view, ctx, day = '') {
  v2View(view, 'v2-page');
  fill(view, pageHead(tx('Semana por app')), skeleton({ blocks: 2, lines: 4 }));
  const week = weekOf(day, today());
  const [tasks, notes, prs] = await Promise.all([
    loadTasks(ctx.db).catch(softFail([], tx('las tareas'))), loadNotes(ctx.db).catch(softFail([], tx('los fallos'))), loadPrs(ctx.db),
  ]);
  const { rows, quiet } = weekByApp({ projects: ctx.projects, tasks, notes, prs }, week);
  const sum = (key) => [...rows, ...quiet].reduce((s, r) => s + r[key], 0);
  const some = (key, one, many) => txn(sum(key), `{n} ${one}`, `{n} ${many}`);
  const stat = (label, key, sub, tone = '') => ({ label: tx(label), count: { n: sum(key), fmt: 'int' }, text: String(sum(key)), sub: tx(sub), tone });
  const move = (to, label) => (to ? el('a', { class: 'chip', href: `#/semana/${to}` }, label) : null);
  fill(view,
    pageHead(tx('Semana por app'), `${tx('Del {from} al {to}', { from: week.from, to: week.to })}${week.current ? tx(' · esta semana') : ''}`, move(week.prev, tx('‹ Anterior')), move(week.next, tx('Siguiente ›'))),
    statRow([
      stat('Tareas hechas', 'done', some('created', 'nueva', 'nuevas'), 'hv-accent'), stat('Fallos arreglados', 'bugsFixed', some('bugsNew', 'nuevo', 'nuevos'), 'hv-ok'),
      stat('PR mezclados', 'merged', some('prsOpen', 'abierto hoy', 'abiertos hoy')), stat('Fallos que bloquean', 'blocking', 'abiertos hoy', sum('blocking') ? 'hv-alert' : ''),
    ]),
    el('section', { class: 'panel panel-wide' }, panelHead(tx('Qué se movió'), 'grid'),
      rows.length
        ? el('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': tx('Tabla (se desliza a los lados)') }, dataTable(HEADS, rows.map(appRow)))
        : emptyState('clock', tx('Nada todavía'), tx('Ninguna app se movió esta semana.')),
      quiet.length ? el('p', { class: 'muted small' }, tx('Sin movimiento: {apps}.', { apps: quiet.map((r) => r.name).join(', ') })) : null,
          el('p', { class: 'source' }, tx('De lunes a domingo, en la zona horaria del equipo; hasta {n} semanas atrás. Primero las apps con fallos que bloquean y después las que más se movieron. "Hoy" es el estado actual, no el de esa semana. ', { n: WEEKS_BACK }),
        tx('Un fallo cuenta como arreglado en la fecha de su último cambio. Fuentes: tareas y fallos de Bibliotecario, PR de GitHub (cada 30 minutos), commits y readiness del sync.'))));
  enterView(view, { key: 'semana', selector: '.hv-stat, .panel', max: 6 });
}
