// Firebase falso en memoria para probar las pantallas sin red (lo sirve loader.mjs en lugar de gstatic.com).
// Datos: globalThis.__FAKE.data = { coleccion: { id: {campos} } }. Todo lo que se escribe queda en globalThis.__FAKE.writes.
const F = (globalThis.__FAKE ??= { data: {}, writes: [], fail: new Set() });
const snapOf = (rows) => ({
  docs: rows.map(([id, d]) => ({ id, data: () => structuredClone(d), exists: () => true, ref: { id } })), size: rows.length, empty: !rows.length,
  forEach(fn) { this.docs.forEach(fn); }, metadata: { fromCache: false }, docChanges: () => [],
});
const rowsOf = (name) => Object.entries(F.data[name] || {});
const check = (name) => { (F.reads ??= new Set()).add(name); if (F.fail.has(name)) throw Object.assign(new Error('permission-denied (prueba)'), { code: 'permission-denied' }); };

export const initializeApp = () => ({ name: 'fake' });
export const initializeAuth = () => ({ currentUser: null });
export const indexedDBLocalPersistence = {}; export const browserLocalPersistence = {}; export const browserPopupRedirectResolver = {};
export const onAuthStateChanged = (_auth, cb) => { cb(F.user || null); return () => {}; }; export const signOut = async () => {};
export const sendSignInLinkToEmail = async () => {}; export const isSignInWithEmailLink = () => false; export const signInWithEmailLink = async () => {};
export class GoogleAuthProvider { setCustomParameters() {} } export const signInWithPopup = async () => {}; export const signInWithRedirect = async () => {}; export const getRedirectResult = async () => null;

export const initializeFirestore = () => ({ fake: true }); export const getFirestore = () => ({ fake: true });
export const persistentLocalCache = () => ({}); export const persistentMultipleTabManager = () => ({});
export const terminate = async () => {}; export const clearIndexedDbPersistence = async () => {};
export const serverTimestamp = () => ({ _serverTimestamp: true }); export const increment = (n) => ({ _increment: n }); export const deleteField = () => ({ _deleteField: true });
export class Timestamp { constructor(s = 0) { this.seconds = s; } static now() { return new Timestamp(Math.floor(Date.now() / 1000)); } static fromDate(d) { return new Timestamp(Math.floor(d.getTime() / 1000)); } static fromMillis(ms) { return new Timestamp(Math.floor(ms / 1000)); } toDate() { return new Date(this.seconds * 1000); } toMillis() { return this.seconds * 1000; } }
// Como el SDK: un documento también sirve de raíz (spaces/{id}), y writeBatch solo acepta la base.
const under = (db) => (db?._col && db.id ? `${db._col}/${db.id}/` : '');
export const collection = (db, ...path) => ({ _col: under(db) + path.join('/') });
export const doc = (db, ...path) => (!path.length ? { _col: db._col, id: 'auto' } : { _col: under(db) + path.slice(0, -1).join('/'), id: path.at(-1), firestore: { fake: true } });
export const query = (col) => col; export const where = () => ({});
export const getDocs = async (q) => { check(q._col); return snapOf(rowsOf(q._col)); };
export const getDocsFromCache = async () => { throw new Error('sin caché'); }; export const getDocFromCache = async () => { throw new Error('sin caché'); };
export const getDocsFromServer = getDocs;
export const getCountFromServer = async (q) => ({ data: () => ({ count: rowsOf(q._col).length }) });
export const getDoc = async (ref) => { check(ref._col); const d = F.data[ref._col]?.[ref.id]; return { id: ref.id, exists: () => d !== undefined, data: () => (d === undefined ? undefined : structuredClone(d)), ref }; };
export const onSnapshot = (q, cb) => { (F.listeners ??= []).push({ col: q._col, cb }); try { check(q._col); cb(q.id ? { id: q.id, exists: () => !!F.data[q._col]?.[q.id], data: () => F.data[q._col]?.[q.id] } : snapOf(rowsOf(q._col))); } catch { /* sin datos */ } return () => {}; };
const write = (kind) => async (ref, data) => { F.writes.push({ kind, col: ref._col, id: ref.id, data }); return { id: ref.id || 'nuevo' }; };
export const addDoc = write('add'); export const setDoc = write('set'); export const updateDoc = write('update'); export const deleteDoc = async (ref) => { F.writes.push({ kind: 'delete', col: ref._col, id: ref.id }); };
export const writeBatch = (db) => { if (!db?.fake) throw new Error('writeBatch pide la base'); const ops = []; return { set: (r, d) => ops.push(['set', r, d]), update: (r, d) => ops.push(['update', r, d]), delete: (r) => ops.push(['delete', r]), commit: async () => { F.writes.push({ kind: 'batch', ops: ops.length, list: ops.map(([kind, r, data]) => ({ kind, col: r._col, id: r.id, data })) }); } }; };
