// Login of the Claude connector (worker/src/mcp.js): the Worker redirects here with ?req=; the owner signs in with
// Google (same Firebase project and session as the web), approves, and the Worker returns the code for Claude.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  onAuthStateChanged, signOut, GoogleAuthProvider, signInWithPopup,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import { AI_API } from './ai.js';
import { sameOriginAuth } from './config.js';
import { translateStatic } from './ui.js';
import { tx, lang } from './i18n.js';

const $ = (id) => document.getElementById(id);
const reqId = new URLSearchParams(location.search).get('req');
const say = (text) => { $('msg').textContent = text; };
translateStatic(document);

const config = await fetch('/__/firebase/init.json').then((r) => r.json());
const app = initializeApp(sameOriginAuth(location.hostname) ? { ...config, authDomain: location.hostname } : config);
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
auth.languageCode = lang();

const info = reqId ? await fetch(`${AI_API}/oauth/request?req=${encodeURIComponent(reqId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
if (!info) {
  $('who').textContent = tx('Este enlace venció. Vuelve a Claude y pulsa conectar otra vez.');
} else {
  $('google-signin').addEventListener('click', async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try { await signInWithPopup(auth, provider); } catch (err) { say(err.code === 'auth/popup-blocked' ? tx('Permite las ventanas emergentes y vuelve a intentar.') : tx('No se pudo entrar con Google.')); }
  });
  $('cancel').addEventListener('click', () => { say(tx('Cancelado. Puedes cerrar esta pestaña.')); $('approve').hidden = $('cancel').hidden = $('read-only').hidden = true; });
  onAuthStateChanged(auth, async (user) => {
    $('google-signin').hidden = Boolean(user);
    $('approve').hidden = $('cancel').hidden = $('read-only').hidden = !user;
    if (!user) { $('who').textContent = tx('{client} quiere entrar a Bibliotecario. Entra con la cuenta de Google de tu invitación.', { client: info.client }); return; }
    $('who').textContent = tx('{client} ({host}) quiere leer las apps, tareas, notas y fallos, y escribir en ellos como {email}. Puedes desconectarlo cuando quieras en Equipo.', { client: info.client, host: info.redirectHost, email: user.email });
    $('approve').onclick = async () => {
      $('approve').disabled = true;
      say(tx('Autorizando…'));
      try {
        const res = await fetch(`${AI_API}/oauth/complete`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ req: reqId, idToken: await user.getIdToken(true), refreshToken: user.refreshToken, readOnly: $('read-only-box').checked }),
        });
        const out = await res.json();
        if (res.status === 401) { await signOut(auth); say(tx('Ese correo no tiene acceso.')); return; } // el Worker revisa el equipo
        if (!res.ok) throw new Error(out.error);
        location.replace(out.redirect);
      } catch (err) { say(tx('No se pudo autorizar ({why}). Vuelve a Claude y conecta de nuevo.', { why: err.message })); $('approve').disabled = false; }
    };
  });
}
