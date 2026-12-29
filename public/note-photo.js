// "Subir foto" (#/foto/<noteId>): a Claude in claude.ai cannot send an image through the connector, so add_note
// (worker/src/mcp.js) returns this link and the person attaches the screenshot to the note here, in one tap.
// Photos are saved like Fallos does (photos.js → photos/{id}); the note keeps their ids in `photos` (rules: max 4).
import { friendlyError } from './error-rules.js';
import { doc, getDoc, updateDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { el, pageHead, fill, goButton } from './ui.js';
import { photoPicker, photoStrip, uploadPhotos, MAX_PHOTOS } from './photos.js';
import { v2View, enterView } from './home-v2.js';
import { tx } from './i18n.js';

export async function renderNotePhoto(view, ctx, noteId) {
  const { db, user } = ctx;
  v2View(view, 'v2-page');
  const ref = doc(db, 'notes', noteId);
  const snap = await getDoc(ref).catch(() => null);
  if (!snap?.exists()) {
    fill(view, pageHead(tx('Subir foto')), el('p', { class: 'notice' }, tx('No encuentro esa nota. '), el('a', { href: '#/notas' }, tx('Ir a Notas'))));
    return;
  }
  const note = snap.data();
  const have = note.photos || [];
  const room = MAX_PHOTOS - have.length;
  const msg = el('p', { class: 'notice', role: 'status' });
  const head = pageHead(tx('Subir foto'), tx('Adjunta una captura a la nota.'));
  const summary = el('section', { class: 'panel' }, el('p', { class: 'note-text' }, note.text), photoStrip(db, have) || '');
  if (room <= 0) {
    fill(view, head, summary, el('p', { class: 'notice' }, tx('Esta nota ya tiene {n} fotos (el máximo).', { n: MAX_PHOTOS })));
    return;
  }
  const form = el('form', { class: 'note-form' });
  const picker = photoPicker(form);
  const save = el('button', { type: 'submit' }, tx('Guardar foto'));
  form.append(picker.node, el('div', { class: 'row' }, save, goButton('#/notas', tx('Listo'), { class: 'ghost' })), msg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const photos = picker.getPhotos().slice(0, room);
    if (!photos.length) { msg.textContent = tx('Elige o pega una imagen primero.'); return; }
    save.disabled = true;
    try {
      const ids = await uploadPhotos(db, user, photos);
      await updateDoc(ref, { photos: [...have, ...ids], updatedBy: user.email, updatedAt: serverTimestamp() });
      await renderNotePhoto(view, ctx, noteId);
    } catch (err) {
      msg.textContent = tx('No se pudo guardar ({why}).', { why: err.code || friendlyError(err) || 'error' });
      save.disabled = false;
    }
  });
  fill(view, head, summary, el('section', { class: 'panel' }, form));
  enterView(view, { key: 'foto', selector: '.panel', max: 4 });
}
