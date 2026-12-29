// Vuelve a crear en D1 las filas de un respaldo que hoy no existen. Nunca pisa ni borra.
//   npm run restore:d1 -- <archivo.sql.gz>           compara filas por tabla, no escribe
//   npm run restore:d1 -- <archivo.sql.gz> --write   escribe en producción (base nueva: antes, worker/schema.sql)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import { insertsOnly, liveCounts, rehearse, wranglerD1 } from './d1-dump.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { write: { type: 'boolean' } } });
if (!positionals[0]) { console.error('Falta el archivo del respaldo.'); process.exit(1); }
const dump = gunzipSync(fs.readFileSync(positionals[0])).toString('utf8');
const saved = rehearse(dump);
const live = liveCounts();
for (const [t, n] of Object.entries(saved)) console.log(`${t}: ${n} en el respaldo, ${live[t]} hoy`);
if (!values.write) console.log('Ensayo: no se escribió nada (para escribir, --write). Ojo: lo borrado a propósito también volvería.');
else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblio-d1-'));
  try {
    const file = path.join(tmp, 'restore.sql');
    fs.writeFileSync(file, insertsOnly(dump));
    wranglerD1('execute', 'bibliotecario', '--remote', '--yes', '--file', file);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const after = liveCounts();
  console.log(`Filas que volvieron: ${Object.keys(saved).reduce((s, t) => s + after[t] - live[t], 0)}.`);
}
