// Optional daily backup of Firestore to a Cloudflare R2 bucket, from the Worker's cron (public edition: worker/src/index-core.js).
// It runs only when the Worker has both an R2 binding BACKUPS and the secret FIREBASE_SERVICE_ACCOUNT (the JSON key of a Google
// service account that can read Firestore; "Cloud Datastore Viewer" is enough). Without them the cron does nothing.
//
// - The file is the same as the local backup (tools/backup-firestore.mjs): gzipped JSON { project, taken_at, docs }, with timestamps
//   as { $timestamp: [seconds, nanos] }. So a file downloaded from R2 goes back with the same restore tool (docs/INSTALL.md).
// - It never keeps an empty backup, and it reads the gzip back before keeping it. The last KEEP files stay; older ones are deleted.
// - R2 encrypts every object at rest (AES-256). Nothing here adds a key of its own: whoever can read the bucket can read the backup,
//   so keep the bucket private (the default) and the Cloudflare account to the people who own the data.
import { tx } from '../../public/i18n.js';

/** Top-level collections in the backup, and the comments that hang from them. Bug photos stay in the local backup only (size). */
export const BACKUP_COLLECTIONS = ['members', 'projects', 'tasks', 'notes'];
export const COMMENT_PARENTS = ['tasks', 'notes'];
export const KEEP = 30;
export const PREFIX = 'firestore/';
const PAGE = 500;
const SCOPE = 'https://www.googleapis.com/auth/datastore';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** The cron has something to do: the bucket binding and the service-account secret are there. */
export const backupReady = (env) => Boolean(env?.BACKUPS && String(env?.FIREBASE_SERVICE_ACCOUNT || '').trim());

/** The service-account JSON, checked. Throws a plain sentence (never the key) when it is not one. */
export function parseServiceAccount(raw) {
  let sa;
  try { sa = JSON.parse(String(raw)); } catch { throw new Error(tx('FIREBASE_SERVICE_ACCOUNT no es un JSON válido (pega el archivo de la llave entero).')); }
  if (!sa?.client_email || !/-----BEGIN PRIVATE KEY-----/.test(sa.private_key || '')) throw new Error(tx('FIREBASE_SERVICE_ACCOUNT no parece la llave de una cuenta de servicio (faltan client_email o private_key).'));
  return sa;
}

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (text) => b64url(new TextEncoder().encode(text));

/** A Google access token for the service account (signed JWT, RS256, WebCrypto). */
export async function accessToken(sa, { fetchImpl = fetch, now = Date.now() } = {}) {
  const pem = sa.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const iat = Math.floor(now / 1000);
  const unsigned = `${b64urlText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64urlText(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }))}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) throw new Error(tx('Google no dio acceso a la cuenta de servicio ({why})', { why: `${res.status} ${out.error || ''}`.trim() }));
  return out.access_token;
}

/** "2026-12-20T15:00:00.123456Z" -> [seconds, nanos], exact to the nanosecond (Date would round to milliseconds). */
export function timestampParts(text) {
  const m = String(text).match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/);
  if (!m) throw new Error(tx('fecha de Firestore inesperada: {text}', { text }));
  return [Math.floor(Date.parse(`${m[1]}Z`) / 1000), Number((m[2] || '').padEnd(9, '0'))];
}

/** A Firestore REST value -> the backup's encoding (the same as tools/firestore-dump.mjs). A type it could not restore fails here. */
export function decodeValue(v) {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return { $timestamp: timestampParts(v.timestampValue) };
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  throw new Error(tx('Tipo de Firestore sin respaldo: {type}', { type: Object.keys(v)[0] }));
}
export const decodeFields = (fields) => Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, decodeValue(x)]));

/** Every document of a collection (or of every `comments` collection), paged by name: { 'tasks/abc': {fields} }. */
async function readAll(projectId, token, collectionId, allDescendants, fetchImpl) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  const docs = {};
  let after = null;
  for (;;) {
    const structuredQuery = { from: [{ collectionId, allDescendants }], orderBy: [{ field: { fieldPath: '__name__' } }], limit: PAGE };
    if (after) structuredQuery.startAt = { values: [{ referenceValue: after }], before: false };
    const res = await fetchImpl(`https://firestore.googleapis.com/v1/${root}:runQuery`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery }),
    });
    if (!res.ok) throw new Error(tx('Firestore respondió {status} al leer {what}', { status: res.status, what: collectionId }));
    const rows = (await res.json()).filter((r) => r.document);
    for (const { document: d } of rows) docs[d.name.slice(root.length + 1)] = decodeFields(d.fields || {});
    if (rows.length < PAGE) return docs;
    after = rows.at(-1).document.name;
  }
}

/** The whole backup, in memory: { project, taken_at, docs }. */
export async function dumpFirestore(env, { fetchImpl = fetch, now = Date.now() } = {}) {
  const projectId = String(env.FIREBASE_PROJECT_ID || '');
  if (!projectId) throw new Error(tx('Falta FIREBASE_PROJECT_ID en el Worker.'));
  const token = await accessToken(parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT), { fetchImpl, now });
  const docs = {};
  for (const c of BACKUP_COLLECTIONS) Object.assign(docs, await readAll(projectId, token, c, false, fetchImpl));
  const comments = await readAll(projectId, token, 'comments', true, fetchImpl);
  for (const [p, d] of Object.entries(comments)) if (COMMENT_PARENTS.includes(p.split('/')[0]) && p.split('/').length === 4) docs[p] = d;
  return { project: projectId, taken_at: new Date(now).toISOString(), docs };
}

const gzip = (text) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
const gunzip = (bytes) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();

/** Keys under PREFIX, oldest first (their names carry the time, so the name order is the time order). */
async function listKeys(bucket) {
  const keys = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix: PREFIX, cursor });
    keys.push(...page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys.sort();
}

/** One run of the cron: dump, gzip, check, put, keep the last KEEP. Returns { key, docs, deleted } for the log. */
export async function runBackup(env, { fetchImpl = fetch, now = Date.now() } = {}) {
  const backup = await dumpFirestore(env, { fetchImpl, now });
  const count = Object.keys(backup.docs).length;
  if (!count) throw new Error(tx('Firestore respondió vacío: no se guarda un respaldo vacío.'));
  const body = await gzip(JSON.stringify(backup));
  const back = JSON.parse(await gunzip(body));
  if (Object.keys(back.docs || {}).length !== count) throw new Error(tx('El respaldo comprimido no se pudo leer de vuelta: no se guarda.'));
  const key = `${PREFIX}completo-${backup.taken_at.replace(/[:.]/g, '-')}.json.gz`;
  await env.BACKUPS.put(key, body, { httpMetadata: { contentType: 'application/gzip' }, customMetadata: { docs: String(count) } });
  const old = (await listKeys(env.BACKUPS)).slice(0, -KEEP);
  if (old.length) await env.BACKUPS.delete(old);
  return { key, docs: count, deleted: old.length };
}
