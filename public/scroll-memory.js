// The back button remembers where you were in a list. Pure: app.js feeds it the address and the scroll.
// A screen opened by going BACK (the browser's back, the bar's back arrow) returns to the position it was left at;
// one opened any other way starts at the top, like always.
export function scrollMemory(limit = 40) {
  const saved = new Map();
  let current = null;
  let backNext = false;
  return {
    /** The next arrival is a "back" (popstate or the bar's back arrow). */
    markBack() { backNext = true; },
    /** The address changed: remember the scroll of the one being left. Returns the scroll to restore on the new one (0 = top). */
    go(hash, scrollY) {
      if (current !== null && current !== hash) {
        saved.delete(current); saved.set(current, scrollY);
        if (saved.size > limit) saved.delete(saved.keys().next().value);
      }
      const y = backNext && current !== hash ? saved.get(hash) || 0 : 0;
      backNext = false;
      current = hash;
      return y;
    },
  };
}
