// Respaldo de la base de Cloudflare (D1) en SQL comprimido. Solo lee. Corre con npm run backup. Antes de guardarlo lo carga en
// una base vacía: si no se podría restaurar, falla.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { saveBackup } from './backup-files.mjs';
import { rehearse, TABLES, wranglerD1 } from './d1-dump.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblio-d1-'));
let dump;
try {
  const file = path.join(tmp, 'd1.sql');
  wranglerD1('export', 'bibliotecario', '--remote', '--no-schema', ...TABLES.flatMap((t) => ['--table', t]), '--output', file);
  dump = fs.readFileSync(file, 'utf8');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

const rows = rehearse(dump);
if (!Object.values(rows).some(Boolean)) throw new Error('D1 respondió vacío: no se guarda un respaldo vacío.');
saveBackup('d1', 'sql', dump);
console.log(Object.entries(rows).map(([t, n]) => `${t} ${n}`).join(' · '));
