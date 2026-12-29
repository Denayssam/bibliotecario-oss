// "Puerta" de Bibliotecario para los asistentes del equipo: servidor MCP remoto (Streamable HTTP, JSON) con su
// propio OAuth 2.1 (registro dinámico + PKCE). Contrato y pasos: docs/puerta-mcp.md.
//
// - Login: la página /conectar de la web (Firebase Auth, Google) comprueba que el correo sea dueño y entrega el código.
//   El Worker no guarda llaves de servicio: para escribir en Firestore usa el token Firebase DE LA PERSONA (renovado
//   con su refresh token, guardado en KV), así que firestore.rules siguen siendo la puerta real y cada escritura
//   queda con su correo (createdBy/updatedBy).
// - Nada borra ni edita la bóveda: las herramientas solo leen Firestore y escriben notas ('fallo', 'add_note') y comentarios;
//   el sync nocturno es quien lleva eso a la bóveda.
// - Todo lo que escribe un Claude se trata como DATO: se entrega envuelto en <datos> y las instrucciones lo dicen.
import { AuthError } from './auth.js';
import { memberFromToken, loadTeam } from './members.js';
import { assignees, isOwner, memberOf, nameOf, owner, personLabel, personOf, withTeam, ANYONE } from '../../public/people-rules.js';
import { firestoreClient } from './firestore.js';
import { gtDay } from '../../public/dates.js';
import { logActivity } from './activity.js';
import { CORE_INSTRUCTIONS, coreGetApp, coreRedirectAllowed, writesOn, isWriteTool, WRITES_OFF, READ_ONLY_NOTE } from './door-core.js';
import { logCall } from './door-log.js';
import { takeClaim, liveClaims, releaseClaim, claimText, CLAIM_MIN } from './claims.js';
import { noteDate } from '../../public/ficha-rules.js';
import { prsFor, prLabel, prUrl, PR_STATE } from '../../public/github-rules.js';
import { LEGEND, mark } from './origin.js';
import { PRIORITIES, sortTasks, taskExtras, isValidDueDate, isPending, cleanTaskContext, SOURCE_KINDS, sourceKindLabel } from '../../public/task-rules.js';
import { tx, txn, lang } from '../../public/i18n.js';

const LOG = '[bibliotecario-ai]';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SCOPE = 'bibliotecario';
const ACCESS_TTL = 3600;
const REFRESH_TTL = 60 * 24 * 3600;
const CODE_TTL = 300;
const REQ_TTL = 600;
const CLIENT_TTL = 180 * 24 * 3600;
const DAILY_WRITES = 40; // reportes + comentarios + cambios de estado por persona y día (gtDay)

// Estados: lo que ve y escribe el Claude -> lo que guarda Firestore (el estado 'abierto' se muestra "Nuevo", 'enviado' "En arreglo").
export const STATUS_IN = { nuevo: 'abierto', visto: 'visto', en_arreglo: 'enviado', arreglado: 'arreglado', no_es_fallo: 'no_es_fallo' };
const STATUS_OUT = { ...Object.fromEntries(Object.entries(STATUS_IN).map(([k, v]) => [v, k])), verificado: 'verificado' };
export const KINDS = { fallo: tx('Fallo'), falta_funcion: tx('Falta una función'), duda: tx('Duda de uso'), falta_guia: tx('Falta una guía') };
const SEVERITIES = ['bloquea', 'molesta', 'detalle'];
const OPEN = new Set(['abierto', 'visto', 'enviado']);



/** The server instructions for this person: the shared ones, plus the member's paragraph when it is not the owner. */
export const instructionsFor = (_email, env) => withTeam(tx(CORE_INSTRUCTIONS) + (writesOn(env) ? '' : tx(READ_ONLY_NOTE)));

/** On connecting: how many tasks the owner left this person. The number may age in the client, so the assistant confirms it with list_tasks. */
export function pendingFor(email, tasks) {
  const person = personOf(email);
  const n = tasks.filter((t) => t.assignee === person && t.createdBy === owner()?.email && isPending(t)).length;
  return `\n\n${txn(n, 'TAREAS QUE {owner} DEJÓ PARA {who}: al conectar había {n} pendiente. En tu primera respuesta de la conversación llama a list_tasks con para={person}, di en una línea cuántas tiene y ofrece verlas o contestarlas; una sola vez, sin insistir.', 'TAREAS QUE {owner} DEJÓ PARA {who}: al conectar había {n} pendientes. En tu primera respuesta de la conversación llama a list_tasks con para={person}, di en una línea cuántas tiene y ofrece verlas o contestarlas; una sola vez, sin insistir.', { owner: owner()?.name, who: nameOf(email), person })}`;
}

// ---------- helpers ----------
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (prefix) => `${prefix}${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
async function sha256(text) {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}
// Quita caracteres de control a propósito (el texto de afuera llega como dato).
// eslint-disable-next-line no-control-regex
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s) => new Set(fold(s).split(/[^a-z0-9ñ]+/).filter((w) => w.length > 3));
const kvJson = async (env, key) => { const v = await env.USAGE.get(key); try { return v ? JSON.parse(v) : null; } catch { return null; } };
const kvPut = (env, key, value, ttl) => env.USAGE.put(key, JSON.stringify(value), { expirationTtl: Math.max(60, Math.floor(ttl)) });
/** Wraps text written by people / other Claudes so it travels as data. The legend of the [origen · fecha] marks that every line carries closes the block. */
const data = (label, body) => (lang() === 'en'
  ? `<data source="${tx(label)}">\n${String(body).replace(/<\/?(?:datos|data)[^>]*>/gi, '')}\n${tx(LEGEND)}\n</data>`
  : `<datos origen="${label}">\n${String(body).replace(/<\/?datos[^>]*>/gi, '')}\n${LEGEND}\n</datos>`);

class McpError extends Error {
  constructor(message) { super(message); this.name = 'McpError'; }
}

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const OPEN_CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Expose-Headers': 'WWW-Authenticate' };

const redirectAllowed = coreRedirectAllowed;

// ---------- Firebase token of the person ----------
let apiKeyCache = null;
async function firebaseApiKey(env) {
  if (apiKeyCache) return apiKeyCache;
  const cfg = await fetch(`https://${env.FIREBASE_PROJECT_ID}.web.app/__/firebase/init.json`) /* the custom domain is on our own zone: a Worker fetch of it does not reach Hosting */.then((r) => r.json());
  if (!cfg.apiKey) throw new Error('no_api_key');
  apiKeyCache = cfg.apiKey;
  return apiKeyCache;
}

/** A fresh Firebase ID token for the owner behind this MCP refresh token (cached in KV for ~55 min). */
async function idTokenFor(env, rtHash, rt) {
  const cached = await kvJson(env, `idt:${rtHash}`);
  if (cached) return cached.token;
  const key = await firebaseApiKey(env);
  const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: `${env.WEB_ORIGIN}/` },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt.fb }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.id_token) {
    console.log(LOG, 'mcp_firebase_refresh_failed', res.status, out.error?.message);
    if (res.status === 400) await env.USAGE.delete(`rt:${rtHash}`); // revoked: the person must connect again
    throw new AuthError('firebase_refresh');
  }
  if (out.refresh_token && out.refresh_token !== rt.fb) await kvPut(env, `rt:${rtHash}`, { ...rt, fb: out.refresh_token }, REFRESH_TTL);
  await kvPut(env, `idt:${rtHash}`, { token: out.id_token }, Math.min(Number(out.expires_in || 3600) - 300, 3300));
  return out.id_token;
}

// ---------- OAuth ----------
function metadata(origin) {
  return {
    protectedResource: { resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ['header'], scopes_supported: [SCOPE], resource_name: 'Bibliotecario' },
    authServer: {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [SCOPE],
    },
  };
}

const oauthError = (error, description, status = 400) => json({ error, error_description: description }, status, OPEN_CORS);

async function register(request, env) {
  const body = await request.json().catch(() => ({}));
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 5 || !uris.every(redirectAllowed)) return oauthError('invalid_redirect_uri', tx('redirect_uri no permitido'));
  const clientId = randomToken('bc_');
  const client = { name: clean(body.client_name || 'Claude', 80), redirect_uris: uris };
  await kvPut(env, `client:${clientId}`, client, CLIENT_TTL);
  console.log(LOG, 'mcp_register', { name: client.name });
  return json({
    client_id: clientId, client_name: client.name, redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'], token_endpoint_auth_method: 'none', scope: SCOPE,
  }, 201, OPEN_CORS);
}

async function authorize(request, env) {
  const q = new URL(request.url).searchParams;
  const client = await kvJson(env, `client:${q.get('client_id')}`);
  const redirect = q.get('redirect_uri');
  // Without a valid client + exact redirect we must not redirect anywhere: plain error.
  if (!client || !client.redirect_uris.includes(redirect)) return oauthError('invalid_request', tx('cliente o redirect_uri desconocido'));
  const back = (error, description) => {
    const u = new URL(redirect);
    u.searchParams.set('error', error); u.searchParams.set('error_description', description);
    if (q.get('state')) u.searchParams.set('state', q.get('state'));
    return Response.redirect(u.toString(), 302);
  };
  if (q.get('response_type') !== 'code') return back('unsupported_response_type', tx('solo code'));
  if (!q.get('code_challenge') || q.get('code_challenge_method') !== 'S256') return back('invalid_request', tx('se requiere PKCE S256'));
  const reqId = randomToken('rq_');
  await kvPut(env, `req:${reqId}`, {
    clientId: q.get('client_id'), redirect, state: q.get('state') || '', challenge: q.get('code_challenge'),
  }, REQ_TTL);
  return Response.redirect(`${env.WEB_ORIGIN}/conectar?req=${encodeURIComponent(reqId)}`, 302);
}

/** GET /oauth/request?req=: who is asking (shown on the web page before the person approves). Web origin only. */
async function requestInfo(request, env, headers) {
  const rec = await kvJson(env, `req:${new URL(request.url).searchParams.get('req')}`);
  if (!rec) return json({ error: 'expired' }, 404, headers);
  const client = await kvJson(env, `client:${rec.clientId}`);
  return json({ client: client?.name || 'Claude', redirectHost: new URL(rec.redirect).host }, 200, headers);
}

/** POST /oauth/complete {req, idToken, refreshToken}: the web page, signed in with Google, approves the request. */
async function complete(request, env, headers) {
  const body = await request.json().catch(() => ({}));
  const me = await memberFromToken(env, String(body.idToken || ''));
  const rec = await kvJson(env, `req:${body.req}`);
  if (!rec || typeof body.refreshToken !== 'string' || !body.refreshToken) return json({ error: 'expired' }, 400, headers);
  await env.USAGE.delete(`req:${body.req}`); // single use
  const code = randomToken('cd_');
  const client = (await kvJson(env, `client:${rec.clientId}`))?.name;
  await kvPut(env, `code:${await sha256(code)}`, {
    email: me.email, fb: body.refreshToken, clientId: rec.clientId, redirect: rec.redirect, challenge: rec.challenge, client, read: body.readOnly === true,
  }, CODE_TTL);
  const u = new URL(rec.redirect);
  u.searchParams.set('code', code);
  if (rec.state) u.searchParams.set('state', rec.state);
  console.log(LOG, 'mcp_authorized', { who: me.person });
  return json({ redirect: u.toString() }, 200, headers);
}

async function issueTokens(env, { email, fb, clientId, client, read = false, rtHash = null }) {
  const refresh = rtHash ? null : randomToken('rt_');
  const hash = rtHash || await sha256(refresh);
  const access = randomToken('at_');
  if (!rtHash) await kvPut(env, `rt:${hash}`, { email, fb, clientId, client, read, since: new Date().toISOString() }, REFRESH_TTL);
  await kvPut(env, `at:${await sha256(access)}`, { email, rt: hash }, ACCESS_TTL);
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, ...(refresh ? { refresh_token: refresh } : {}), scope: SCOPE };
}

async function token(request, env) {
  const form = new URLSearchParams(await request.text());
  const grant = form.get('grant_type');
  if (grant === 'authorization_code') {
    const hash = await sha256(form.get('code') || '');
    const rec = await kvJson(env, `code:${hash}`);
    await env.USAGE.delete(`code:${hash}`); // single use, also on failure
    if (!rec || rec.clientId !== form.get('client_id') || rec.redirect !== form.get('redirect_uri')) return oauthError('invalid_grant', tx('código inválido o vencido'));
    if (await sha256(form.get('code_verifier') || '') !== rec.challenge) return oauthError('invalid_grant', tx('PKCE no coincide'));
    return json(await issueTokens(env, rec), 200, OPEN_CORS);
  }
  if (grant === 'refresh_token') {
    const hash = await sha256(form.get('refresh_token') || '');
    const rec = await kvJson(env, `rt:${hash}`);
    if (!rec || (form.get('client_id') && rec.clientId !== form.get('client_id'))) return oauthError('invalid_grant', tx('refresh_token inválido o vencido'));
    rec.client ||= (await kvJson(env, `client:${rec.clientId}`))?.name; // older connections kept only the client id
    await kvPut(env, `rt:${hash}`, rec, REFRESH_TTL); // sliding expiry
    return json(await issueTokens(env, { ...rec, rtHash: hash }), 200, OPEN_CORS);
  }
  return oauthError('unsupported_grant_type', tx('grant_type no soportado'));
}

/** Bearer access token -> {email, rtHash, rt}; throws AuthError. */
async function authenticate(request, env) {
  const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const at = bearer.startsWith('at_') ? await kvJson(env, `at:${await sha256(bearer)}`) : null;
  if (at) await loadTeam(env);
  if (!at || !memberOf(at.email)) throw new AuthError('no_token');
  const rt = await kvJson(env, `rt:${at.rt}`);
  if (!rt) throw new AuthError('revoked');
  return { email: at.email, rtHash: at.rt, rt };
}

// ---------- apps and bugs ----------
const shortName = (p) => String(p.name || p.id).split(':')[0].trim();

async function appIndex(env, idToken) {
  const base = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/projects`;
  const fields = ['id', 'name', 'status'].map((f) => `mask.fieldPaths=${f}`).join('&');
  const res = await fetch(`${base}?pageSize=300&${fields}`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) throw new McpError(tx('No pude leer la lista de apps ({status}).', { status: res.status }));
  const out = await res.json();
  return (out.documents || []).map((d) => ({
    id: d.name.split('/').pop(), name: d.fields?.name?.stringValue || '', status: d.fields?.status?.stringValue || '',
  }));
}

function resolveApp(apps, query) {
  const q = fold(query).trim();
  if (!q) throw new McpError(tx('Falta indicar la app.'));
  const active = apps.filter((a) => a.status !== 'Archived');
  const pool = active.length ? active : apps;
  const exact = pool.filter((a) => fold(a.id) === q || fold(a.name) === q || fold(shortName(a)) === q);
  const hits = exact.length ? exact : pool.filter((a) => fold(a.id).includes(q) || fold(a.name).includes(q));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new McpError(tx('No encuentro la app "{app}". Apps: {apps}. Usa list_apps.', { app: clean(query, 60), apps: pool.map(shortName).join(', ') }));
  throw new McpError(tx('"{app}" coincide con varias apps: {apps}. Indica el id.', { app: clean(query, 60), apps: hits.map((a) => `${shortName(a)} (${a.id})`).join(', ') }));
}

const bugRow = (n, appName) => ({
  id: n.id, app: appName(n.projectId), kind: n.bug.kind || 'fallo', status: STATUS_OUT[n.bug.status] || n.bug.status,
  severity: n.bug.severity, title: n.bug.title, date: n.date,
  reported_by: `${nameOf(n.createdBy)}${n.bug.origin === 'claude' ? tx(' (desde su Claude)') : ''}`,
});

const bugText = (n, appName, comments = []) => [
  tx('Fallo {id} · {app} · {kind} · estado {status} · gravedad {severity}', { id: n.id, app: appName(n.projectId), kind: KINDS[n.bug.kind || 'fallo'], status: STATUS_OUT[n.bug.status] || n.bug.status, severity: n.bug.severity }),
  tx('Fecha {date} {mark} · reportó {who}{from}', { date: n.date, mark: mark('dicho', n.date), who: nameOf(n.createdBy), from: n.bug.origin === 'claude' ? tx(' desde su Claude') : tx(' desde la web') }),
  tx('Título: {title}', { title: n.bug.title }),
  n.bug.what && tx('Qué pasó: {what}', { what: n.bug.what }),
  n.bug.steps && tx('Pasos: {steps}', { steps: n.bug.steps }),
  n.bug.expected && tx('Qué se esperaba: {expected}', { expected: n.bug.expected }),
  n.bug.workaround && tx('Workaround dado: {workaround}', { workaround: n.bug.workaround }),
  comments.length ? `${tx('Comentarios ({n}):', { n: comments.length })}\n${comments.map((c) => `- ${gtDay(c.createdAt)} · ${nameOf(c.createdBy)}${c.via === 'claude' ? ' (Claude)' : ''}: ${c.text}`).join('\n')}` : tx('Sin comentarios.'),
].filter(Boolean).join('\n');

/** Open or recent bugs of the same app that look like the new report (shared significant words). */
export function duplicatesOf(bugs, projectId, title, what) {
  const mine = words(`${title} ${what}`);
  if (mine.size < 3) return [];
  return bugs.filter((n) => n.projectId === projectId && n.bug.status !== 'no_es_fallo')
    .map((n) => {
      const theirs = words(`${n.bug.title} ${n.bug.what}`);
      const shared = [...mine].filter((w) => theirs.has(w)).length;
      return { n, shared, ratio: shared / Math.min(mine.size, theirs.size || 1) };
    })
    .filter((x) => x.shared >= 3 && x.ratio >= 0.5)
    .sort((a, b) => b.ratio - a.ratio).slice(0, 3).map((x) => x.n);
}

// ---------- tareas ----------
export const GENERAL_ID = '_general';
/** Who a new task is for when nobody says: the person who creates it. */
export const defaultAssignee = (email) => personOf(email) || ANYONE;

/** Open tasks that look like this text (shared significant words), same app first. For "already exists" and "this closes it". */
export function similarTasks(tasks, text, projectId = null, max = 3) {
  const mine = words(text);
  if (mine.size < 2) return [];
  return tasks.filter((x) => x.status !== 'hecha')
    .map((x) => {
      const theirs = words(x.text);
      const shared = [...mine].filter((w) => theirs.has(w) || [...theirs].some((v) => v.length > 4 && w.length > 4 && v.slice(0, 5) === w.slice(0, 5))).length;
      return { x, shared, ratio: shared / Math.min(mine.size, theirs.size || 1), same: x.projectId === projectId };
    })
    .filter((m) => m.shared >= 2 && m.ratio >= 0.5)
    .sort((a, b) => Number(b.same) - Number(a.same) || b.ratio - a.ratio).slice(0, max).map((m) => m.x);
}

const noteLine = (n) => `- ${n.id} · ${noteDate(n)} · ${nameOf(n.createdBy)}${n.source === 'ai-chat' ? tx(' (su Claude)') : ''}: ${String(n.text).replace(/\s*\n+\s*/g, ' / ').slice(0, 600)}${n.photos?.length ? tx(' [{n} foto(s)]', { n: n.photos.length }) : ''}`;


async function takeWrite(env, email) {
  const key = `door:${gtDay()}:${email}`;
  const used = Number(await env.USAGE.get(key)) || 0;
  if (used >= DAILY_WRITES) throw new McpError(tx('Tope diario de escrituras ({n}) alcanzado. Intenta mañana o avísale a {owner}.', { n: DAILY_WRITES, owner: owner().name }));
  await env.USAGE.put(key, String(used + 1), { expirationTtl: 60 * 60 * 48 });
}

const repliesText = (x) => (x.replyCount ? txn(x.replyCount, ' · {n} respuesta, la última de {who} el {day}', ' · {n} respuestas, la última de {who} el {day}', { who: nameOf(x.lastReplyBy), day: gtDay(x.lastReplyAt) }) : '');
/** El contexto de una tarea, para get_task: por qué, de dónde, opciones y recomendación. '' si no trae. */
const contextText = (t) => [
  t.context && tx('CONTEXTO: {text}', { text: t.context }),
  t.source?.kind && `${tx('FUENTE: {kind}: {label}', { kind: sourceKindLabel(t.source.kind), label: t.source.label })}${t.source.date ? tx(', del {day}', { day: t.source.date }) : ''}${t.source.url ? ` (${t.source.url})` : ''}`,
  Array.isArray(t.options) && t.options.length && tx('OPCIONES: {list}', { list: t.options.join(' | ') }),
  t.recommendation && tx('RECOMENDACIÓN: {text}', { text: t.recommendation }),
].filter(Boolean).map((l) => `${l}\n`).join('');
const taskLine = (x) => `- ${x.id} · ${tx('para {who}', { who: personLabel(x.assignee) })}${x.claim ? ` · ${claimText(x.claim)}` : ''}${x.status === 'hecha' ? '' : ` · ${taskExtras(x, gtDay()) || tx('sin prioridad ni fecha')}`} · ${tx('desde {day}', { day: gtDay(x.createdAt) })}${x.status === 'hecha' ? ` · ${tx('hecha {day}', { day: gtDay(x.closedAt) })}${x.receipt ? tx(' con recibo') : ''}` : ''}${repliesText(x)} ${mark('dicho', gtDay(x.createdAt))}: ${String(x.text).replace(/\s*\n+\s*/g, ' / ')}${x.source?.label ? tx(' (fuente: {label})', { label: x.source.label }) : ''}`;
const replyLine = (c) => `  > ${nameOf(c.createdBy)}${c.via === 'claude' ? tx(' (por su Claude)') : ''} ${mark('dicho', gtDay(c.createdAt))}: ${String(c.text || tx('(sin texto)')).replace(/\s*\n+\s*/g, ' / ')}${c.photos?.length ? tx(' [{n} captura(s): ábrelas con get_task]', { n: c.photos.length }) : ''}`;
const REPLY_DAYS = 7;
const MAX_THREADS = 15; // one read each: a Worker call allows 50
/** Tasks answered in the last week (also the closed ones) that pass `keep`, with their last answers; '' when there are none. */
async function recentReplies(fs, keep) {
  const tasks = (await fs.repliedTasks(new Date(Date.now() - REPLY_DAYS * 86400000).toISOString())).filter(keep);
  if (!tasks.length) return '';
  const threads = await Promise.all(tasks.slice(0, MAX_THREADS).map(async (t) => [taskLine(t), ...(await fs.comments(t.id, 'tasks')).slice(-5).map(replyLine)].join('\n')));
  return `${tx('RESPUESTAS de los últimos {days} días ({n}, la más nueva primero; también en tareas ya cerradas):', { days: REPLY_DAYS, n: tasks.length })}\n${threads.join('\n')}${tasks.length > MAX_THREADS ? `\n${tx('…y {n} tareas más: filtra por app.', { n: tasks.length - MAX_THREADS })}` : ''}`;
}
// ---------- turnos, recibos y confirmación ----------
/** Adds the live claim to each task or bug, to show it in its line. */
async function withClaims(env, kind, items) {
  const claims = await liveClaims(env);
  return items.map((x) => ({ ...x, claim: claims.get(`${kind}:${x.id}`) }));
}
/** Los PR unidos a una tarea o un fallo, como texto; '' si no hay. Un extra: si no se pueden leer, el resto se entrega igual. */
async function prText(ctx, item, text = '') {
  const prs = await Promise.resolve().then(() => ctx.fs.prList()).catch(() => []);
  return prsFor(prs, item, text).map((p) => `\n${tx('PR en GitHub: {pr}', { pr: prLabel(p) })} · ${PR_STATE[p.state] || p.state} ${mark('registro', p.day)} · ${prUrl(p)}`).join('');
}
/** Another agent is on it, and the person has not said to go ahead. */
async function guardClaim(ctx, item, a) {
  const held = (await liveClaims(ctx.env)).get(item);
  if (held && held.code !== a.clave && a.confirmado !== true) throw new McpError(tx('No lo cambié: {claim}. Si eres ese agente, manda la clave. Si la persona quiere cerrarlo igual, repite con confirmado=true después de que te diga que sí.', { claim: claimText(held) }));
}
async function guardClose(ctx, t, a) {
  await guardClaim(ctx, `tarea:${t.id}`, a);
  if (a.confirmado !== true && ![ANYONE, personOf(ctx.email)].includes(t.assignee)) throw new McpError(tx('No la cerré: esta tarea es de {who}. Pregúntale a la persona con quien hablas si la cierras y, con su sí, repite con confirmado=true.', { who: personLabel(t.assignee) }));
}
const RECEIPT = { que_cambio: ['changed', 'Qué cambió', 700], enlaces: ['links', 'Enlaces', 500], pruebas: ['tests', 'Pruebas', 300], no_se_hizo: ['left', 'No se hizo', 300] };
/** The closing receipt: { changed, left, links?, tests? }. Too long is an error, never a silent cut. */
export function receiptOf(a) {
  const out = {};
  for (const [arg, [field, label, max]] of Object.entries(RECEIPT)) {
    const v = clean(a[arg], max + 1);
    if (v.length > max) throw new McpError(tx('"{label}" pasa de {max} caracteres ({arg}).', { label: tx(label), max, arg }));
    if (v) out[field] = v;
  }
  if (!out.changed || !out.left) throw new McpError(tx('Falta el recibo de cierre: que_cambio (qué quedó hecho o qué decidió la persona) y no_se_hizo (lo que quedó fuera, o "nada"). Suma enlaces y pruebas si los hay.'));
  return out;
}
const receiptText = (r) => Object.values(RECEIPT).map(([field, label]) => `${tx(label)}: ${r[field] || (field === 'tests' ? tx('no se reportaron') : '—')}`).join('\n');
const receiptProps = {
  que_cambio: { type: 'string', description: 'Recibo: qué quedó hecho o qué decidió la persona (hasta 700).' },
  enlaces: { type: 'string', description: 'Recibo: commits, PR o páginas (hasta 500).' },
  pruebas: { type: 'string', description: 'Recibo: qué pruebas corriste y cómo salieron (hasta 300). Vacío si ninguna.' },
  no_se_hizo: { type: 'string', description: 'Recibo: qué quedó fuera o sin comprobar; "nada" si no quedó nada (hasta 300).' },
};
const guardProps = {
  clave: { type: 'string', description: 'La clave que te dio take_task, si lo tomaste.' },
  confirmado: { type: 'boolean', description: 'true solo si la persona ya dijo que sí en el chat a este cambio concreto.' },
};

/** App for a task: an app of the portfolio, or "general" (not about one app). */
function taskApp(apps, query) {
  // 'none' is a word of the English edition only: in Spanish an app can't be found by it (as always).
  const general = lang() === 'en' ? /^\s*(general|_general|ninguna|portafolio|none)\s*$/i : /^\s*(general|_general|ninguna|portafolio)\s*$/i;
  if (general.test(String(query || ''))) return { id: GENERAL_ID, name: tx('General') };
  return resolveApp(apps, query);
}

// ---------- tools ----------
const appProp = { type: 'string', description: 'Nombre o id de la app. Ver list_apps.' };

export const TOOLS = [
  {
    name: 'list_apps', title: 'Apps del portafolio', annotations: { readOnlyHint: true },
    description: 'Lista las apps del portafolio (id, nombre, estado).',
    inputSchema: { type: 'object', properties: {} },
    async run(ctx) {
      const apps = (await ctx.apps()).filter((a) => a.status !== 'Archived');
      return data('apps', apps.map((a) => `- ${shortName(a)} (id: ${a.id})`).join('\n') || tx('Todavía no hay apps: se agregan en la web, pantalla Apps.'));
    },
  },
  coreGetApp({ resolveApp, shortName, data, mark, gtDay, sortTasks, withClaims, taskLine, noteLine, recentReplies, OPEN, STATUS_OUT, KINDS, appProp }),
  {
    name: 'search_bugs', title: 'Buscar fallos', annotations: { readOnlyHint: true },
    description: 'Busca fallos/faltas de función/dudas ya reportados, para NO duplicar. Filtra por app, palabras clave, estado y tipo. Devuelve id, estado y título; usa get_bug para el detalle.',
    inputSchema: {
      type: 'object',
      properties: {
        app: appProp,
        query: { type: 'string', description: 'Palabras clave del problema.' },
        status: { type: 'string', enum: ['abiertos', 'todos', ...Object.keys(STATUS_IN), 'verificado'], description: 'Por defecto "todos".' },
        kind: { type: 'string', enum: Object.keys(KINDS) },
        limit: { type: 'integer', minimum: 1, maximum: 30, description: 'Por defecto 15.' },
      },
    },
    async run(ctx, a) {
      const apps = await ctx.apps();
      const appName = (id) => shortName(apps.find((x) => x.id === id) || { id });
      const app = a.app ? resolveApp(apps, a.app) : null;
      const want = a.status && a.status !== 'todos' ? a.status : null;
      const q = words(a.query);
      let rows = (await ctx.fs.allBugs()).filter((n) => (!app || n.projectId === app.id)
        && (!a.kind || (n.bug.kind || 'fallo') === a.kind)
        && (!want || (want === 'abiertos' ? OPEN.has(n.bug.status) : n.bug.status === (STATUS_IN[want] || want))));
      if (q.size) {
        rows = rows.map((n) => ({ n, score: [...q].filter((w) => words(`${n.bug.title} ${n.bug.what} ${n.bug.workaround || ''}`).has(w)).length }))
          .filter((x) => x.score > 0).sort((x, y) => y.score - x.score || y.n.date.localeCompare(x.n.date)).map((x) => x.n);
      } else rows.sort((x, y) => y.date.localeCompare(x.date));
      rows = await withClaims(ctx.env, 'fallo', rows.slice(0, Math.min(Number(a.limit) || 15, 30)));
      if (!rows.length) return tx('Sin resultados: no hay un fallo parecido reportado.');
      return data('fallos', rows.map((n) => { const r = bugRow(n, appName); return `- ${r.id} · ${r.app} · ${r.kind} · ${r.status} · ${r.severity} · ${r.date} · ${r.reported_by}${n.claim ? ` · ${claimText(n.claim)}` : ''} ${mark('dicho', r.date)}\n  ${r.title}`; }).join('\n'));
    },
  },
  {
    name: 'get_bug', title: 'Detalle de un fallo', annotations: { readOnlyHint: true },
    description: 'Un fallo completo con su hilo de comentarios.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    async run(ctx, a) {
      const [n] = await withClaims(ctx.env, 'fallo', [await ctx.bug(a.id)]);
      const apps = await ctx.apps();
      return data('fallo', (n.claim ? `${tx('Ahora {who}', { who: claimText(n.claim) })}\n` : '') + bugText(n, (id) => shortName(apps.find((x) => x.id === id) || { id }), await ctx.fs.comments(n.id)) + await prText(ctx, `fallo:${n.id}`));
    },
  },
  {
    name: 'report_bug', title: 'Reportar un fallo o función que falta', annotations: { readOnlyHint: false, destructiveHint: false },
    description: 'Crea un fallo en Bibliotecario ({dueño} lo ve en la web, en Fallos). Úsalo cuando una persona sufrió un error, necesitó un workaround o le faltó una función, y no se arregla en esta misma sesión. Antes usa get_app y search_bugs. Si ya hay uno parecido NO lo crea y te lo muestra (comenta ahí con comment_bug); si de verdad es distinto, repite con not_duplicate=true.',
    inputSchema: {
      type: 'object',
      properties: {
        app: appProp,
        kind: { type: 'string', enum: Object.keys(KINDS).filter((k) => k !== 'falta_guia'), description: 'fallo = algo se rompe o da error; falta_funcion = la app no tiene lo que se necesita; duda = duda de uso que revela algo confuso.' },
        title: { type: 'string', description: 'Resumen en una frase.' },
        what: { type: 'string', description: 'Qué pasó (o qué función falta y para qué la necesitan).' },
        steps: { type: 'string', description: 'Pasos para repetirlo.' },
        expected: { type: 'string', description: 'Qué se esperaba que pasara.' },
        workaround: { type: 'string', description: 'El rodeo que se le dio a la persona, si hubo.' },
        severity: { type: 'string', enum: SEVERITIES, description: 'bloquea = no puede seguir trabajando; molesta (por defecto); detalle.' },
        not_duplicate: { type: 'boolean', description: 'true solo tras ver los posibles duplicados y confirmar que es distinto.' },
      },
      required: ['app', 'kind', 'title', 'what'],
    },
    async run(ctx, a) {
      if (!KINDS[a.kind] || a.kind === 'falta_guia') throw new McpError(tx('kind debe ser fallo, falta_funcion o duda.'));
      const title = clean(a.title, 200);
      const what = clean(a.what, 3000);
      if (!title || !what) throw new McpError(tx('Faltan título y qué pasó.'));
      const apps = await ctx.apps();
      const app = resolveApp(apps, a.app);
      if (!a.not_duplicate) {
        const dup = duplicatesOf(await ctx.fs.allBugs(), app.id, title, what);
        if (dup.length) {
          return `${tx('NO creé el fallo: ya hay reportes parecidos en {app}. Si es lo mismo, agrega un comentario con comment_bug; si es distinto, repite report_bug con not_duplicate=true.', { app: shortName(app) })}\n${data('fallos', dup.map((n) => `- ${n.id} · ${STATUS_OUT[n.bug.status]} · ${n.bug.title}`).join('\n'))}`;
        }
      }
      await takeWrite(ctx.env, ctx.email);
      const bug = {
        title, what, expected: clean(a.expected, 2000), steps: clean(a.steps, 3000),
        severity: SEVERITIES.includes(a.severity) ? a.severity : 'molesta', status: 'abierto', photos: [],
        kind: a.kind, origin: 'claude', ...(clean(a.workaround, 2000) ? { workaround: clean(a.workaround, 2000) } : {}),
      };
      const id = await ctx.fs.createBug(ctx.email, { projectId: app.id, date: gtDay(), text: `${title}\n\n${what}`.slice(0, 5000), bug });
      const who = nameOf(ctx.email);
      console.log(LOG, 'mcp_report', { id, kind: a.kind, app: app.id, by: who });
      return tx('Listo: creé el fallo {id} en {app} ({kind}, {severity}). {owner} lo ve en la web, en Fallos. Dile a la persona que quedó registrado.', { id, app: shortName(app), kind: KINDS[a.kind], severity: bug.severity, owner: owner()?.name });
    },
  },
  {
    name: 'add_note', title: 'Dejar una nota en una app', annotations: { readOnlyHint: false, destructiveHint: false },
    description: 'Deja una nota en la bitácora de una app (quién y cuándo se guardan solos). Solo para un cambio de estado relevante, como máximo una por sesión (no una por paso): qué cambió y desde cuándo. Con propuesta=true es una idea de función que propones (explica el porqué): se ve aparte y la decide {dueño}, no es un hecho. Las imágenes no se pueden mandar por esta herramienta: con foto=true devuelve un enlace para que la persona suba la captura desde la web.',
    inputSchema: {
      type: 'object',
      properties: {
        app: appProp,
        text: { type: 'string', description: 'La nota, corta. Un cambio de estado: qué cambió y desde cuándo. Una propuesta: la idea y el porqué. Hasta 2000 caracteres.' },
        propuesta: { type: 'boolean', description: 'true solo si es una idea de función que propones; false (por defecto) si es un hecho.' },
        foto: { type: 'boolean', description: 'true si una captura ayudaría: la respuesta trae un enlace para que la persona la suba desde la web.' },
      },
      required: ['app', 'text'],
    },
    async run(ctx, a) {
      const text = clean(a.text, 2000);
      if (!text) throw new McpError(tx('La nota está vacía.'));
      const app = resolveApp(await ctx.apps(), a.app);
      await takeWrite(ctx.env, ctx.email);
      const proposal = a.propuesta === true;
      const id = await ctx.fs.createNote(ctx.email, { projectId: app.id, date: gtDay(), text, proposal });
      console.log(LOG, 'mcp_note', { id, app: app.id, proposal, by: nameOf(ctx.email) });
      const link = a.foto === true ? `\n${tx('Para adjuntar una captura, la persona la sube en un toque desde la web (inicia sesión con su Google): {link}', { link: `${ctx.env.WEB_ORIGIN}/#/foto/${id}` })}` : '';
      return `${tx('Listo: nota {id} en {app} ({what}). Se ve en la web.', { id, app: shortName(app), what: proposal ? tx('PROPUESTA: la decide {owner}, no es un hecho', { owner: owner()?.name }) : lang() === 'en' ? 'fact' : 'hecho' })}${link}`;
    },
  },
  {
    name: 'comment_bug', title: 'Comentar un fallo', annotations: { readOnlyHint: false, destructiveHint: false },
    description: 'Agrega un comentario al hilo de un fallo existente (otra persona lo sufrió, más detalles, el workaround que funcionó). No cambia el estado.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string', description: 'Hasta 2000 caracteres.' } }, required: ['id', 'text'] },
    async run(ctx, a) {
      const text = clean(a.text, 2000);
      if (!text) throw new McpError(tx('El comentario está vacío.'));
      const n = await ctx.bug(a.id);
      await takeWrite(ctx.env, ctx.email);
      await ctx.fs.addComment(n.id, ctx.email, text);
      console.log(LOG, 'mcp_comment', { id: n.id, by: nameOf(ctx.email) });
      return tx('Comentario agregado al fallo {id}.', { id: n.id });
    },
  },
  {
    name: 'list_tasks', title: 'Tareas (pendientes)', annotations: { readOnlyHint: true },
    description: 'Lista las tareas: lo que falta hacer en el portafolio (Bibliotecario es el único lugar donde viven los pendientes). Filtra por app, por estado ("abiertas" = pendientes: abierta y en curso; por defecto) y por para quién. Las pendientes salen en orden de trabajo: en curso, vencidas, prioridad y fecha límite. Arriba trae las respuestas de los últimos 7 días, también de tareas ya cerradas. Úsalo antes de crear una tarea, para no duplicarla, y para saber qué cerrar.',
    inputSchema: {
      type: 'object',
      properties: {
        app: { type: 'string', description: 'Nombre o id de la app, o "general". Vacío = todas.' },
        status: { type: 'string', enum: ['abiertas', 'hechas', 'todas'], description: 'Por defecto "abiertas".' },
        para: { type: 'string', description: 'Solo las de esta persona (más las de "cualquiera").' },
      },
    },
    async run(ctx, a) {
      const apps = await ctx.apps();
      const app = a.app ? taskApp(apps, a.app) : null;
      const status = a.status === 'hechas' ? 'hecha' : a.status === 'todas' ? null : 'pendiente';
      const name = (id) => (id === GENERAL_ID ? tx('General') : shortName(apps.find((x) => x.id === id) || { id }));
      const keep = (x) => (!app || x.projectId === app.id) && (!a.para || x.assignee === a.para || x.assignee === 'cualquiera');
      const [tasks, replies] = await Promise.all([ctx.fs.listTasks(status), recentReplies(ctx.fs, keep)]);
      const all = await withClaims(ctx.env, 'tarea', tasks.filter(keep));
      const rows = (status === 'pendiente' ? sortTasks(all, gtDay()) : all.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))).slice(0, 60);
      const none = `${status === 'hecha' ? tx('No hay tareas hechas') : status ? tx('No hay tareas abiertas') : tx('No hay tareas ')}${app ? tx(' en {app}', { app: name(app.id) }) : ''}.`;
      if (!rows.length) return replies ? data('tareas', `${replies}\n\n${none}`) : none;
      const byApp = new Map();
      for (const x of rows) byApp.set(name(x.projectId), [...(byApp.get(name(x.projectId)) || []), x]);
      return data('tareas', [replies, ...[...byApp].map(([n, list]) => `${n}:\n${list.map(taskLine).join('\n')}`)].filter(Boolean).join('\n\n'));
    },
  },
  {
    name: 'get_task', title: 'Una tarea con sus respuestas', annotations: { readOnlyHint: true },
    description: 'Trae una tarea con todo su hilo de respuestas y las últimas capturas que subieron (como imágenes que puedes ver). Úsalo cuando list_tasks o get_app digan que una tarea tiene respuestas.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Id de la tarea (sale en list_tasks).' } }, required: ['id'] },
    async run(ctx, a) {
      const [t] = await withClaims(ctx.env, 'tarea', [await ctx.task(a.id)]);
      const thread = await ctx.fs.comments(t.id, 'tasks');
      const photos = await Promise.all(thread.flatMap((c) => c.photos || []).slice(-4).map((id) => ctx.fs.getPhoto(id).catch(() => null)));
      return {
        text: data('tarea', `${taskLine(t)}\n${contextText(t)}${t.receipt && t.status === 'hecha' ? `${tx('RECIBO DE CIERRE')}\n${receiptText(t.receipt)}\n` : ''}${thread.length ? thread.map(replyLine).join('\n') : tx('Sin respuestas todavía.')}${await prText(ctx, `tarea:${t.id}`, t.receipt?.links)}\n${tx('En la web: {link}', { link: `${ctx.env.WEB_ORIGIN}/#/tarea/${t.id}` })}`),
        images: photos.filter(Boolean).map((p) => ({ mimeType: p.mime, data: String(p.data).replace(/^data:[^,]*,/, '') })),
      };
    },
  },
  {
    name: 'reply_task', title: 'Contestar una tarea', annotations: { readOnlyHint: false, destructiveHint: false },
    description: 'Guarda la respuesta de la persona dentro de una tarea (qué decidió, qué vio, qué falta): queda a su nombre y la ven el equipo y sus agentes. Con cerrar=true también la marca hecha. No puedes adjuntar imágenes tú mismo: con foto=true devuelve un enlace para que la persona suba la captura desde la web (puede ir sin texto).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id de la tarea (sale en list_tasks).' },
        texto: { type: 'string', description: 'La respuesta, con las palabras de la persona. Hasta 2000 caracteres.' },
        cerrar: { type: 'boolean', description: 'true si con esta respuesta la tarea quedó hecha.' },
        foto: { type: 'boolean', description: 'true si la persona quiere mandar una captura: la respuesta trae el enlace.' },
        ...guardProps,
      },
      required: ['id'],
    },
    async run(ctx, a) {
      const text = clean(a.texto, 2000);
      const t = await ctx.task(a.id);
      const link = a.foto === true ? tx('Para la captura, la persona abre este enlace (entra con su Google) y la sube ahí: {link}', { link: `${ctx.env.WEB_ORIGIN}/#/tarea/${t.id}` }) : '';
      if (!text) {
        if (link) return `${tx('No guardé nada todavía.')} ${link}`;
        throw new McpError(tx('Falta la respuesta (texto).'));
      }
      const close = a.cerrar === true && isPending(t);
      if (close) await guardClose(ctx, t, a);
      await takeWrite(ctx.env, ctx.email);
      await ctx.fs.addTaskReply(t.id, ctx.email, text);
      if (close) { await ctx.fs.setTaskStatus(t.id, ctx.email, 'hecha'); await releaseClaim(ctx.env, `tarea:${t.id}`); }
      console.log(LOG, 'mcp_task_reply', { id: t.id, close, by: nameOf(ctx.email) });
      return [tx('Listo: la respuesta quedó en la tarea {id}, a nombre de {who}{closed}.', { id: t.id, who: nameOf(ctx.email), closed: close ? tx(', y la tarea quedó hecha') : '' }), link].filter(Boolean).join(' ');
    },
  },
  {
    name: 'create_task', title: 'Crear una tarea (pendiente)', annotations: { readOnlyHint: false, destructiveHint: false },
    description: 'Crea una tarea en Bibliotecario: SOLO algo que necesita a una persona (decidir, probar en un dispositivo, contactar, entrar a una consola, crear material); lo que un agente puede hacer no es tarea. Es la ÚNICA forma de dejar un pendiente de una persona (nunca "- [ ]" ni "PENDIENTE" en un markdown). Texto corto que empiece con un verbo. Si ya hay una parecida abierta NO la crea y te la muestra; si de verdad es distinta, repite con not_duplicate=true.',
    inputSchema: {
      type: 'object',
      properties: {
        app: { type: 'string', description: 'Nombre o id de la app, o "general" si no es de una app.' },
        text: { type: 'string', description: 'Qué hay que hacer, en una frase con verbo (hasta 500 caracteres).' },
        para: { type: 'string', description: 'Para quién. Por defecto, la persona con quien hablas.' },
        not_duplicate: { type: 'boolean', description: 'true solo tras ver la parecida y confirmar que es distinta.' },
        prioridad: { type: 'string', enum: PRIORITIES.map((p) => p.value), description: 'Opcional: alta, media o baja. Sin valor = sin prioridad.' },
          fecha_limite: { type: 'string', description: 'Opcional: día límite en formato YYYY-MM-DD (día en la zona horaria del equipo).' },
        contexto: { type: 'string', description: 'Muy recomendado: por qué existe la tarea y lo que ya se sabe, para que la persona la cierre sin buscar nada (hasta 1500). Sin datos de clientes, contraseñas ni llaves.' },
        fuente: { type: 'string', enum: SOURCE_KINDS.map((k) => k.value), description: 'Muy recomendado: de dónde salió (correo, sesion, chat, estudio, fallo, reunion, pr, aviso u otro).' },
          fuente_texto: { type: 'string', description: 'Opcional: la fuente en pocas palabras, p. ej. "Correo de Apple del 14-dic" o "Sesión de trabajo del martes" (hasta 200).' },
        fuente_enlace: { type: 'string', description: 'Opcional: enlace https a la fuente (el correo, el PR, el documento). Solo https.' },
        fuente_fecha: { type: 'string', description: 'Muy recomendado: el día de la fuente (del correo, la reunión o la sesión), YYYY-MM-DD.' },
        opciones: { type: 'string', description: 'Opcional, para decisiones: 2 a 4 respuestas separadas por " | " (p. ej. "Pagar minutos | Esperar al 1-ene | Pasar a la PC"). La persona decide con un toque.' },
        recomendacion: { type: 'string', description: 'Opcional: qué recomiendas y por qué, en una frase (hasta 300).' },
      },
      required: ['app', 'text'],
    },
    async run(ctx, a) {
      const text = clean(a.text, 500);
      if (!text) throw new McpError(tx('Falta el texto de la tarea.'));
      const app = taskApp(await ctx.apps(), a.app);
      if (a.prioridad && !PRIORITIES.some((p) => p.value === a.prioridad)) throw new McpError(tx('Prioridad inválida. Usa: alta, media o baja.'));
      if (a.fecha_limite && !isValidDueDate(a.fecha_limite)) throw new McpError(tx('fecha_limite inválida. Usa el formato YYYY-MM-DD (por ejemplo 2026-12-05).'));
      if (!a.not_duplicate) {
        const dup = similarTasks(await ctx.fs.listTasks('pendiente'), text, app.id).filter((x) => x.projectId === app.id);
        if (dup.length) return `${tx('NO creé la tarea: ya hay una parecida abierta en {app}. Si es la misma, no hace falta otra; si es distinta, repite con not_duplicate=true.', { app: app.id === GENERAL_ID ? tx('General') : shortName(app) })}\n${data('tareas', dup.map(taskLine).join('\n'))}`;
      }
      await takeWrite(ctx.env, ctx.email);
      const assignee = assignees().some((x) => x.value === a.para) ? a.para : defaultAssignee(ctx.email);
      const { fields: extra, dropped } = cleanTaskContext({
        context: a.contexto, sourceKind: a.fuente, sourceLabel: a.fuente_texto, sourceUrl: a.fuente_enlace, sourceDate: a.fuente_fecha, options: a.opciones, recommendation: a.recomendacion,
      });
      const base = { text, projectId: app.id, assignee, origin: 'claude', priority: a.prioridad || null, dueDate: a.fecha_limite || null };
      let id;
      let contextLost = false;
      try { id = await ctx.fs.createTask(ctx.email, { ...base, extra }); } catch (err) {
        // Until the rules with the context fields are published, Firestore refuses them: the task is still created, without them, and it is said.
        if (err.status !== 403 || !Object.keys(extra).length) throw err;
        id = await ctx.fs.createTask(ctx.email, base);
        contextLost = true;
      }
      console.log(LOG, 'mcp_task', { id, app: app.id, by: nameOf(ctx.email), context: Object.keys(extra), contextLost });
      const mailed = '';
      const ctxNote = contextLost ? tx(' OJO: el contexto y la fuente no se guardaron (falta publicar las reglas nuevas); la tarea sí.')
        : !Object.keys(extra).length ? tx(' Sin contexto ni fuente: la próxima vez manda contexto y fuente para que la persona la cierre sin buscar.')
          : dropped.length ? tx(' No guardé: {what}.', { what: dropped.join('; ') }) : '';
      return `${tx('Listo: tarea {id} en {app}, para {who}{prio}{due}. Se ve en la web (Tareas y Resumen).', { id, app: app.id === GENERAL_ID ? tx('General') : shortName(app), who: personLabel(assignee), prio: a.prioridad ? tx(', prioridad {p}', { p: tx(a.prioridad) }) : '', due: a.fecha_limite ? tx(', vence {day}', { day: a.fecha_limite }) : '' })}${mailed}${ctxNote}`;
    },
  },
  {
    name: 'close_task', title: 'Cerrar una tarea', annotations: { readOnlyHint: false, destructiveHint: false },
    description: 'Marca una tarea como hecha con su recibo de cierre: que_cambio y no_se_hizo son obligatorios; enlaces y pruebas, si los hay. Ciérrala apenas se termine: el estado vive solo aquí. Si es de otra persona o la está trabajando otro agente, pide confirmación. Con reabrir=true la reabre (sin recibo).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, ...receiptProps, reabrir: { type: 'boolean' }, ...guardProps }, required: ['id'] },
    async run(ctx, a) {
      const x = await ctx.task(a.id);
      const { id } = x;
      const status = a.reabrir === true ? 'abierta' : 'hecha';
      if (x.status === status) return status === 'hecha' ? tx('La tarea {id} ya estaba hecha.', { id }) : tx('La tarea {id} ya estaba abierta.', { id });
      const receipt = status === 'hecha' ? receiptOf(a) : null;
      if (receipt) await guardClose(ctx, x, a);
      await takeWrite(ctx.env, ctx.email);
      await ctx.fs.setTaskStatus(id, ctx.email, status, receipt);
      if (receipt) await releaseClaim(ctx.env, `tarea:${id}`);
      console.log(LOG, 'mcp_task_status', { id, status, by: nameOf(ctx.email) });
      return `${status === 'hecha' ? tx('Tarea {id} cerrada (hecha)', { id }) : tx('Tarea {id} reabierta', { id })}: ${x.text}`;
    },
  },
  {
    name: 'take_task', title: 'Tomar una tarea o un fallo para trabajarlo', annotations: { readOnlyHint: false, destructiveHint: false },
    description: 'Aparta una tarea o un fallo por 2 horas para que otro agente no lo trabaje a la vez. Devuelve una clave: guárdala, con ella lo renuevas, lo sueltas o lo cierras. Si otro lo tiene, te dice quién y hasta cuándo. Con soltar=true lo dejas libre. No cambia el estado.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id de la tarea (list_tasks) o del fallo (search_bugs).' },
        tipo: { type: 'string', enum: ['tarea', 'fallo'], description: 'Por defecto "tarea".' },
        agente: { type: 'string', description: 'Quién eres y en qué sesión, corto (por ejemplo "Claude Code, repo de la web").' },
        soltar: { type: 'boolean', description: 'true para dejarlo libre (con tu clave).' },
        ...guardProps,
      },
      required: ['id'],
    },
    async run(ctx, a) {
      const kind = a.tipo === 'fallo' ? 'fallo' : 'tarea';
      const x = kind === 'fallo' ? await ctx.bug(a.id) : await ctx.task(a.id);
      const item = `${kind}:${x.id}`;
      const code = clean(a.clave, 40);
      if (a.soltar === true) {
        if (!code) throw new McpError(tx('Para soltarlo manda la clave que te dio take_task.'));
        return await releaseClaim(ctx.env, item, code) ? tx('Listo: {item} quedó libre.', { item }) : tx('No lo tenías con esa clave: ya venció, se soltó o lo tomó otro.');
      }
      if (kind === 'fallo' ? !OPEN.has(x.bug.status) : !isPending(x)) throw new McpError(tx('Ya está cerrado: no hay nada que tomar.'));
      const got = await takeClaim(ctx.env, { item, email: ctx.email, agent: clean(a.agente, 60) || tx('un asistente'), code, force: a.confirmado === true });
      if (!got.ok) return tx('NO lo tomes: {claim}. Trabaja en otra cosa o espera a que venza. Solo si la persona te dice que se lo quites, repite con confirmado=true.', { claim: claimText(got.claim) || tx('otro agente lo acaba de tomar') });
      return tx('Listo: es tuyo por {min} minutos. Clave: {code}. Úsala para renovar (take_task con la misma clave), soltar o cerrar. Si abres un PR, pon este enlace en su descripción para que quede unido, y "Cierra" delante si lo resuelve entero (se cierra solo al mezclarlo): {link}', { min: CLAIM_MIN, code: got.code, link: `${ctx.env.WEB_ORIGIN}/#/${kind}/${x.id}` });
    },
  },
  {
    name: 'set_bug_status', title: 'Cambiar el estado de un fallo (solo el dueño)', annotations: { readOnlyHint: false, destructiveHint: true },
    description: 'Cambia el estado: nuevo, visto, en_arreglo, arreglado o no_es_fallo. Solo {dueño} puede (las reglas de Firestore lo exigen). "arreglado" pide el recibo (que_cambio y no_se_hizo; enlaces y pruebas si los hay), que queda como comentario. "no_es_fallo" descarta lo que alguien sufrió: pide confirmado=true.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string', enum: Object.keys(STATUS_IN) }, ...receiptProps, ...guardProps }, required: ['id', 'status'] },
    ownerOnly: true,
    async run(ctx, a) {
      if (!isOwner(ctx.email)) throw new McpError(tx('Solo {owner} puede cambiar el estado de un fallo. Puedes dejar un comentario con comment_bug.', { owner: owner()?.name }));
      if (!STATUS_IN[a.status]) throw new McpError(tx('Estado inválido. Usa: {list}.', { list: Object.keys(STATUS_IN).join(', ') }));
      const n = await ctx.bug(a.id);
      const item = `fallo:${n.id}`;
      await guardClaim(ctx, item, a);
      if (a.status === 'no_es_fallo' && a.confirmado !== true) throw new McpError(tx('No lo cambié: "no es fallo" descarta lo que reportó {who}. Pregúntale a la persona y, con su sí, repite con confirmado=true.', { who: nameOf(n.createdBy) }));
      const receipt = a.status === 'arreglado' ? receiptOf(a) : null;
      await takeWrite(ctx.env, ctx.email);
      if (receipt) await ctx.fs.addComment(n.id, ctx.email, `${tx('RECIBO DE CIERRE')}\n${receiptText(receipt)}`);
      await ctx.fs.setBug(n.id, ctx.email, { ...n.bug, status: STATUS_IN[a.status] });
      if (!OPEN.has(STATUS_IN[a.status])) await releaseClaim(ctx.env, item);
      console.log(LOG, 'mcp_status', { id: n.id, from: n.bug.status, to: STATUS_IN[a.status] });
      return tx('Fallo {id}: {from} → {to}.', { id: n.id, from: STATUS_OUT[n.bug.status], to: a.status });
    },
  },
];

/** What this person and this connection may use: owner-only tools, and a read-only connection writes nothing. */
const allowed = (tool, auth, env) => (!tool.ownerOnly || isOwner(auth.email)) && (!isWriteTool(tool) || (writesOn(env) && !auth.rt?.read));

async function callTool(env, auth, name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new McpError(tx('Herramienta desconocida: {name}', { name }));
  if (isWriteTool(tool) && !writesOn(env)) throw new McpError(tx(WRITES_OFF));
  if (!allowed(tool, auth, env)) throw new McpError(auth.rt?.read ? tx('Esta conexión es de solo lectura: puede consultar, no escribir. Para escribir, la persona vuelve a conectar Bibliotecario sin marcar "Solo lectura".') : tx('Solo {owner} puede usar {name}.', { owner: owner()?.name, name }));
  const idToken = await idTokenFor(env, auth.rtHash, auth.rt);
  let appsCache = null;
  const fs = firestoreClient(env.FIREBASE_PROJECT_ID, idToken);
  const ctx = {
    env, email: auth.email, fs, readOnly: auth.rt?.read === true,
    apps: async () => (appsCache ||= await appIndex(env, idToken)),
    bug: async (id) => {
      const n = await fs.getBug(clean(id, 60)).catch((e) => { if (e.status === 404) return null; throw e; });
      if (!n) throw new McpError(tx('No existe un fallo con id "{id}". Usa search_bugs.', { id: clean(id, 60) }));
      return n;
    },
    task: async (raw) => {
      const id = clean(raw, 60);
      const t = id && await fs.getTask(id).catch((e) => { if (e.status === 404) return null; throw e; });
      if (!t?.text) throw new McpError(tx('No existe una tarea con id "{id}". Usa list_tasks.', { id }));
      return t;
    },
  };
  const out = await tool.run(ctx, args || {});
  await logActivity(env, auth.email, `claude:${name}`);
  return out;
}

/** English edition: the descriptions of the parameters in its language (the names and the values stay as they are: they are the API). */
const schemaText = (schema) => (lang() === 'en' && schema.properties
  ? { ...schema, properties: Object.fromEntries(Object.entries(schema.properties).map(([k, p]) => [k, p.description ? { ...p, description: tx(p.description) } : p])) } : schema);
/** The "para" of the task tools offers the people of today. */
const withPeople = (schema) => (schema.properties?.para
  ? { ...schema, properties: { ...schema.properties, para: { ...schema.properties.para, enum: assignees().map((a) => a.value) } } } : schema);

// ---------- MCP (JSON-RPC over Streamable HTTP, JSON responses) ----------
async function rpc(env, auth, msg, onError) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      // Never blocks the connection: without the count she still gets the instructions.
      const pending = isOwner(auth.email) ? '' : await idTokenFor(env, auth.rtHash, auth.rt)
        .then((token) => firestoreClient(env.FIREBASE_PROJECT_ID, token).listTasks('pendiente')).then((tasks) => pendingFor(auth.email, tasks))
        .catch((err) => { console.log(LOG, 'pending_count_error', err.message); return ''; });
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'bibliotecario', title: 'Bibliotecario', version: '1.0.0' },
        instructions: instructionsFor(auth.email, env) + pending,
      });
    }
    case 'ping': return reply({});
    case 'tools/list': {
      const tools = TOOLS.filter((t) => allowed(t, auth, env))
        .map(({ name, title, description, inputSchema, annotations }) => ({ name, title: tx(title), description: withTeam(tx(description)), inputSchema: withPeople(schemaText(inputSchema)), annotations }));
      // How many tools each client gets (`npx wrangler tail`): if a client shows fewer, the gap is on its side.
      console.log(LOG, 'mcp_tools_list', { n: tools.length, by: nameOf(auth.email), client: auth.rt?.clientId?.slice(0, 10) });
      return reply({ tools });
    }
    case 'tools/call': {
      const log = (result) => logCall(env, auth, msg.params?.name, msg.params?.arguments, result);
      try {
        const out = await callTool(env, auth, msg.params?.name, msg.params?.arguments);
        await log('ok');
        return reply({ content: [{ type: 'text', text: String(out.text ?? out) }, ...(out.images || []).map((i) => ({ type: 'image', ...i }))] });
      } catch (err) {
        if (err instanceof AuthError) throw err;
        const denied = err.status === 403 || err.status === 401;
        await log(err instanceof McpError || denied ? 'rechazada' : 'error');
        if (err instanceof McpError) return reply({ isError: true, content: [{ type: 'text', text: err.message }] });
        if (denied) console.log(LOG, 'mcp_tool_denied', msg.params?.name, err.message); else onError(`conector ${msg.params?.name}`, err);
        return reply({ isError: true, content: [{ type: 'text', text: denied ? tx('Bibliotecario no te dejó hacer eso (permiso).') : tx('Error interno de Bibliotecario; intenta de nuevo en un momento.') }] });
      }
    }
    default:
      return msg.id === undefined ? null : fail(-32601, tx('Método no soportado: {method}', { method: msg.method }));
  }
}

async function mcp(request, env, onError) {
  const origin = new URL(request.url).origin;
  const unauthorized = () => new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`,
      ...OPEN_CORS,
    },
  });
  let auth;
  try { auth = await authenticate(request, env); } catch (err) {
    if (err instanceof AuthError) return unauthorized();
    throw err;
  }
  if (request.method === 'DELETE') return new Response(null, { status: 204, headers: OPEN_CORS });
  if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST', ...OPEN_CORS } });
  const body = await request.json().catch(() => null);
  if (!body) return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: tx('JSON inválido') } }, 400, OPEN_CORS);
  try {
    const batch = Array.isArray(body);
    const out = (await Promise.all((batch ? body : [body]).map((m) => rpc(env, auth, m, onError)))).filter(Boolean);
    if (!out.length) return new Response(null, { status: 202, headers: OPEN_CORS });
    return json(batch ? out : out[0], 200, OPEN_CORS);
  } catch (err) {
    if (err instanceof AuthError) return unauthorized();
    throw err;
  }
}

/** Routes of the door: /.well-known/*, /oauth/*, /mcp. Returns a Response, or null when the path is not ours. */
export async function handleDoor(request, env, pathname, corsWeb, onError = (where, err) => console.log(LOG, where, err.message)) {
  const origin = new URL(request.url).origin;
  const preflight = request.method === 'OPTIONS';
  try {
    if (pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return preflight ? new Response(null, { status: 204, headers: OPEN_CORS }) : json(metadata(origin).protectedResource, 200, OPEN_CORS);
    }
    if (pathname.startsWith('/.well-known/oauth-authorization-server')) {
      return preflight ? new Response(null, { status: 204, headers: OPEN_CORS }) : json(metadata(origin).authServer, 200, OPEN_CORS);
    }
    if (pathname === '/oauth/request' || pathname === '/oauth/complete') {
      const headers = corsWeb(env, request);
      if (preflight) return new Response(null, { status: 204, headers });
      return pathname === '/oauth/request' ? await requestInfo(request, env, headers) : await complete(request, env, headers);
    }
    if (['/oauth/register', '/oauth/token', '/oauth/authorize', '/mcp'].includes(pathname)) {
      if (preflight) return new Response(null, { status: 204, headers: OPEN_CORS });
      if (pathname === '/oauth/authorize' && request.method === 'GET') return await authorize(request, env);
      if (pathname === '/mcp') return await mcp(request, env, onError);
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      return pathname === '/oauth/register' ? await register(request, env) : await token(request, env);
    }
  } catch (err) {
    if (err instanceof AuthError) {
      console.log(LOG, 'mcp_auth_denied', err.message);
      return json({ error: 'unauthorized' }, 401, corsWeb(env, request));
    }
    onError(pathname, err);
    return json({ error: 'internal' }, 500, OPEN_CORS);
  }
  return null;
}
