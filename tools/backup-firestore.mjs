// Respaldo completo de Firestore (todas las colecciones y los comentarios) en un JSON comprimido. Solo lee.
// Corre cada noche (nightly-sync.ps1) y a mano antes de un cambio del sync: npm run backup. Volver: npm run restore -- <archivo>.
// Dónde queda y cuántos se guardan: backup-files.mjs.
import { openFirestore } from './firestore-admin.mjs';
import { dumpAll } from './firestore-dump.mjs';
import { saveBackup } from './backup-files.mjs';

const { db, projectId } = await openFirestore();
const docs = await dumpAll(db);
if (!Object.keys(docs).length) throw new Error('Firestore respondió vacío: no se guarda un respaldo vacío.');
saveBackup('completo', 'json', JSON.stringify({ project: projectId, taken_at: new Date().toISOString(), docs }));
const count = {};
for (const p of Object.keys(docs)) { const c = p.split('/').at(-2); count[c] = (count[c] || 0) + 1; }
console.log(Object.entries(count).map(([c, n]) => `${c} ${n}`).join(' · '));
