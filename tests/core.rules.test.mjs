// Firestore rules of this edition, in the emulator: `npm run test:rules` (needs Java and the Firebase CLI).
// Only the team (members/) reads or writes; apps are written from the web; nothing else is open.
import { test, before, after } from 'node:test';
import fs from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { seedTeam } from './team.mjs';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-bibliotecario', firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') } });
  await env.clearFirestore();
  await seedTeam(env);
});
after(async () => { await env?.cleanup(); });

const as = (email) => env.authenticatedContext(email.replace(/\W/g, ''), { email, email_verified: true }).firestore();
const OWNER = 'ana@example.com', MEMBER = 'luis@example.com', STRANGER = 'eve@example.com';
const app = (email, extra = {}) => ({ id: 'tienda', name: 'Tienda', repo: 'equipo/tienda', updatedBy: email, updatedAt: serverTimestamp(), ...extra });

test('a member adds and edits an app; the shape is checked', async () => {
  await assertSucceeds(setDoc(doc(as(MEMBER), 'projects/tienda'), app(MEMBER)));
  await assertSucceeds(setDoc(doc(as(MEMBER), 'projects/tienda'), app(MEMBER, { name: 'Tienda en línea' })));
  await assertFails(setDoc(doc(as(MEMBER), 'projects/otra'), app(MEMBER))); // id must match the document
  await assertFails(setDoc(doc(as(MEMBER), 'projects/tienda'), app(MEMBER, { status: 'Live' }))); // no extra fields
  await assertFails(setDoc(doc(as(MEMBER), 'projects/tienda'), app(OWNER))); // written as someone else
});

test('only an owner deletes an app', async () => {
  await assertSucceeds(setDoc(doc(as(OWNER), 'projects/vieja'), { ...app(OWNER), id: 'vieja', name: 'Vieja' }));
  await assertFails(deleteDoc(doc(as(MEMBER), 'projects/vieja')));
  await assertSucceeds(deleteDoc(doc(as(OWNER), 'projects/vieja')));
});

test('someone outside the team reads and writes nothing', async () => {
  const db = as(STRANGER);
  await assertFails(getDoc(doc(db, 'projects/tienda')));
  await assertFails(getDoc(doc(db, 'members/ana@example.com')));
  await assertFails(setDoc(doc(db, 'projects/x'), app(STRANGER, { id: 'x' })));
  await assertFails(addDoc(collection(db, 'tasks'), { text: 'x' }));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'tasks/t1')));
});

test('a member creates a task with its context and source', async () => {
  const t = { text: 'Decidir el precio', projectId: 'tienda', status: 'abierta', assignee: 'ana-example-com', origin: 'web',
    createdBy: MEMBER, createdAt: serverTimestamp(), updatedBy: MEMBER, updatedAt: serverTimestamp(), closedAt: null,
    context: 'Dos clientes preguntaron.', source: { kind: 'correo', label: 'Correo del lunes' }, options: ['10', '15'], recommendation: '15' };
  await assertSucceeds(setDoc(doc(as(MEMBER), 'tasks/t1'), t));
  await assertFails(setDoc(doc(as(MEMBER), 'tasks/t2'), { ...t, source: { kind: 'otro', label: 'x', url: 'javascript:alert(1)' } }));
});

test('collections that only exist in other editions are closed', async () => {
  for (const c of ['guides', 'practices', 'releases', 'focus', 'studies', 'weekly', 'prospects', 'products', 'spaces', 'space_access']) {
    await assertFails(getDoc(doc(as(OWNER), `${c}/x`)));
  }
});
