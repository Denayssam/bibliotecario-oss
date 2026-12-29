// The Worker of the public edition imports this first (index-core.js), so the MCP door's labels, read when their modules load,
// come out in English when CONFIG.lang is 'en'. The full edition's Worker (index.js) never imports it: Spanish only, no dictionary
// in its bundle. A bundle is fixed at deploy time, so here the dictionary rides along in both languages.
import { EN } from '../../public/i18n-en.js';
import { lang, useEnglish } from '../../public/i18n.js';

if (lang() === 'en') useEnglish(EN);
