// Fast reads, like a native app: show what this device already has, refresh in the background.
// - Firestore: the SDK's persistent cache (IndexedDB) survives app restarts; reads come from it first and the
//   server is asked at most once per FRESH_MS per query. Writes land in that cache at once (latency compensation).
// - Worker (/hub, /alerts, /news): last answer kept in localStorage, same rule.
// - tasks and notes are live: one listener each keeps the cache current, so what another person does shows up without reloading.
// When the background answer differs from what was shown, `onFresh` listeners are told and the router repaints.
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager,
  getDocs, getDocsFromCache, getDoc, getDocFromCache, onSnapshot, terminate, clearIndexedDbPersistence,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';

const FRESH_MS = 30e3;
const LS_PREFIX = 'bibliotecario.cache:';
const lastServer = new Map(); // key -> time of the last server read
const memory = new Map();     // key -> { at, value } for Worker answers
const listeners = new Set();

export function openDb(app) {
  try {
    return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    return getFirestore(app); // no IndexedDB (rare private modes): memory cache, still works
  }
}

/** La base de Firestore. En un espacio, `db` es su documento (space.js): sirve para doc() y collection(), pero writeBatch pide la base. */
export const baseOf = (db) => db.firestore || db;

export function onFresh(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(key, value) { for (const fn of listeners) fn(key, value); }

const due = (key) => Date.now() - (lastServer.get(key) || 0) > FRESH_MS;
const docsSig = (snap) => JSON.stringify(snap.docs.map((d) => [d.id, d.data()]));

const LIVE = new Set(['tasks', 'notes:all']);
const live = new Set(); // keys with a listener running

/** Listens from the first read on. Only changes made elsewhere repaint: the screen that saves something already repaints itself. */
function listen(q, key) {
  if (live.has(key)) return;
  live.add(key);
  const saving = new Set(); // ids written from here whose confirmation has not come back
  let first = true;
  onSnapshot(q, (snap) => {
    let elsewhere = false;
    for (const { doc: d } of snap.docChanges()) {
      if (d.metadata.hasPendingWrites) saving.add(d.id);
      else if (!saving.delete(d.id)) elsewhere = true;
    }
    if (elsewhere && !first) emit(key, snap);
    first = false;
  }, () => live.delete(key)); // it stopped: back to asking every FRESH_MS
}

/** getDocs() that answers from the device cache when it has something; the server refresh runs behind. */
export async function readDocs(q, key) {
  if (LIVE.has(key)) listen(q, key);
  const cached = await getDocsFromCache(q).catch(() => null);
  if (!cached || cached.empty) {
    lastServer.set(key, Date.now());
    return getDocs(q);
  }
  if (!live.has(key) && due(key)) {
    lastServer.set(key, Date.now());
    const before = docsSig(cached);
    getDocs(q).then((snap) => { if (docsSig(snap) !== before) emit(key, snap); }).catch(() => {});
  }
  return cached;
}

/** getDoc() with the same rule. */
export async function readDoc(ref, key) {
  const cached = await getDocFromCache(ref).catch(() => null);
  if (!cached?.exists()) {
    lastServer.set(key, Date.now());
    return getDoc(ref);
  }
  if (due(key)) {
    lastServer.set(key, Date.now());
    const before = JSON.stringify(cached.data());
    getDoc(ref).then((snap) => { if (JSON.stringify(snap.data() ?? null) !== before) emit(key, snap); }).catch(() => {});
  }
  return cached;
}

function stored(key) {
  if (memory.has(key)) return memory.get(key);
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (raw) { const v = JSON.parse(raw); memory.set(key, v); return v; }
  } catch { /* storage blocked or full: just no cache */ }
  return null;
}

function store(key, value) {
  const entry = { at: Date.now(), value };
  memory.set(key, entry);
  try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(entry)); } catch { /* ignore */ }
}

/** Worker answer with the same rule: cached answer now, refresh behind; first time ever, it waits. */
export async function cachedCall(key, fetcher) {
  const hit = stored(key);
  if (!hit) {
    const value = await fetcher();
    store(key, value);
    return value;
  }
  if (Date.now() - hit.at > FRESH_MS && due(key)) {
    lastServer.set(key, Date.now());
    fetcher().then((value) => {
      const changed = JSON.stringify(value) !== JSON.stringify(hit.value);
      store(key, value);
      if (changed) emit(key, value);
    }).catch(() => {});
  }
  return hit.value;
}

/** Drop cached Worker answers whose key starts with `prefix` (after a change made from the web). */
export function forget(prefix) {
  for (const k of [...memory.keys()]) if (k.startsWith(prefix)) memory.delete(k);
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k?.startsWith(LS_PREFIX + prefix)) localStorage.removeItem(k);
    }
  } catch { /* ignore */ }
  for (const k of [...lastServer.keys()]) if (k.startsWith(prefix)) lastServer.delete(k);
}

/** On "Cerrar sesión": nothing private stays on the device. */
export async function clearDeviceCache(db) {
  forget('');
  try { await terminate(db); await clearIndexedDbPersistence(db); } catch { /* best effort */ }
}
