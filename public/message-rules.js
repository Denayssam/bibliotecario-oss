// What is kept of a message written to the assistant. The words the person wrote are saved whole, as they are (links included), in the
// note's `original` field whenever the processed text differs from them; what the AI drafted is the note's `text` (and `idea`/`bug`).
// Pure: used by the web, the Worker and the tests.
export const ORIGINAL_MAX = 10000;

/** What goes in `original`: the person's exact text, only when the saved text is not already that. */
export const originalToKeep = (original, saved) => {
  const o = String(original ?? '').trim();
  return o && o !== String(saved ?? '').trim() ? o.slice(0, ORIGINAL_MAX) : '';
};
