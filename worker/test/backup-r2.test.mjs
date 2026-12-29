// The optional R2 backup of the public edition (worker/src/backup-r2.js), with a fake Google (token + Firestore runQuery) and a fake
// R2 bucket. No network. The file it writes must be the one the local restore tool reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { backupReady, runBackup, decodeValue, timestampParts, parseServiceAccount, KEEP, PREFIX } from '../src/backup-r2.js';

const ROOT = 'projects/demo-project/databases/(default)/documents';

async function serviceAccount() {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
  const pem = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
  return { publicKey: pair.publicKey, json: JSON.stringify({ type: 'service_account', client_email: 'backup@example.com', private_key: pem }) };
}

const str = (s) => ({ stringValue: s });
/** A fake Firestore: { 'tasks/t1': fields }. Answers runQuery by collection id, ordered by name, with limit and startAt. */
function fakeGoogle(store, publicKey, { tokenStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    if (url === 'https://oauth2.googleapis.com/token') {
      const jwt = new URLSearchParams(init.body).get('assertion');
      const [h, p, s] = jwt.split('.');
      const sig = Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
      const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, sig, new TextEncoder().encode(`${h}.${p}`));
      const claims = JSON.parse(Buffer.from(p, 'base64url'));
      assert.equal(ok, true, 'the JWT is signed with the service account key');
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/datastore');
      return new Response(JSON.stringify(tokenStatus === 200 ? { access_token: 'ya29.fake' } : { error: 'invalid_grant' }), { status: tokenStatus });
    }
    assert.equal(url, `https://firestore.googleapis.com/v1/${ROOT}:runQuery`);
    assert.equal(init.headers.Authorization, 'Bearer ya29.fake');
    const q = JSON.parse(init.body).structuredQuery;
    const { collectionId, allDescendants } = q.from[0];
    let names = Object.keys(store).filter((p) => {
      const parts = p.split('/');
      return parts.at(-2) === collectionId && (allDescendants || parts.length === 2);
    }).map((p) => `${ROOT}/${p}`).sort();
    if (q.startAt) names = names.filter((n) => n > q.startAt.values[0].referenceValue);
    const rows = names.slice(0, q.limit).map((name) => ({ document: { name, fields: store[name.slice(ROOT.length + 1)] }, readTime: 'x' }));
    return new Response(JSON.stringify(rows.length ? rows : [{ readTime: 'x' }]), { status: 200 });
  };
  return { fetchImpl, calls };
}

function fakeBucket(keys = []) {
  const objects = new Map(keys.map((k) => [k, new Uint8Array([1])]));
  return {
    objects,
    put: async (key, body, opts) => { objects.set(key, { body: new Uint8Array(body), opts }); },
    list: async ({ prefix, cursor }) => {
      const all = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = all.slice(start, start + 10); // small pages, so the cursor is used
      return { objects: page.map((key) => ({ key })), truncated: start + 10 < all.length, cursor: String(start + 10) };
    },
    delete: async (list) => { for (const k of [].concat(list)) objects.delete(k); },
  };
}

test('without the bucket or the secret the cron has nothing to do', () => {
  assert.equal(backupReady({}), false);
  assert.equal(backupReady({ BACKUPS: {} }), false);
  assert.equal(backupReady({ FIREBASE_SERVICE_ACCOUNT: '{}' }), false);
  assert.equal(backupReady({ BACKUPS: {}, FIREBASE_SERVICE_ACCOUNT: ' ' }), false);
  assert.equal(backupReady({ BACKUPS: {}, FIREBASE_SERVICE_ACCOUNT: '{}' }), true);
});

test('values keep their type, timestamps to the nanosecond, as the local backup writes them', () => {
  assert.deepEqual(timestampParts('2026-12-20T15:00:00.123456789Z'), [Date.UTC(2026, 11, 20, 15) / 1000, 123456789]);
  assert.deepEqual(timestampParts('2026-12-20T15:00:00Z'), [Date.UTC(2026, 11, 20, 15) / 1000, 0]);
  assert.deepEqual(timestampParts('2026-12-20T15:00:00.5Z')[1], 500000000);
  assert.deepEqual(decodeValue({ mapValue: { fields: { a: { integerValue: '7' }, b: { doubleValue: 1.5 }, c: { nullValue: null }, d: { arrayValue: {} }, e: { booleanValue: false } } } }),
    { a: 7, b: 1.5, c: null, d: [], e: false });
  assert.throws(() => decodeValue({ bytesValue: 'AA==' }), /sin respaldo/);
  assert.throws(() => parseServiceAccount('no es json'), /JSON/);
  assert.throws(() => parseServiceAccount('{"client_email":"x"}'), /cuenta de servicio/);
});

test('one run writes the whole board to R2 as the local restore reads it, and keeps the last 30', async () => {
  const sa = await serviceAccount();
  const store = {
    'members/ana@example.com': { name: str('Ana'), role: str('owner') },
    'projects/tienda': { name: str('Tienda'), createdAt: { timestampValue: '2026-12-01T10:00:00.250Z' } },
    'notes/n1': { text: str('Se publicó'), type: str('feedback') },
    'notes/n1/comments/c1': { text: str('Bien') },
    'other/x/comments/c9': { text: str('fuera del respaldo') },
    'photos/p1': { data: str('grande') },
  };
  for (let i = 0; i < 1203; i += 1) store[`tasks/t${String(i).padStart(4, '0')}`] = { text: str(`Tarea ${i}`), done: { booleanValue: i % 2 === 0 } };
  store['tasks/t0001/comments/c1'] = { text: str('Hecho'), at: { timestampValue: '2026-12-02T00:00:00Z' } };
  const old = Array.from({ length: KEEP + 4 }, (_, i) => `${PREFIX}completo-2026-11-${String(i + 1).padStart(2, '0')}T00-00-00-000Z.json.gz`);
  const bucket = fakeBucket([...old, 'otra-cosa/keep.txt']);
  const google = fakeGoogle(store, sa.publicKey);
  const now = Date.UTC(2026, 11, 29, 9, 17);
  const out = await runBackup({ BACKUPS: bucket, FIREBASE_SERVICE_ACCOUNT: sa.json, FIREBASE_PROJECT_ID: 'demo-project' }, { fetchImpl: google.fetchImpl, now });

  assert.equal(out.key, `${PREFIX}completo-2026-12-29T09-17-00-000Z.json.gz`);
  assert.equal(out.docs, 4 + 1203 + 1);
  const file = JSON.parse(gunzipSync(bucket.objects.get(out.key).body));
  assert.deepEqual(Object.keys(file).sort(), ['docs', 'project', 'taken_at']);
  assert.equal(file.project, 'demo-project');
  assert.equal(file.taken_at, '2026-12-29T09:17:00.000Z');
  assert.deepEqual(file.docs['projects/tienda'].createdAt, { $timestamp: [Date.UTC(2026, 11, 1, 10) / 1000, 250000000] });
  assert.equal(file.docs['tasks/t1202'].text, 'Tarea 1202', 'every page of a long collection');
  assert.equal(file.docs['notes/n1/comments/c1'].text, 'Bien');
  assert.equal(file.docs['tasks/t0001/comments/c1'].text, 'Hecho');
  assert.equal(file.docs['other/x/comments/c9'], undefined);
  assert.equal(file.docs['photos/p1'], undefined);
  assert.equal(bucket.objects.get(out.key).opts.httpMetadata.contentType, 'application/gzip');

  const kept = [...bucket.objects.keys()].filter((k) => k.startsWith(PREFIX)).sort();
  assert.equal(kept.length, KEEP);
  assert.equal(kept.at(-1), out.key);
  assert.equal(out.deleted, old.length + 1 - KEEP);
  assert.ok(!kept.includes(old[0]) && kept.includes(old.at(-1)));
  assert.ok(bucket.objects.has('otra-cosa/keep.txt'), 'nothing outside its prefix is touched');
});

test('an empty Firestore or a refused key keeps nothing and deletes nothing', async () => {
  const sa = await serviceAccount();
  const old = [`${PREFIX}completo-2026-11-01T00-00-00-000Z.json.gz`];
  const env = (bucket) => ({ BACKUPS: bucket, FIREBASE_SERVICE_ACCOUNT: sa.json, FIREBASE_PROJECT_ID: 'demo-project' });
  const empty = fakeBucket(old);
  await assert.rejects(runBackup(env(empty), { fetchImpl: fakeGoogle({}, sa.publicKey).fetchImpl }), /vacío/);
  assert.deepEqual([...empty.objects.keys()], old);
  const refused = fakeBucket(old);
  await assert.rejects(runBackup(env(refused), { fetchImpl: fakeGoogle({ 'tasks/a': {} }, sa.publicKey, { tokenStatus: 400 }).fetchImpl }), /no dio acceso/);
  assert.deepEqual([...refused.objects.keys()], old);
});
