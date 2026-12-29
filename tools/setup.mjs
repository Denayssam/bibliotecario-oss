// First setup of your own Bibliotecario (docs/INSTALL.md). Asks for what it does not get as a flag, then:
//   1. writes public/config.js, .firebaserc, wrangler.toml (its two vars), the CSP of firebase.json for your Worker and the
//      language of public/manifest.json (what a phone shows when the web is installed);
//   2. with --deploy, publishes the Firestore rules and the web (`firebase deploy`, needs the Firebase CLI and `firebase login`);
//   3. with --owner, adds you as the first owner (tools/members.mjs); the rest of the team is invited from the web.
// --writes on|off sets DOOR_WRITES in wrangler.toml: whether assistants may write through the MCP door. Without the flag the value
// already in wrangler.toml stays (a new install ships "off"), so running setup again never turns writes on or off by surprise.
// --backup r2|local: r2 uncomments the R2 bucket and the daily cron in wrangler.toml (the Worker's backup, worker/src/backup-r2.js);
// local comments them again (backups from your computer, npm run backup). Without the flag nothing changes there.
// --lang es|en sets the language of the web and of the MCP door (CONFIG.lang in public/config.js). Without the flag the value
// already there stays ('es' in a new install). This script speaks that language too.
//
//   npm run setup -- --project my-firebase-id --worker https://bibliotecario.me.workers.dev --tz America/Mexico_City \
//                    --owner me@example.com --name "Me" --deploy
// Nothing here is secret: commit the files it writes. Run it again any time to change a value.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { tx } from '../public/i18n.js';
import { loadLang } from '../public/i18n-load.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = (p) => path.join(ROOT, p);

/** Checks every value and returns them clean; throws a plain sentence when one is wrong. */
export function checkValues({ project, worker, tz, domain = '', owner = '', name = '', writes, backup, lang }) {
  const l = lang == null || lang === '' ? null : String(lang).trim().toLowerCase();
  if (l != null && l !== 'es' && l !== 'en') throw new Error(tx('--lang va con es (español) o en (inglés).'));
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project || '')) throw new Error(tx('El id del proyecto de Firebase va en minúsculas, números y guiones (Firebase console, Project settings).'));
  let api;
  try { api = new URL(worker); } catch { throw new Error(tx('La dirección del Worker debe ser una URL completa, como https://bibliotecario.tu-cuenta.workers.dev')); }
  if (api.protocol !== 'https:' || api.pathname !== '/' || api.search) throw new Error(tx('La dirección del Worker va con https:// y sin ruta.'));
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { throw new Error(tx('"{tz}" no es una zona horaria (ejemplos: America/Mexico_City, Europe/Madrid, UTC).', { tz })); }
  const host = String(domain || '').trim().toLowerCase();
  if (host && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) throw new Error(tx('El dominio va sin https:// ni ruta, como app.tu-equipo.com'));
  if (owner && (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner) || !String(name).trim())) throw new Error(tx('Para el primer dueño hacen falta su correo y su nombre (--owner y --name).'));
  const w = writes == null ? null : String(writes).trim().toLowerCase();
  if (w != null && w !== 'on' && w !== 'off') throw new Error(tx('--writes va con on u off (si los asistentes pueden escribir por la puerta MCP).'));
  const b = backup == null ? null : String(backup).trim().toLowerCase();
  if (b != null && b !== 'r2' && b !== 'local') throw new Error(tx('--backup va con r2 (respaldo diario del Worker en Cloudflare R2) o local (desde tu computadora).'));
  return { project, api: api.origin, tz, domain: host, owner: String(owner).toLowerCase(), name: String(name).trim(), writes: w, backup: b, lang: l };
}

/** The language a config.js already has ('es' when it says nothing). */
export const langOf = (config) => (/^\s*lang: 'en'/m.test(config) ? 'en' : 'es');

/** What the installed web (public/manifest.json) says, per language; the shortcuts by their URL. */
export const MANIFEST_TEXT = {
  es: { description: 'Las apps del equipo, sus tareas y sus fallos, un resumen ejecutivo y decisiones de un toque.', shortcuts: { '/#/resumen': 'Resumen', '/#/tareas': 'Tareas' } },
  en: { description: "The team's apps, their tasks and bugs, an executive summary and one-tap decisions.", shortcuts: { '/#/resumen': 'Summary', '/#/tareas': 'Tasks' } },
};

/** public/manifest.json in the language of config.js: lang, description and the shortcuts' names; the rest stays. */
export function manifestFor(l, current) {
  const m = JSON.parse(current);
  const t = MANIFEST_TEXT[l === 'en' ? 'en' : 'es'];
  m.lang = l === 'en' ? 'en' : 'es';
  m.description = t.description;
  for (const s of m.shortcuts || []) if (t.shortcuts[s.url]) s.name = t.shortcuts[s.url];
  return `${JSON.stringify(m, null, 2)}\n`;
}

/** The new text of each file from its current text: only the values setup owns change. */
export function render(v, current) {
  const web = v.domain ? `https://${v.domain}` : `https://${v.project}.web.app`;
  const config = current.config
    .replace(/appHost: '[^']*'/, `appHost: '${v.domain}'`)
    .replace(/api: '[^']*'/, `api: '${v.api}'`)
    .replace(/timeZone: '[^']*'/, `timeZone: '${v.tz}'`);
  const withLang = !v.lang ? config : /^\s*lang: '[^']*'/m.test(config) ? config.replace(/^(\s*)lang: '[^']*'/m, `$1lang: '${v.lang}'`)
    : config.replace(/^(\s*)(vaultRepo: '[^']*',?)$/m, `$1$2\n$1lang: '${v.lang}',`);
  let wrangler = current.wrangler
    .replace(/^FIREBASE_PROJECT_ID = ".*"$/m, `FIREBASE_PROJECT_ID = "${v.project}"`)
    .replace(/^WEB_ORIGIN = ".*"$/m, `WEB_ORIGIN = "${web}"`);
  if (!/^DOOR_WRITES = /m.test(wrangler)) wrangler = wrangler.replace(/^(WEB_ORIGIN = .*)$/m, `$1\nDOOR_WRITES = "${v.writes || 'off'}"`);
  else if (v.writes) wrangler = wrangler.replace(/^DOOR_WRITES = ".*"$/m, `DOOR_WRITES = "${v.writes}"`);
  if (v.backup) wrangler = toggleBackup(wrangler, v.backup === 'r2');
  const fb = JSON.parse(current.firebase);
  for (const h of fb.hosting.headers.flatMap((x) => x.headers)) {
    if (h.key === 'Content-Security-Policy') h.value = h.value.replace(/connect-src [^;]*/, `connect-src 'self' https://*.googleapis.com ${v.api}`);
  }
  const manifest = current.manifest == null ? undefined : manifestFor(langOf(withLang), current.manifest);
  return { config: withLang, wrangler, firebase: `${JSON.stringify(fb, null, 2)}\n`, firebaserc: `${JSON.stringify({ projects: { default: v.project } }, null, 2)}\n`, manifest };
}

/** Comments (off) or uncomments (on) the lines between `# backup-r2:start` and `# backup-r2:end`. Throws if the block is missing. */
export function toggleBackup(text, on) {
  const lines = text.split('\n');
  const a = lines.findIndex((l) => l.trim() === '# backup-r2:start');
  const b = lines.findIndex((l) => l.trim() === '# backup-r2:end');
  if (a < 0 || b < a) throw new Error(tx('wrangler.toml no tiene el bloque "# backup-r2:start … # backup-r2:end": cópialo de la edición pública.'));
  for (let i = a + 1; i < b; i += 1) {
    const bare = lines[i].replace(/^#\s?/, '');
    lines[i] = on ? bare : (bare ? `# ${bare}` : '#');
  }
  return lines.join('\n');
}

async function ask(rl, question, fallback = '') {
  if (!rl) return fallback;
  const a = (await rl.question(`${question}${fallback ? ` [${fallback}]` : ''}: `)).trim();
  return a || fallback;
}

async function main() {
  const { values: f } = parseArgs({ options: {
    project: { type: 'string' }, worker: { type: 'string' }, tz: { type: 'string' }, domain: { type: 'string' },
    owner: { type: 'string' }, name: { type: 'string' }, writes: { type: 'string' }, backup: { type: 'string' }, lang: { type: 'string' }, deploy: { type: 'boolean' }, yes: { type: 'boolean' },
  } });
  const rl = f.yes || !process.stdin.isTTY ? null : readline.createInterface({ input: process.stdin, output: process.stdout });
  const lang = f.lang || await ask(rl, 'Idioma / Language (es | en)', langOf(fs.readFileSync(file('public/config.js'), 'utf8')));
  await loadLang(['es', 'en'].includes(String(lang).trim().toLowerCase()) ? String(lang).trim().toLowerCase() : 'es'); // the rest speaks it
  const project = f.project || await ask(rl, tx('Id de tu proyecto de Firebase'));
  const worker = f.worker || await ask(rl, tx('Dirección de tu Worker de Cloudflare (la da "Deploy to Cloudflare")'));
  const tz = f.tz || await ask(rl, tx('Zona horaria del equipo'), Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const domain = f.domain ?? await ask(rl, tx('Dominio propio en Firebase Hosting (Enter si no tienes)'));
  const owner = f.owner ?? await ask(rl, tx('Tu correo, para ser el primer dueño (Enter para saltar)'));
  const name = f.name ?? (owner ? await ask(rl, tx('Tu nombre')) : '');
  rl?.close();
  const v = checkValues({ project, worker, tz, domain, owner, name, writes: f.writes, backup: f.backup, lang });

  const out = render(v, {
    config: fs.readFileSync(file('public/config.js'), 'utf8'), wrangler: fs.readFileSync(file('wrangler.toml'), 'utf8'), firebase: fs.readFileSync(file('firebase.json'), 'utf8'),
    manifest: fs.readFileSync(file('public/manifest.json'), 'utf8'),
  });
  fs.writeFileSync(file('public/config.js'), out.config);
  fs.writeFileSync(file('wrangler.toml'), out.wrangler);
  fs.writeFileSync(file('firebase.json'), out.firebase);
  fs.writeFileSync(file('.firebaserc'), out.firebaserc);
  fs.writeFileSync(file('public/manifest.json'), out.manifest);
  console.log(tx('Listo: public/config.js, public/manifest.json, wrangler.toml, firebase.json y .firebaserc. Haz commit de los cinco (no llevan secretos).'));

  const run = (cmd, args) => execFileSync(process.platform === 'win32' ? `${cmd}.cmd` : cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (f.deploy) {
    run('firebase', ['deploy', '--only', 'firestore,hosting', '--project', v.project]);
    console.log(tx('Web publicada: {url}', { url: `https://${v.domain || `${v.project}.web.app`}` }));
  } else console.log(tx('Siguiente paso: npm run setup -- --deploy (o firebase deploy --only firestore,hosting).'));
  if (v.owner) {
    run('node', ['tools/members.mjs', 'owner', v.owner, v.name]);
    console.log(tx('{name} ya puede entrar con Google ({email}). Al resto del equipo lo invitas desde la web, en Equipo.', { name: v.name, email: v.owner }));
  }
  const door = out.wrangler.match(/^DOOR_WRITES = "(.*)"$/m)?.[1];
  console.log(door === 'on' ? tx('Puerta MCP: los asistentes pueden escribir (las reglas de Firestore deciden cada escritura).') : tx('Puerta MCP: solo lectura. Para que los asistentes escriban: npm run setup -- --writes on'));
  if (/^\[\[r2_buckets\]\]/m.test(out.wrangler)) console.log(tx('Respaldo en R2: activo en wrangler.toml. Falta, una vez: npx wrangler@4 r2 bucket create bibliotecario-backups y npx wrangler@4 secret put FIREBASE_SERVICE_ACCOUNT (docs/INSTALL.md).'));
  console.log(tx('Idioma: {lang}. Si cambió el proyecto, el dominio, el idioma, --writes o --backup, vuelve a desplegar la web y el Worker: npm run deploy:web y npx wrangler@4 deploy', { lang: langOf(out.config) === 'en' ? 'English' : 'español' }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => { console.error(`setup: ${err.message}`); process.exit(1); });
}
