// A text cut into plain parts and web links. Pure (no DOM): used by ui.js and office-rules.js.
/** A text cut into plain parts and web links ({ text, url }), so a person can open the source and verify it. */
export function linkParts(value) {
  return String(value ?? '').split(/(https?:\/\/[^\s<>"]+)/).flatMap((part, i) => {
    if (!part) return [];
    if (i % 2 === 0) return [{ text: part }];
    const url = part.replace(/[.,;:)\]]+$/, ''); // punctuation of the sentence is not part of the link
    return [{ text: url, url }, ...(url === part ? [] : [{ text: part.slice(url.length) }])];
  });
}
