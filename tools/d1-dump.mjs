// Lo que comparten backup-d1.mjs y restore-d1.mjs (probado en worker/test/d1-dump.test.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const WORKER = path.resolve(import.meta.dirname, '../worker');
const SCHEMA = fs.readFileSync(path.join(WORKER, 'schema.sql'), 'utf8');

// El índice de búsqueda no se respalda: el sync lo rehace desde la bóveda, y D1 no exporta tablas virtuales.
export const TABLES = [...SCHEMA.matchAll(/^CREATE TABLE IF NOT EXISTS (\w+)/gm)].map((m) => m[1]).filter((t) => t !== 'search_files');

/** Los INSERT de una exportación, sin pisar: una fila que ya existe se queda como está. */
export const insertsOnly = (dump) => dump.replace(/^INSERT INTO "/gm, 'INSERT OR IGNORE INTO "');

/** Carga el respaldo en una base vacía en memoria con el esquema del repo y devuelve las filas por tabla. Si no se puede volver, falla. */
export function rehearse(dump) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    db.exec(insertsOnly(dump));
    return Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n]));
  } finally { db.close(); }
}

/** Corre wrangler (el de worker/, con su sesión). Su salida no se imprime: al exportar trae un enlace temporal a los datos. */
export function wranglerD1(...args) {
  try {
      // The wrangler of the repo root (wrangler.toml lives there), through npx: the first run downloads it.
      return execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--yes', 'wrangler@4', 'd1', ...args], { cwd: path.resolve(WORKER, '..'), shell: process.platform === 'win32', encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true' } });
  } catch (e) {
    const why = `${e.stderr || ''}${e.stdout || ''}`.split('\n').filter((l) => /error/i.test(l) && !/https?:/.test(l)).join(' ');
      throw new Error(`wrangler d1 ${args[0]}: ${why || `código ${e.status}`} (si pide sesión: npx wrangler@4 login)`, { cause: e.code });
  }
}

/** Filas por tabla en producción. */
export function liveCounts() {
  const sql = TABLES.map((t) => `SELECT '${t}' AS t, count(*) AS n FROM ${t}`);
  const rows = [];
  // D1 limita los SELECT unidos por consulta.
  for (let i = 0; i < sql.length; i += 5) rows.push(...JSON.parse(wranglerD1('execute', 'bibliotecario', '--remote', '--json', '--command', sql.slice(i, i + 5).join(' UNION ALL ')))[0].results);
  return Object.fromEntries(rows.map((r) => [r.t, r.n]));
}
