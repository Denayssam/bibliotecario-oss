// Shared by the English-mode tests (web-en.test.mjs, door-en.test.mjs): the Spanish-leftover heuristic and the list of the texts the
// edition passes to tx() / txn(). Not a test file itself.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** Spanish leftovers: accents and words an English text never has (a heuristic, not a dictionary). */
export const SPANISH = /[áéíóúñÁÉÍÓÚÑ¿¡]|\b(?:de|del|la|las|los|el|que|para|con|una|unos|por|sin|tarea|tareas|fallo|fallos|hoy|ayer|semana|equipo|guardar|nada|todavía|aquí|hecha|hechas|abiertas|abiertos|cerrar|cerrada|todas|todos|decidir|resumen|respuesta|respuestas|nueva|nuevo|quitar|agregar|editar|borrar|cuando|dónde|cómo|qué|esta|este|lleva|desde|hace|vence|vencida|pendiente|pendientes|ninguna|ninguno|correo|enlace|entrar|sesión|cargando|reintentar|cualquiera|ningún|puede|porque|ahora|siempre|nunca|aún|ya|muy|más|está|mismo|otra|cada|entre|hasta|después|antes|sigue|vuelve|hacer|listo|también)\b/i;

/** The texts of every tx('…') and txn(n, '…', '…') with a plain string literal in the edition's JS. */
export function literalTexts(root = ROOT) {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== 'node_modules' && f.name !== '.git') walk(p); } else if (/\.m?js$/.test(f.name)) files.push(p); } };
  for (const d of ['public', 'worker/src', 'tools']) walk(path.join(root, d));
  const out = new Map();
  const unq = (s) => s.replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n');
  const STR = String.raw`(['"])((?:\\.|(?!\1)[^\\\n])*)\1`;
  for (const f of files) {
    if (/public[\\/]i18n(-en)?\.js$/.test(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(new RegExp(String.raw`\btx\(\s*${STR}`, 'g'))) out.set(unq(m[2]), path.relative(root, f));
    for (const m of text.matchAll(new RegExp(String.raw`\btxn\([^,()]+,\s*${STR}\s*,\s*${STR.replaceAll('\\1', '\\3')}`, 'g'))) {
      out.set(unq(m[2]), path.relative(root, f)); out.set(unq(m[4]), path.relative(root, f));
    }
  }
  return out;
}

