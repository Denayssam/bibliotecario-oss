// Quién entra a Bibliotecario, desde la PC. Lo normal es la pantalla Equipo (#/equipo); esto es para el primer dueño o si nadie puede entrar.
//   node tools/members.mjs                                            → muestra la lista
//   node tools/members.mjs owner|member <correo> <Nombre> [id]        → agrega a alguien que no está
import { openFirestore } from './firestore-admin.mjs';
import { people, personId } from '../public/people-rules.js';

const { db, FieldValue } = await openFirestore();
const [role, email, name, person] = process.argv.slice(2);
if (role) {
  if (!['owner', 'member'].includes(role) || !email?.includes('@') || !name) throw new Error('Uso: node tools/members.mjs owner|member <correo> <Nombre> [id]');
  await db.doc(`members/${email.toLowerCase()}`).create({ person: person || personId(email), name, role, addedBy: 'tools/members.mjs', addedAt: FieldValue.serverTimestamp() });
  console.log(`Listo: ${name} (${role}).`);
} else console.log(JSON.stringify(people()));
await db.terminate();
