// Dónde quedan los respaldos (Firestore y D1) y cuántos se guardan. Fuera del repo y del mirror: traen datos de personas (prospectos).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const DIR = path.join(os.homedir(), 'bibliotecario-respaldos');
const SECOND = process.env.BIBLIOTECARIO_BACKUP_COPY || null; // a second folder (another disk) for a copy, if you want one
const KEEP = 30;

/** Guarda `text` comprimido como <prefijo>-<fecha>.<ext>.gz en las dos carpetas y deja los últimos 30 de ese prefijo en cada una. */
export function saveBackup(prefix, ext, text, { dirs = [DIR, SECOND].filter(Boolean), now = new Date() } = {}) {
  const name = `${prefix}-${now.toISOString().replace(/[:.]/g, '-')}.${ext}.gz`;
  const data = gzipSync(text);
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), data);
    const mine = fs.readdirSync(dir).filter((f) => f.startsWith(`${prefix}-20`) && f.endsWith(`.${ext}.gz`)).sort();
    for (const old of mine.slice(0, -KEEP)) fs.rmSync(path.join(dir, old));
  }
  console.log(`Respaldo listo (${Math.round(data.length / 1024)} KB): ${dirs.map((d) => path.join(d, name)).join(' y ')}`);
}
