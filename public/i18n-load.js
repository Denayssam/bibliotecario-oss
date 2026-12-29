// Loads the English dictionary only when the language is English (Spanish never fetches it). For the web (boot.js) and Node
// (tools, tests); never imported by the Worker, whose bundle would then carry the dictionary (worker/src/lang.js does it there).
import { lang, setLang, useEnglish } from './i18n.js';

/** Sets the language (default: CONFIG.lang) and, for English, hands the dictionary to i18n.js. Await it before any screen loads. */
export async function loadLang(l = lang()) {
  setLang(l);
  if (lang() === 'en') useEnglish((await import('./i18n-en.js')).EN);
  return lang();
}
