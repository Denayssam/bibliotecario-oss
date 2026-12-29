// Bibliotecario — the team's private board of apps, tasks and bugs.
// Static, no build step. Firebase config comes from Hosting's reserved /__/firebase/init.json.
// This file is the core (login, menu, router and the core screens). The extra screens and services of an edition register from extras.js.
import { reportErrorsAs, reportError, takeFailures, loadNotice } from './error-report.js';
import { scrollMemory } from './scroll-memory.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  onAuthStateChanged, signOut, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import { collection, doc } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { openDb, readDocs, readDoc, onFresh, clearDeviceCache, baseOf, forget } from './data.js';
import { $, el, translateStatic } from './ui.js';
import { sameOriginAuth } from './config.js';
import { renderNotePhoto } from './note-photo.js';
import { renderTasks } from './tasks.js';
import { openTask } from './task-page.js';
import { renderBrief } from './brief.js';
import { renderDecide } from './decide.js';
import { compareProjects } from './project-rules.js';
import { icon } from './icons.js';
import { loadGsap, settleIn } from './motion.js';
import { initShortcuts } from './shortcuts.js';
import { renderWeek } from './week.js';
import { renderBugsPage } from './bugs.js';
import { NAV_GROUPS, BAR_TABS, tabOf, backSection, resolveLegacy, parseFallosRest } from './nav-rules.js';
import { usePeople } from './people-rules.js';
import { inSpace, useSpace, spaceAllows, SPACE_NAV, SPACE_TABS } from './space-rules.js';
import { enterSpace, renderSpaceHome } from './space.js';
import { renderTeam } from './team.js';
import * as extras from './extras.js';
import { tx, lang, locale } from './i18n.js';

const EMAIL_KEY = 'bibliotecario.emailForSignIn';
const SYNC_STALE_HOURS = 36; // the nightly task runs every 24 h
const state = { projects: [], db: null, user: null, syncMeta: null };
const ctx = () => ({ db: state.db, user: state.user, projects: state.projects, syncMeta: state.syncMeta });
/** Public edition: the team lives at the root of Firestore, with the same screens a space has (space-rules.js). */
const CORE = extras.edition === 'core';
let bellPending = false; // an old address (#/control/avisos) asked for the bell to open once the final address is shown

function showScreen(id) {
  for (const s of ['boot', 'view-login', 'view-app']) $(s).hidden = s !== id;
  $('search-fab').hidden = id !== 'view-app' || CORE; // the search lives in extras.js
  $('bell-btn').hidden = id !== 'view-app' || Boolean(inSpace());
}

// ---------- auth ----------
async function boot() {
  // A browser may still hold an older index.html in cache (before the 5-tab bar and the back button): fetch a fresh copy once.
  if (!$('nav-groups') || !$('nav-tabs') || !$('nav-back') || !$('bell-btn') || $('more-sheet') || document.documentElement.dataset.style !== 'v2') {
    if (new URLSearchParams(location.search).get('fresh') !== 'v15') location.replace(`/?fresh=v15${location.hash}`);
    return;
  }
  // The menu (sidebar, phone bar and section screens) comes from nav-rules.js; icons live in icons.js and the HTML only marks where they go.
  buildNav();
  translateStatic(document);
  for (const slot of document.querySelectorAll('[data-icon]')) slot.replaceChildren(icon(slot.dataset.icon));
  $('search-open').hidden = CORE;
  // GSAP starts loading now, without waiting for anything and without blocking the first paint.
  // The "Apariencia" panel was removed: drop what it had saved in this browser.
  try { localStorage.removeItem('bibliotecario.apariencia'); } catch { /* storage blocked */ }
  loadGsap();
  const config = await fetch('/__/firebase/init.json').then((r) => r.json());
  const app = initializeApp(sameOriginAuth(location.hostname) ? { ...config, authDomain: location.hostname } : config); // same-origin sign-in (config.js)
  // Session kept on the device until "Cerrar sesión" (Firebase refresh tokens do not expire by themselves).
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  auth.languageCode = lang();
  state.db = openDb(app);

  if (isSignInWithEmailLink(auth, location.href)) {
    await completeEmailLink(auth);
  }

  getRedirectResult(auth).catch((err) => { $('login-msg').textContent = googleError(err); });
  $('google-signin').addEventListener('click', () => signInWithGoogle(auth));
  $('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    requestLink(auth);
  });
  state.signOut = () => signOutAndForget(auth);
  $('sign-out').addEventListener('click', state.signOut);
  onFresh(dataChanged);
  $('nav-back').addEventListener('click', () => scrolls.markBack()); // the bar's back arrow also returns to where the list was
  window.addEventListener('bibliotecario:retry', () => route()); // "Reintentar" of the load notice (error-report.js)
  initPasteLink(auth);
  extras.startExtras(ctx, state, dataChanged);
  initShortcuts(() => Boolean(state.user));

  onAuthStateChanged(auth, async (user) => {
    state.user = null;
    if (!user) { extras.extrasSignedOut(); showScreen('view-login'); return; }
    try {
      await loadPeople(state.db);
      if (CORE) { useSpace({ id: null, name: 'Bibliotecario', core: true }); buildNav(); } // the team of this deployment, at the root
    } catch (err) {
      if (err.code !== 'permission-denied') throw err;
      // The rules only let the root team read members/. Someone of another team works inside its own space (space.js); anyone else is out.
      const root = CORE ? null : await enterSpace(state.db, user); // the public edition has no spaces
      if (!root) {
        await signOut(auth);
        $('login-msg').textContent = tx('Ese correo no tiene acceso. Pide que te inviten.');
        return;
      }
      state.db = root;
      forget('members');
      await loadPeople(root);
      buildNav();
    }
    if (inSpace()) for (const node of document.querySelectorAll('.foot-link')) node.remove();
    state.user = user;
    $('user-info').textContent = user.email;
    reportErrorsAs(user);
    await loadData(state.db);
    showScreen('view-app');
    window.removeEventListener('hashchange', route);
    window.addEventListener('hashchange', route);
    route();
    if (inSpace()) return;
    extras.extrasSignedIn(ctx, user);
  });
}

/** Main way in. Popup first; where popups do not work (some installed-app cases) the same flow runs as a redirect. */
async function signInWithGoogle(auth) {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const btn = $('google-signin');
  btn.disabled = true;
  $('login-msg').textContent = '';
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(err.code)) {
      await signInWithRedirect(auth, provider);
      return;
    }
    $('login-msg').textContent = googleError(err);
  } finally {
    btn.disabled = false;
  }
}

function googleError(err) {
  if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(err.code)) return '';
  if (err.code === 'auth/operation-not-allowed') return tx('Entrar con Google aún no está activado. Usa el enlace por correo.');
  return tx('No se pudo entrar con Google ({code}). Prueba con el enlace por correo.', { code: err.code || 'error' });
}

/** "Cerrar sesión" also wipes what this device kept for speed (Firestore cache + Worker answers). */
async function signOutAndForget(auth) {
  extras.extrasSignedOut({ forget: true });
  await signOut(auth);
  await clearDeviceCache(baseOf(state.db));
  location.replace('/');
}

async function requestLink(auth) {
  const email = $('login-email').value.trim().toLowerCase();
  const msg = $('login-msg');
  $('login-submit').disabled = true;
  try {
    await sendSignInLinkToEmail(auth, email, { url: `${location.origin}/`, handleCodeInApp: true });
    try { localStorage.setItem(EMAIL_KEY, email); } catch { /* private mode */ }
    msg.textContent = tx('Listo. Revisa tu correo y abre el enlace en este mismo navegador.');
  } catch (err) {
    msg.textContent = err.code === 'auth/quota-exceeded'
      ? tx('Se acabaron los enlaces por correo de hoy (límite del plan gratis). Entra con Google.')
      : tx('No se pudo enviar el enlace ({code}).', { code: err.code || 'error' });
  } finally {
    $('login-submit').disabled = false;
  }
}

/**
 * Installed app (iPhone home screen): the e-mail link opens in Safari, which has its own storage,
 * so the app stays signed out. Here the user pastes the link and the app signs in by itself.
 */
function initPasteLink(auth) {
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  if (!standalone) return;
  $('paste-form').hidden = false;
  $('paste-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const link = $('paste-link').value.trim();
    let email = $('login-email').value.trim().toLowerCase();
    try { email ||= localStorage.getItem(EMAIL_KEY) || ''; } catch { /* private mode */ }
    if (!email) { $('login-msg').textContent = tx('Escribe arriba tu correo y luego pega el enlace.'); return; }
    if (!isSignInWithEmailLink(auth, link)) { $('login-msg').textContent = tx('Ese no parece el enlace del correo. Cópialo completo.'); return; }
    try {
      await signInWithEmailLink(auth, email, link);
      try { localStorage.removeItem(EMAIL_KEY); } catch { /* ignore */ }
    } catch (err) {
      $('login-msg').textContent = tx('El enlace no sirvió ({code}). Pide uno nuevo.', { code: err.code || 'error' });
    }
  });
}

async function completeEmailLink(auth) {
  let email = null;
  try { email = localStorage.getItem(EMAIL_KEY); } catch { /* private mode */ }
  if (!email) {
    // Link opened on another device/browser: ask for the address again via the form.
    showScreen('view-login');
    $('login-msg').textContent = tx('Confirma tu correo para terminar de entrar.');
    email = await new Promise((resolve) => {
      $('login-form').addEventListener('submit', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        resolve($('login-email').value.trim().toLowerCase());
      }, { once: true, capture: true });
    });
  }
  try {
    await signInWithEmailLink(auth, email, location.href);
    try { localStorage.removeItem(EMAIL_KEY); } catch { /* ignore */ }
  } catch (err) {
    $('login-msg').textContent = tx('El enlace no sirvió ({code}). Pide uno nuevo.', { code: err.code || 'error' });
  }
  history.replaceState(null, '', '/');
}

// ---------- data ----------
const setPeople = (snap) => usePeople(snap.docs.map((d) => ({ ...d.data(), email: d.id })));
/** The team (people-rules.js) before anything else: names and roles come from it. */
const loadPeople = async (db) => setPeople(await readDocs(collection(db, 'members'), 'members'));

async function loadData(db) {
  // From the device cache when there is one (data.js); the server answer arrives behind and repaints.
  const [snap, meta] = await Promise.all([
    readDocs(collection(db, 'projects'), 'projects'),
    extras.readsSyncMeta ? readDoc(doc(db, 'meta', 'sync'), 'meta') : null,
  ]);
  setProjects(snap);
  showSyncStatus(meta?.exists() ? meta.data() : {});
}

const setProjects = (snap) => {
  const rows = snap.docs.map((d) => d.data());
  state.projects = (inSpace() ? rows.map((p) => ({ ...p, status: 'Active', slug: p.repo, vault: p.repo ? { repo: `https://github.com/${p.repo}` } : {} })) : rows).sort(compareProjects);
};

/** Fresher data arrived in the background: repaint the current page in place, unless the user is typing in it. */
let repaintTimer = null;
function dataChanged(key, value) {
  if (key === 'members') setPeople(value);
  if (key === 'projects') setProjects(value);
  if (key === 'meta') showSyncStatus(value.exists() ? value.data() : {});
  clearTimeout(repaintTimer);
  repaintTimer = setTimeout(() => { if (!$('view-app').hidden && !typingInView()) route({ refresh: true }); }, 150);
}

function typingInView() {
  const view = $('content');
  const a = document.activeElement;
  if (view.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  return [...view.querySelectorAll('textarea, input:not([type]), input[type="text"], input[type="search"]')].some((i) => i.value.trim());
}

/** Sidebar line + banner. The nightly task writes status 'failed' when a step fails. */
function showSyncStatus(m) {
  state.syncMeta = m;
  extras.extrasSyncMeta(m);
  const syncedAt = m.synced_at?.toDate?.() || null;
  const failedAt = m.status === 'failed' ? m.failed_at?.toDate?.() : null;
  const stale = syncedAt && Date.now() - syncedAt.getTime() > SYNC_STALE_HOURS * 3600e3;
  const when = (d) => d.toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
  let alert = '';
  if (failedAt) {
    alert = tx('Sync: falló el {when}{step}. Datos del {data}.', { when: when(failedAt), step: m.failed_step ? ` (${m.failed_step})` : '', data: syncedAt ? when(syncedAt) : '—' });
  } else if (stale) {
    alert = tx('Sync: atrasado. Última vez el {when}; la tarea nocturna no ha corrido.', { when: when(syncedAt) });
  }
  $('sync-info').textContent = alert || (syncedAt ? `Sync: ${when(syncedAt)}` : '');
  $('sync-info').classList.toggle('sync-bad', Boolean(alert));
  $('sync-alert').textContent = alert;
  $('sync-alert').hidden = !alert;
}

// ---------- router ----------
/** The core screens. The extra ones (extras.js) are checked first; then these; the home route last (also for unknown addresses). */
const CORE_ROUTES = [
  { re: /^#\/tareas$/, nav: 'tasks', render: (v) => renderTasks(v, ctx()) },
  { re: /^#\/tarea\/([A-Za-z0-9_-]+)$/, nav: 'tasks', render: (v, m) => openTask(v, ctx(), m[1]) },
  { re: /^#\/resumen$/, nav: 'brief', render: (v) => renderBrief(v, ctx()) },
  { re: /^#\/decidir(?:\/[A-Za-z0-9_-]+)?(?:\?.*)?$/, nav: 'brief', render: (v) => renderDecide(v, ctx(), location.hash) },
  { re: /^#\/foto\/([A-Za-z0-9_-]+)$/, nav: 'notes', render: (v, m) => renderNotePhoto(v, ctx(), m[1]) },
  { re: /^#\/semana(?:\/(\d{4}-\d{2}-\d{2}))?$/, nav: 'week', render: (v, m) => renderWeek(v, ctx(), m[1] || '') },
  { re: /^#\/equipo$/, nav: 'team', render: (v) => renderTeam(v, ctx()) },
  // The full edition shows Fallos inside its Centro de control (extras.js matches this address first); the core shows the list alone.
  { re: /^#\/control\/fallos(?:\/(.+))?$/, nav: 'control-fallos', render: (v, m) => renderBugsPage(v, ctx(), parseFallosRest(m[1] || '')) },
];
const reloadApps = async () => { forget('projects'); await loadData(state.db); route(); };
const HOME = extras.homeRoute?.(ctx) || { re: /^(#\/?)?$/, nav: 'home', render: (v) => renderSpaceHome(v, ctx(), reloadApps, state.signOut) };
const ROUTES = [...extras.extraRoutes(ctx, state), ...CORE_ROUTES, HOME];

/**
 * Each render gets its own container: a slow render of a page the user already left writes into a detached
 * node instead of over the new page. A background refresh renders off-screen and swaps in when done
 * (no skeleton flash, scroll kept).
 */
let routeSeq = 0;
const SPACE_HOME = { nav: 'home', render: (v) => renderSpaceHome(v, ctx(), reloadApps, state.signOut) };
const matchRoute = (hash) => (inSpace() && !spaceAllows(hash) ? { r: SPACE_HOME, m: [] } : null) || ROUTES.map((r) => ({ r, m: hash.match(r.re) })).find((x) => x.m) || { r: ROUTES.at(-1), m: [] };
/** The menu entry a route lights up (its `nav` can depend on the address: the tabs of the Centro de control). */
const navOf = ({ r, m }) => (typeof r.nav === 'function' ? r.nav(m) : r.nav);

const scrolls = scrollMemory();
window.addEventListener('popstate', () => scrolls.markBack()); // the browser's back / forward

function route({ refresh = false } = {}) {
  const hash = location.hash;
  const legacy = resolveLegacy(hash);
  if (legacy) { // an old address: go to the new one without leaving the old in the history (the back button keeps working)
    bellPending = legacy.bell;
    location.replace(legacy.to);
    return;
  }
  const match = matchRoute(hash);
  const navKey = navOf(match);
  const tab = inSpace() ? navKey : tabOf(navKey);
  for (const a of document.querySelectorAll('[data-nav]')) {
    if (a.dataset.nav === navKey) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  for (const t of document.querySelectorAll('.nav-tab')) {
    if (t.dataset.tab === tab) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  }
  const back = inSpace() ? null : backSection(hash);
  $('nav-back').hidden = !back;
  if (back) { $('nav-back').href = `#/s/${back.id}`; $('nav-back').setAttribute('aria-label', tx('Volver a {where}', { where: back.label })); }
  if (bellPending && !refresh) { bellPending = false; setTimeout(() => window.dispatchEvent(new CustomEvent('bell:open')), 0); }
  const content = $('content');
  const restoreY = refresh ? 0 : scrolls.go(hash, window.scrollY);
  const view = el('div', { class: refresh ? 'view settled' : 'view', 'data-hash': hash });
  const seq = ++routeSeq;
  takeFailures(); // only what fails while THIS screen loads is shown on it
  if (!refresh) {
    content.replaceChildren(view);
    window.scrollTo(0, 0);
  }
  Promise.resolve(match.r.render(view, match.m)).then(() => {
    const failed = takeFailures();
    if (failed.length && seq === routeSeq) view.prepend(loadNotice(failed));
    if (!refresh && restoreY && seq === routeSeq) window.scrollTo(0, restoreY);
    if (!refresh && seq === routeSeq && !view.classList.contains('v2-view')) settleIn(view); // skeleton -> content, softly (v2 screens have their own entrance)
    if (!refresh || seq !== routeSeq) return;
    const y = window.scrollY;
    content.replaceChildren(view);
    window.scrollTo(0, y);
  }).catch((err) => {
    console.error(err);
    reportError(err);
    if (refresh || seq !== routeSeq) return;
    view.replaceChildren(el('div', { class: 'tn-error', role: 'alert' }, el('p', {}, tx('No se pudo cargar esta sección. Revisa tu conexión.')),
      el('button', { type: 'button', class: 'ghost', onclick: () => route() }, tx('Reintentar'))));
  });
}

// ---------- menu (nav-rules.js is the one source: sidebar, phone tab bar and section screens) ----------
function navLink(item) {
  return el('a', { class: 'nav-item', href: item.href, 'data-nav': item.id }, el('span', { class: 'ico' }, icon(item.icon)), el('span', {}, item.label));
}

/** Sidebar: the groups with their small titles. The phone shows instead the five tabs of BAR_TABS, which only navigate. */
function buildNav() {
  const groups = inSpace() ? [{ id: 'space', label: inSpace().name, items: SPACE_NAV }] : NAV_GROUPS;
  $('nav-groups').replaceChildren(...groups.map((g) => el('div', { class: 'nav-group', 'data-group': g.id },
    g.label ? el('p', { class: 'nav-group-title' }, g.label) : null,
    g.items.map((i) => navLink(i)))));
  $('nav-tabs').replaceChildren(...(inSpace() ? SPACE_TABS : BAR_TABS).map((t) => el('a', { class: 'nav-item nav-tab', href: t.href, 'data-tab': t.id },
    el('span', { class: 'ico' }, icon(t.icon)), el('span', {}, t.label))));
}

// Installable app (PWA). The worker never caches app code, so updates are immediate.
if ('serviceWorker' in navigator) navigator.serviceWorker.register(lang() === 'en' ? '/sw.js?lang=en' : '/sw.js').catch(() => {});

boot().catch((err) => {
  console.error(err);
  reportError(err);
  $('boot').replaceChildren(el('div', { class: 'tn-error', role: 'alert' }, el('p', {}, tx('No se pudo iniciar. Revisa tu conexión.')),
    el('button', { type: 'button', class: 'ghost', onclick: () => location.reload() }, tx('Reintentar'))));
});
