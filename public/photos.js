// Photos for bug reports: compressed in the browser and stored in Firestore `photos/{id}` (one per document,
// free tier; Cloud Storage would need the Blaze plan). Only the owners can upload and see them (rules).
import { friendlyError } from './error-rules.js';
import {
  collection, doc, getDoc, writeBatch, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { el } from './ui.js';
import { baseOf } from './data.js';
import { icon } from './icons.js';
import { tx } from './i18n.js';

const MAX_SIDE = 1600;
const MAX_CHARS = 900000; // stays under the rules limit (950 000) with room to spare
export const MAX_PHOTOS = 4;

/** File/Blob → JPEG data URL, longest side ≤ 1600 px, quality lowered until it fits. */
export async function compress(file) {
  const bitmap = await createImageBitmap(file);
  let side = Math.min(MAX_SIDE, Math.max(bitmap.width, bitmap.height));
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = side / Math.max(bitmap.width, bitmap.height);
    const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
    const quality = [0.78, 0.68, 0.6, 0.55, 0.5, 0.45][attempt];
    const data = canvas.toDataURL('image/jpeg', quality);
    if (data.length <= MAX_CHARS) return { data, mime: 'image/jpeg', width: w, height: h };
    side = Math.round(side * 0.8);
  }
  throw new Error(tx('La imagen es demasiado grande incluso comprimida.'));
}

/** Saves compressed photos; returns their ids. */
export async function uploadPhotos(db, user, photos) {
  if (!photos.length) return [];
  const batch = writeBatch(baseOf(db));
  const ids = photos.map((p) => {
    const ref = doc(collection(db, 'photos'));
    batch.set(ref, { data: p.data, mime: p.mime, width: p.width, height: p.height, createdBy: user.email, createdAt: serverTimestamp() });
    return ref.id;
  });
  await batch.commit();
  return ids;
}

const cache = new Map();
export async function loadPhoto(db, id) {
  if (!cache.has(id)) cache.set(id, getDoc(doc(db, 'photos', id)).then((s) => (s.exists() ? s.data().data : null)).catch(() => null));
  return cache.get(id);
}

/** Thumbnails that open the full image in a new tab. */
export function photoStrip(db, ids) {
  if (!ids?.length) return null;
  const strip = el('div', { class: 'photo-strip' });
  for (const id of ids) {
    const img = el('img', { alt: tx('Foto adjunta'), loading: 'lazy' });
    const a = el('a', { href: '#', class: 'photo-thumb', title: tx('Ver en grande') }, img);
    loadPhoto(db, id).then((data) => { if (data) img.src = data; else a.replaceChildren(tx('sin foto')); });
    a.addEventListener('click', async (e) => {
      e.preventDefault();
      const data = await loadPhoto(db, id);
      if (!data) return;
      const w = window.open();
      if (w) { w.document.title = tx('Captura'); w.document.body.style.cssText = 'margin:0;background:#000;display:grid;place-items:center;min-height:100vh'; const im = w.document.createElement('img'); im.src = data; im.style.maxWidth = '100%'; w.document.body.append(im); }
    });
    strip.append(a);
  }
  return strip;
}

/**
 * Photo picker: camera or gallery (file input), and paste (Ctrl/Cmd+V) anywhere inside `pasteTarget`.
 * Returns { node, getPhotos() } with compressed photos ready to send to the AI or to upload.
 */
export function photoPicker(pasteTarget) {
  const photos = [];
  const thumbs = el('div', { class: 'photo-strip' });
  const msg = el('p', { class: 'notice', role: 'status' });
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const camera = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const paint = () => thumbs.replaceChildren(...photos.map((p, i) => el('div', { class: 'photo-thumb' }, el('img', { src: p.data, alt: tx('Foto {n}', { n: i + 1 }) }),
    el('button', { type: 'button', class: 'photo-remove', 'aria-label': tx('Quitar foto'), onclick: () => { photos.splice(i, 1); paint(); } }, '×'))));
  async function add(files) {
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      if (photos.length >= MAX_PHOTOS) { msg.textContent = tx('Máximo {n} fotos.', { n: MAX_PHOTOS }); break; }
      try { photos.push(await compress(f)); msg.textContent = ''; } catch (err) { msg.textContent = friendlyError(err); }
    }
    paint();
  }
  for (const i of [input, camera]) i.addEventListener('change', () => { add([...i.files]); i.value = ''; });
  pasteTarget.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); add(files); }
  });
  const node = el('div', { class: 'photo-picker' },
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'ghost small', onclick: () => input.click() }, icon('plus'), tx('Fotos o capturas')),
      el('button', { type: 'button', class: 'ghost small mobile-only', onclick: () => camera.click() }, tx('Cámara')),
      el('span', { class: 'muted small' }, tx('o pega una captura con Ctrl/Cmd + V'))),
    input, camera, thumbs, msg);
  return { node, getPhotos: () => photos.slice() };
}
