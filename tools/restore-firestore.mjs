// Vuelve a crear en Firestore lo que está en un respaldo y hoy no existe. Nunca pisa ni borra documentos.
//   npm run restore -- <archivo.json.gz>                      dice qué falta, no escribe
//   npm run restore -- <archivo.json.gz> --only notes,tasks   solo esas colecciones
//   npm run restore -- <archivo.json.gz> --only notes --write escribe en producción
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import { openFirestore } from './firestore-admin.mjs';
import { missingDocs, restoreDocs } from './firestore-dump.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, write: { type: 'boolean' } } });
if (!positionals[0]) { console.error('Falta el archivo del respaldo.'); process.exit(1); }
const backup = JSON.parse(gunzipSync(fs.readFileSync(positionals[0])));
const { db, projectId } = await openFirestore();
if (backup.project !== projectId) { console.error(`El respaldo es de ${backup.project} y la conexión es a ${projectId}.`); process.exit(1); }
const only = values.only?.split(',');
const docs = Object.fromEntries(Object.entries(backup.docs).filter(([p]) => !only || only.includes(p.split('/')[0])));
const missing = await missingDocs(db, docs);
console.log(`Respaldo del ${backup.taken_at}: ${Object.keys(docs).length} documentos, ${missing.length} no existen hoy.`);
for (const p of missing) console.log(`  ${p}`);
if (!values.write) console.log('Ensayo: no se escribió nada (para escribir, --write). Ojo: algo borrado a propósito también sale aquí.');
else { await restoreDocs(db, docs, missing); console.log(`Restaurados: ${missing.length}.`); }
