// Settings of this deployment, in one place: the web, the Worker (wrangler bundles this file through dates.js) and tools/ read it.
// `npm run setup` writes it for you; it holds no secret, so it is committed with your fork.
export const CONFIG = {
  // Your own domain on Firebase Hosting, if you add one: Google sign-in then runs there, same-origin (docs/INSTALL.md).
  // '' = none: sign-in uses Firebase's default authDomain (<project>.firebaseapp.com).
  appHost: '',
  // Your Cloudflare Worker (the MCP door), without a trailing slash.
  api: 'https://bibliotecario.YOUR-SUBDOMAIN.workers.dev',
  // A calendar day is this zone's day (IANA name, for example 'America/Mexico_City' or 'Europe/Madrid').
  timeZone: 'UTC',
  // GitHub repo (owner/name) of a markdown vault that source lines link to; '' = none.
  vaultRepo: '',
  // Language of the web and of the MCP door: 'es' (Spanish) or 'en' (English). `npm run setup -- --lang en` writes it.
  lang: 'es',
};

/** True on the configured domain: Google sign-in runs there, same-origin (authDomain = that domain). Elsewhere Firebase's default. */
export const sameOriginAuth = (hostname) => Boolean(CONFIG.appHost) && hostname === CONFIG.appHost;
