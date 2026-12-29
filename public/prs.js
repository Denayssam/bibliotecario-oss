// Los PR de GitHub unidos a una tarea o a un fallo. La lista (meta/prs) la escribe tools/pr-links.mjs; las reglas, github-rules.js.
import { doc } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { el, tag } from './ui.js';
import { readDoc } from './data.js';
import { softFail } from './error-report.js';
import { PR_STATE, prUrl, prLabel } from './github-rules.js';
import { tx } from './i18n.js';

const STATE_CLASS = { merged: 'type-feedback', open: 'type-decision' };

export async function loadPrs(db) {
  const snap = await readDoc(doc(db, 'meta', 'prs'), 'meta-prs').catch(softFail(null, tx('los PR de GitHub')));
  return snap?.data()?.list || [];
}

export const prItems = (prs) => el('ul', { class: 'note-list' }, prs.map((p) => el('li', { class: 'row' },
  tag(PR_STATE[p.state] || p.state, STATE_CLASS[p.state] || 'plain'),
  el('a', { href: prUrl(p), target: '_blank', rel: 'noopener noreferrer' }, prLabel(p)), el('span', { class: 'muted small' }, p.day))));
