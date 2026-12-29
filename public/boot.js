// Entry of the web in the public edition (index.html loads /boot.js, conectar.html /boot.js?page=conectar): the English
// dictionary first, when the language is English, and only then the page's own module, so every screen (and the labels its
// module reads when it loads) speaks English from the first paint. Spanish skips the dictionary. A static import of the page
// would not wait: sibling modules don't wait for a top-level await.
import { loadLang } from './i18n-load.js';

await loadLang();
await (new URL(import.meta.url).searchParams.get('page') === 'conectar' ? import('./conectar.js') : import('./app.js'));
