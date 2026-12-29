import { tx } from './i18n.js';
// Links of a published app (web, App Store, Google Play), built ONLY from the vault note Proyectos/<App>.md:
// `url` (https), `app_store` (id…) and `google_play` (package). Nothing is guessed: a missing or malformed field = no link.
// Pure (no DOM): used by the ficha (app.js), Accesos (control.js) and the tests.

const STORE_ID = /^(?:id)?(\d{6,12})$/i;
const PACKAGE = /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/i;

function webUrl(u) {
  const s = String(u || '').trim();
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' ? s : null;
  } catch { return null; }
}

/** [{kind: 'web'|'ios'|'android', label, url}] in that order; [] when the project has none. */
export function appLinks(p) {
  const v = p?.vault || {};
  const out = [];
  const web = webUrl(v.url);
  if (web) out.push({ kind: 'web', label: tx('Sitio web'), url: web });
  const ios = STORE_ID.exec(String(v.app_store || '').trim());
  if (ios) out.push({ kind: 'ios', label: 'App Store', url: `https://apps.apple.com/app/id${ios[1]}` });
  const android = String(v.google_play || '').trim();
  if (PACKAGE.test(android)) out.push({ kind: 'android', label: 'Google Play', url: `https://play.google.com/store/apps/details?id=${android}` });
  return out;
}

/** La app cuyo sitio (campo `url` de su nota) es el de esta dirección; null si ninguna o más de una. */
export function appAt(projects, address) {
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return null; } };
  const h = host(address);
  const hits = h ? (projects || []).filter((p) => host(p.vault?.url) === h) : [];
  return hits.length === 1 ? hits[0] : null;
}

/** Projects with at least one link, sorted by name: what "Mis apps" in Accesos shows. */
export function appsWithLinks(projects) {
  return (projects || [])
    .map((p) => ({ id: p.id, name: p.name || p.id, links: appLinks(p) }))
    .filter((a) => a.links.length)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/**
 * Madurez técnica: which projects carry the calibrated number (`madurez_tecnica` in their vault note, written by the sync
 * as provenance.maturity.source = 'Proyectos/<App>.md') and which still show only the CSV value.
 */
export function maturityCalibration(projects) {
  const calibrated = [], uncalibrated = [];
  for (const p of projects || []) {
    const src = String(p?.provenance?.maturity?.source || '');
    if (src.startsWith('Proyectos/') && p?.metrics?.maturity != null) calibrated.push(p.name || p.id);
    else if (p?.vault && p?.context?.maturity_score != null) uncalibrated.push(p.name || p.id); // only apps with a vault note
  }
  return { calibrated, uncalibrated };
}


const DRIVE_HOSTS = new Set(['drive.google.com', 'docs.google.com']);
const MAX_TEXT = 300;

function oneLine(v) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s && s !== '""' ? s.slice(0, MAX_TEXT) : null;
}

function httpsOn(u, hosts) {
  const s = oneLine(u);
  if (!s) return null;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' && hosts(parsed.hostname) ? s : null;
  } catch { return null; }
}

/** Fields of the note this block reads, in the order the ficha and get_app show them. */
export const WHERE_FIELDS = ['repo', 'local', 'drive', 'produccion', 'url'];

/** A git remote (https or git@) as the repo's web address on GitHub; null for anything else. */
function remoteOnGithub(remote) {
  const m = String(remote || '').trim().match(/^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/);
  return m ? `https://github.com/${m[1]}` : null;
}

/** Where the inventory says the project is published (Firebase), with the inventory's date; null when it says nothing. */
function inventoryLine(inv) {
  if (!inv) return null;
  const sites = oneLine(inv.hosting_sites);
  const project = oneLine(inv.firebase_project);
  if (!sites && !project) return null;
  const where = sites ? `Firebase Hosting ${sites}${project ? ` (proyecto ${project})` : ''}` : `Firebase, proyecto ${project}`;
  return `${where}, según el inventario${inv.snapshot_date ? ` del ${inv.snapshot_date}` : ''}`;
}

export function whereItLives(p) {
  const v = p?.vault || {};
  const pick = (...pairs) => { for (const [value, from] of pairs) if (value) return { value, from }; return { value: null, from: null }; };
  const repo = pick([httpsOn(v.repo, (h) => h === 'github.com'), 'nota'], [remoteOnGithub(p?.git?.remote), 'git']);
  const local = pick([oneLine(v.local), 'nota'], [oneLine(p?.git?.folder), 'git']);
  const drive = pick([httpsOn(v.drive, (h) => DRIVE_HOSTS.has(h)), 'nota']);
  const production = pick([oneLine(v.produccion), 'nota'], [inventoryLine(p?.inventory), 'inventario']);
  const out = {
    repo: repo.value, local: local.value, drive: drive.value, production: production.value, site: webUrl(v.url),
    from: { repo: repo.from, local: local.from, drive: drive.from, produccion: production.from },
  };
  const filled = { repo: out.repo, local: out.local, drive: out.drive, produccion: out.production };
  out.missing = WHERE_FIELDS.filter((k) => k in filled && !filled[k]);
  return out;
}

/** The block as text for a Claude (get_app): one line per field, where it came from, and what is missing said plainly. */
export function whereLines(p, note = null, tag = () => '') {
  const w = whereItLives(p);
  const field = (k) => (note ? `campo \`${k}:\` de Proyectos/${note}.md` : `esta app no tiene nota en Proyectos/; su campo sería \`${k}:\``);
  const lack = (k, what) => `- ${what}: no se sabe (${field(k)}). No lo adivines ni lo busques por nombre: pregúntale a la persona.`;
  const fromGit = (k) => (w.from[k] === 'git' ? ' (lo encontró el sync en la PC; no está en la nota)' : '');
  // `tag(from)` = the origin mark get_app adds after a known value ('nota', 'git' or 'inventario').
  const mark = (from) => (from && tag(from) ? ` ${tag(from)}` : '');
  return [
    `Dónde vive${note ? ` (de Proyectos/${note}.md y de lo que el sync encontró en la PC)` : ' (sin nota en Proyectos/; lo que el sync encontró en la PC)'}:`,
    w.repo ? `- Repo: ${w.repo}${fromGit('repo')}${mark(w.from.repo)}` : lack('repo', 'Repo en GitHub'),
    w.local ? `- Carpeta local: ${w.local}${fromGit('local')}${mark(w.from.local)}` : lack('local', 'Carpeta local'),
    w.drive ? `- Carpeta de Drive (documentos y notas de reunión): ${w.drive}${mark(w.from.drive)}` : lack('drive', 'Carpeta de Drive'),
    w.production ? `- En producción: ${w.production}${mark(w.from.produccion)}` : `- En producción: no se sabe (${field('produccion')}). No lo adivines: mira el Detalle y la bitácora; si despliegas, actualiza \`produccion:\` en la nota de la bóveda (o deja una nota con add_note).`,
    w.site && `- Sitio: ${w.site}${mark('nota')}`,
  ].filter(Boolean);
}
