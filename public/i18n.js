// Language of the interface and of the MCP door: Spanish (the default) or English, from CONFIG.lang (public/config.js).
// Pure, no DOM: the web, the Worker and tools/ use it. The KEY is the Spanish text itself (what the code always said), so with
// lang 'es' nothing changes, byte by byte; i18n-en.js maps each Spanish text to its English one.
//   tx('Guardado')                        -> 'Guardado' | 'Saved'
//   tx('Hace {n} días', { n: 3 })         -> placeholders {name}, only when vars are given (Spanish texts may hold braces)
//   txn(n, '{n} tarea', '{n} tareas')     -> plural (both languages: 1 = one, anything else = many)
// The English dictionary (i18n-en.js, ~80 KB) is never imported from here, so Spanish never downloads or bundles it. English hands
// it over before anything renders: the web through boot.js (loadLang in i18n-load.js), Node through loadLang, the Worker of the
// public edition through worker/src/lang.js. Until then tx() answers in Spanish.
import { CONFIG } from './config.js';

const pick = (l) => (l === 'en' ? 'en' : 'es');
let LANG = pick(CONFIG.lang);
let EN = {};

/** 'es' | 'en'. */
export const lang = () => LANG;
/** For tests and tools: switch before rendering (module-level labels are read when their module loads). English also needs useEnglish. */
export const setLang = (l) => { LANG = pick(l); };
/** The English dictionary (the export of i18n-en.js). */
export const useEnglish = (dict) => { EN = dict || {}; };
/** Locale for Intl / toLocale*: 'es' keeps what the Spanish edition always used. */
export const locale = () => (LANG === 'en' ? 'en-US' : 'es');
/** Locale for the browser's speech recognition. */
export const speechLocale = () => (LANG === 'en' ? 'en-US' : 'es-MX');

const fillVars = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));

/** The text in the current language. Spanish texts missing from the dictionary stay Spanish (the tests list them). */
export function tx(es, vars) {
  const s = LANG === 'en' && Object.hasOwn(EN, es) ? EN[es] : es;
  return vars ? fillVars(s, vars) : s;
}

/** Plural: `one` when n is 1, `many` otherwise; {n} is the number. */
export const txn = (n, one, many, vars = {}) => tx(n === 1 ? one : many, { n, ...vars });

/** True when the English dictionary has this Spanish text (tests). */
export const hasEn = (es) => Object.hasOwn(EN, es);
