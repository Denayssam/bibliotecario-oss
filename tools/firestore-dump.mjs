// Firestore entero ↔ JSON, sin perder tipos: lo usan backup-firestore.mjs y restore-firestore.mjs (probado de ida y vuelta en tests/backup.test.mjs).
import { Timestamp } from '@google-cloud/firestore';

const encode = (v) => {
  if (v instanceof Timestamp) return { $timestamp: [v.seconds, v.nanoseconds] };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') {
    // Un tipo que no sabríamos devolver igual (Bytes, GeoPoint, referencia) debe fallar al respaldar, no al restaurar.
    if (Object.getPrototypeOf(v) !== Object.prototype) throw new Error(`Tipo de Firestore sin respaldo: ${v.constructor?.name}`);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  }
  return v;
};
const decode = (v) => {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') return v.$timestamp ? new Timestamp(...v.$timestamp) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
  return v;
};

/** { 'notes/abc': {campos}, 'notes/abc/comments/x': {…} }: todas las colecciones, los comentarios y lo que cuelga de cada espacio (spaces/{id}). */
export async function dumpAll(db) {
  const docs = {};
  const read = async (query) => { for (const d of (await query.get()).docs) docs[d.ref.path] = encode(d.data()); };
  for (const col of await db.listCollections()) await read(col);
  await read(db.collectionGroup('comments'));
  for (const space of (await db.collection('spaces').get()).docs) for (const col of await space.ref.listCollections()) await read(col);
  return docs;
}

/** Rutas del respaldo que hoy no existen. */
export async function missingDocs(db, docs) {
  const paths = Object.keys(docs);
  const out = [];
  for (let i = 0; i < paths.length; i += 300) {
    const snaps = await db.getAll(...paths.slice(i, i + 300).map((p) => db.doc(p)), { fieldMask: [] });
    out.push(...snaps.filter((s) => !s.exists).map((s) => s.ref.path));
  }
  return out;
}

/** Vuelve a crear los documentos pedidos. `create` falla si uno ya existe: nunca pisa algo más nuevo. */
export async function restoreDocs(db, docs, paths) {
  const writer = db.bulkWriter();
  const writes = paths.map((p) => writer.create(db.doc(p), decode(docs[p])));
  await writer.close();
  await Promise.all(writes);
}
