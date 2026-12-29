import { tx } from './i18n.js';
// "Por mezclar": reglas puras,
// sin DOM ni red, para resumir lo que GitHub dice de un repo: PRs abiertos y ramas con trabajo sin mezclar. Las usan el sync
// (tools/github-status.mjs), la web (panel en la ficha) y el Worker (línea de get_app). Probadas en worker/test/github-rules.test.mjs.

export const MAX_PRS = 10;
export const MAX_BRANCHES = 10;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

/** "owner/name" of a github.com repo URL (https or git@); null for anything else. */
export function repoSlug(url) {
  const m = /^(?:https?:\/\/github\.com\/|git@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(String(url || '').trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Roll the checks of a PR (gh `statusCheckRollup`) up to 'ok' | 'fallan' | 'pendiente' | null (no checks). */
export function checksState(rollup) {
  if (!Array.isArray(rollup) || !rollup.length) return null;
  const bad = new Set(['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);
  if (rollup.some((c) => bad.has(String(c.conclusion || c.state || '').toUpperCase()))) return 'fallan';
  if (rollup.some((c) => (c.status && String(c.status).toUpperCase() !== 'COMPLETED') || String(c.state || '').toUpperCase() === 'PENDING')) return 'pendiente';
  return 'ok';
}

/**
 * What the sync stores in projects/{id}.github. `prs` = `gh pr list --json …` rows; `branches` = [{name, ahead}] of the repo's
 * branches against the default one (ahead = commits not merged). Branches that already have an open PR are not repeated.
 */
export function summarizeGithub({ repo, prs, branches, defaultBranch, day }) {
  const open = (prs || []).map((p) => ({
    number: p.number, title: clip(p.title, 120), head: p.headRefName, base: p.baseRefName, draft: !!p.isDraft, url: p.url,
    updated: String(p.updatedAt || '').slice(0, 10), checks: checksState(p.statusCheckRollup), mergeable: p.mergeable || null,
  })).sort((a, b) => a.number - b.number);
  const withPr = new Set(open.map((p) => p.head));
  const loose = (branches || []).filter((b) => b.name !== defaultBranch && !withPr.has(b.name) && b.ahead > 0)
    .sort((a, b) => b.ahead - a.ahead);
  return {
    repo, default_branch: defaultBranch || null, checked: day,
    open_prs: open.length, prs: open.slice(0, MAX_PRS),
    loose_branches: loose.length, branches: loose.slice(0, MAX_BRANCHES).map((b) => ({ name: b.name, ahead: b.ahead })),
  };
}

/** One line for get_app / the web; null when there is no data. */
export function githubLine(g) {
  if (!g || !g.checked) return null;
  if (!g.open_prs && !g.loose_branches) return `GitHub (${g.repo}, leído ${g.checked}): nada por mezclar (sin PRs abiertos ni ramas con trabajo sin mezclar).`;
  const parts = [];
  if (g.open_prs) {
    const list = g.prs.map((p) => `#${p.number} «${p.title}» (${[p.draft && 'borrador', p.checks && `checks ${p.checks}`, p.mergeable === 'CONFLICTING' && 'con conflictos'].filter(Boolean).join(', ') || 'abierto'}) ${p.head} → ${p.base}`);
    parts.push(`${g.open_prs} PR abierto${g.open_prs > 1 ? 's' : ''}: ${list.join('; ')}${g.open_prs > g.prs.length ? `; y ${g.open_prs - g.prs.length} más` : ''}`);
  }
  if (g.loose_branches) {
    parts.push(`ramas con trabajo sin PR: ${g.branches.map((b) => `${b.name} (+${b.ahead})`).join(', ')}${g.loose_branches > g.branches.length ? `, y ${g.loose_branches - g.branches.length} más` : ''}`);
  }
  return `GitHub (${g.repo}, leído ${g.checked}): ${parts.join(' · ')}.`;
}

// ---------- PRs unidos a tareas y fallos ----------
// Un PR se une solo: basta que su título o su descripción lleven el enlace de la tarea o del fallo (#/tarea/<id>, #/fallo/<id>).
// tools/pr-links.mjs lee GitHub cada 30 min y guarda la lista en meta/prs; de ahí la leen la web y el conector.

export const PR_DAYS = 35;
const MAX_LIST = 600; // meta/prs es un solo documento (tope de Firestore: 1 MB)
export const PR_STATE = { merged: tx('Mezclado'), open: tx('Abierto'), draft: tx('Borrador'), closed: tx('Cerrado sin mezclar') };

/** ['tarea:abc', 'fallo:xyz'] mencionados en un texto. */
export const itemsIn = (text) => [...new Set([...String(text || '').matchAll(/#\/(tarea|fallo)\/([A-Za-z0-9_-]{6,60})/g)].map((m) => `${m[1]}:${m[2]}`))];
/** Los que el PR dice que resuelve: "Cierra <enlace>" (o Closes, Fixes, Resuelve, Arregla) justo antes del enlace. */
export const closesIn = (text) => itemsIn([...String(text || '').matchAll(/\b(?:cierra|resuelve|arregla|closes|fixes|resolves):?\s+(\S+)/gi)].map((m) => m[1]).join(' '));
export const prUrl = (p) => `https://github.com/${p.repo}/pull/${p.number}`;
export const prLabel = (p) => `${p.repo.split('/')[1]} #${p.number} ${p.title}`;

/** Filas de `gh search prs` → lo que se guarda. Las unidas a algo se conservan aunque ya hayan salido de la ventana de PR_DAYS; con `since`
 *  (rows trae solo lo que cambió, no toda la ventana) también las de ese día en adelante. */
export function prList(rows, before, toDay, since = null) {
  const fresh = (rows || []).map((p) => {
    const state = p.state === 'open' && p.isDraft ? 'draft' : p.state;
    const items = itemsIn(`${p.title}\n${p.body}`);
    const closes = closesIn(p.body);
    const at = state === 'merged' || state === 'closed' ? p.closedAt : p.updatedAt;
    return { repo: p.repository.nameWithOwner, number: p.number, title: String(p.title).slice(0, 100), state, day: toDay(at), ...(items.length ? { items } : {}), ...(closes.length ? { closes } : {}) };
  });
  const seen = new Set(fresh.map(prUrl));
  const applied = new Set((before || []).filter((p) => p.applied).map(prUrl)); // ya cerró lo suyo: si alguien lo reabre, no se vuelve a cerrar
  for (const p of fresh) if (applied.has(prUrl(p))) p.applied = true;
  return [...fresh, ...(before || []).filter((p) => (p.items?.length || (since && p.day >= since)) && !seen.has(prUrl(p)))]
    .sort((a, b) => Number(!!b.items) - Number(!!a.items) || b.day.localeCompare(a.day)).slice(0, MAX_LIST);
}

/** Los PR de una tarea o un fallo: los que lo nombran y los que nombra `text` (su recibo de cierre). */
export const prsFor = (prs, item, text = '') => (prs || []).filter((p) => p.items?.includes(item) || new RegExp(`${prUrl(p)}(?!\\d)`, 'i').test(text || ''));
