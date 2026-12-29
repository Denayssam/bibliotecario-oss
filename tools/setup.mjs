// First setup of your own Bibliotecario (docs/INSTALL.md). Asks for what it does not get as a flag, then:
//   1. writes public/config.js, .firebaserc, wrangler.toml (its two vars) and the CSP of firebase.json for your Worker;
//   2. with --deploy, publishes the Firestore rules and the web (`firebase deploy`, needs the Firebase CLI and `firebase login`);
//   3. with --owner, adds you as the first owner (tools/members.mjs); the rest of the team is invited from the web.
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = (p) => path.join(ROOT, p);

/** Checks every value and returns them clean; throws a plain sentence when one is wrong. */
export function checkValues({ project, worker, tz, domain = '', owner = '', name = '' }) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project || '')) throw new Error('El id del proyecto de Firebase va en minúsculas, números y guiones (Firebase console, Project settings).');
  let api;
  try { api = new URL(worker); } catch { throw new Error('La dirección del Worker debe ser una URL completa, como https://bibliotecario.tu-cuenta.workers.dev'); }
  if (api.protocol !== 'https:' || api.pathname !== '/' || api.search) throw new Error('La dirección del Worker va con https:// y sin ruta.');
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { throw new Error(`"${tz}" no es una zona horaria (ejemplos: America/Mexico_City, Europe/Madrid, UTC).`); }
  const host = String(domain || '').trim().toLowerCase();
  if (host && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) throw new Error('El dominio va sin https:// ni ruta, como app.tu-equipo.com');
  if (owner && (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner) || !String(name).trim())) throw new Error('Para el primer dueño hacen falta su correo y su nombre (--owner y --name).');
  return { project, api: api.origin, tz, domain: host, owner: String(owner).toLowerCase(), name: String(name).trim() };
}

/** The new text of each file from its current text: only the values setup owns change. */
export function render(v, current) {
  const web = v.domain ? `https://${v.domain}` : `https://${v.project}.web.app`;
  const config = current.config
    .replace(/appHost: '[^']*'/, `appHost: '${v.domain}'`)
    .replace(/api: '[^']*'/, `api: '${v.api}'`)
    .replace(/timeZone: '[^']*'/, `timeZone: '${v.tz}'`);
  const wrangler = current.wrangler
    .replace(/^FIREBASE_PROJECT_ID = ".*"$/m, `FIREBASE_PROJECT_ID = "${v.project}"`)
    .replace(/^WEB_ORIGIN = ".*"$/m, `WEB_ORIGIN = "${web}"`);
  const fb = JSON.parse(current.firebase);
  for (const h of fb.hosting.headers.flatMap((x) => x.headers)) {
    if (h.key === 'Content-Security-Policy') h.value = h.value.replace(/connect-src [^;]*/, `connect-src 'self' https://*.googleapis.com ${v.api}`);
  }
  return { config, wrangler, firebase: `${JSON.stringify(fb, null, 2)}\n`, firebaserc: `${JSON.stringify({ projects: { default: v.project } }, null, 2)}\n` };
}

async function ask(rl, question, fallback = '') {
  if (!rl) return fallback;
  const a = (await rl.question(`${question}${fallback ? ` [${fallback}]` : ''}: `)).trim();
  return a || fallback;
}

async function main() {
  const { values: f } = parseArgs({ options: {
    project: { type: 'string' }, worker: { type: 'string' }, tz: { type: 'string' }, domain: { type: 'string' },
    owner: { type: 'string' }, name: { type: 'string' }, deploy: { type: 'boolean' }, yes: { type: 'boolean' },
  } });
  const rl = f.yes || !process.stdin.isTTY ? null : readline.createInterface({ input: process.stdin, output: process.stdout });
  const project = f.project || await ask(rl, 'Id de tu proyecto de Firebase');
  const worker = f.worker || await ask(rl, 'Dirección de tu Worker de Cloudflare (la da "Deploy to Cloudflare")');
  const tz = f.tz || await ask(rl, 'Zona horaria del equipo', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const domain = f.domain ?? await ask(rl, 'Dominio propio en Firebase Hosting (Enter si no tienes)');
  const owner = f.owner ?? await ask(rl, 'Tu correo, para ser el primer dueño (Enter para saltar)');
  const name = f.name ?? (owner ? await ask(rl, 'Tu nombre') : '');
  rl?.close();
  const v = checkValues({ project, worker, tz, domain, owner, name });

  const out = render(v, {
    config: fs.readFileSync(file('public/config.js'), 'utf8'), wrangler: fs.readFileSync(file('wrangler.toml'), 'utf8'), firebase: fs.readFileSync(file('firebase.json'), 'utf8'),
  });
  fs.writeFileSync(file('public/config.js'), out.config);
  fs.writeFileSync(file('wrangler.toml'), out.wrangler);
  fs.writeFileSync(file('firebase.json'), out.firebase);
  fs.writeFileSync(file('.firebaserc'), out.firebaserc);
  console.log('Listo: public/config.js, wrangler.toml, firebase.json y .firebaserc. Haz commit de los cuatro (no llevan secretos).');

  const run = (cmd, args) => execFileSync(process.platform === 'win32' ? `${cmd}.cmd` : cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (f.deploy) {
    run('firebase', ['deploy', '--only', 'firestore,hosting', '--project', v.project]);
    console.log(`Web publicada: https://${v.domain || `${v.project}.web.app`}`);
  } else console.log('Siguiente paso: npm run setup -- --deploy (o firebase deploy --only firestore,hosting).');
  if (v.owner) {
    run('node', ['tools/members.mjs', 'owner', v.owner, v.name]);
    console.log(`${v.name} ya puede entrar con Google (${v.owner}). Al resto del equipo lo invitas desde la web, en Equipo.`);
  }
  console.log('Si cambió el proyecto o el dominio, vuelve a desplegar el Worker para que tome wrangler.toml: npx wrangler@4 deploy');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => { console.error(`setup: ${err.message}`); process.exit(1); });
}
