// Reads Firestore through its REST API with the caller's own Firebase ID token,
// so firestore.rules still apply and the worker needs no service-account key.

function fromValue(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  return null;
}
export const fromFields = (fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, fromValue(v)]));

export function toValue(v) {
  if (v == null) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
  return { stringValue: String(v) };
}

const toFields = (obj) => toValue(obj).mapValue.fields;
const serverTime = (fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' });
const randomId = () => [...crypto.getRandomValues(new Uint8Array(15))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);

export function firestoreClient(projectId, idToken, fetchImpl = fetch) {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const headers = { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' };
  const root = `projects/${projectId}/databases/(default)/documents`;
  const commit = (...writes) => call(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`, {
    method: 'POST', body: JSON.stringify({ writes }),
  });
  const call = async (url, init = {}) => {
    const res = await fetchImpl(url, { ...init, headers });
    if (!res.ok) throw Object.assign(new Error(`firestore ${res.status}`), { status: res.status });
    return res.json();
  };
  return {
    /** El equipo: [{ email, person, name, role, addedAt }]. Solo se deja leer a quien es del equipo. */
    async listMembers() {
      const data = await call(`${base}/members?pageSize=300`);
      return (data.documents || []).map((d) => ({ ...fromFields(d.fields || {}), email: decodeURIComponent(d.name.split('/').pop()) }));
    },
    async listProjects() {
      const data = await call(`${base}/projects?pageSize=300`);
      return (data.documents || []).map((d) => fromFields(d.fields || {}));
    },
    /** "Cómo se hace" guides (the sync writes guides/{id} from the vault's Guías/). */
    async listGuides() {
      const data = await call(`${base}/guides?pageSize=200`);
      return (data.documents || []).map((d) => fromFields(d.fields || {}));
    },
    /** "Cómo trabajamos": skills, reglas y aprendizajes de la bóveda (el sync escribe practices/{id}). */
    async listPractices() {
      const data = await call(`${base}/practices?pageSize=100`);
      return (data.documents || []).map((d) => fromFields(d.fields || {}));
    },
    async getProject(id) {
      const d = await call(`${base}/projects/${encodeURIComponent(id)}`);
      return fromFields(d.fields || {});
    },
    async getProduct(id) {
      const d = await call(`${base}/products/${encodeURIComponent(id)}`);
      return fromFields(d.fields || {});
    },
    async getProspect(email) {
      const d = await call(`${base}/prospects/${encodeURIComponent(email)}`);
      return fromFields(d.fields || {});
    },
    /** do_not_contact entries as [{ id, business, zone }] (the id is an email or a domain). */
    async listBlocked() {
      const data = await call(`${base}/do_not_contact?pageSize=300`);
      return (data.documents || []).map((d) => ({ id: d.name.split('/').pop(), ...fromFields(d.fields || {}) }));
    },
    /** Every prospect as { id, ...fields } (only to tell what is already listed; the connector never shows them back). */
    async listProspects() {
      const rows = await call(`${base}:runQuery`, { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'prospects' }], limit: 2000 } }) });
      return rows.filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields || {}) }));
    },
    /** New prospect exactly as firestore.rules validates it (`fields` already clean; createdAt/updatedAt = request time). */
    async createProspect(fields) {
      await commit({
        update: { name: `${root}/prospects/${fields.email || fields.phone}`, fields: toFields(fields) },
        updateTransforms: [serverTime('createdAt'), serverTime('updatedAt')],
        currentDocument: { exists: false },
      });
    },
    async getStudy(id) {
      const d = await call(`${base}/studies/${encodeURIComponent(id)}`);
      return fromFields(d.fields || {});
    },
    /** Writes only studies/{id}.summary (rules allow nothing else to the owners). */
    async setStudySummary(id, summary) {
      await call(`${base}/studies/${encodeURIComponent(id)}?updateMask.fieldPaths=summary`, {
        method: 'PATCH', body: JSON.stringify({ fields: { summary: toValue(summary) } }),
      });
    },
    /** Bug reports ('fallo' notes) of a project: [{id, title, what, status}] for duplicate detection. */
    async bugsFor(projectId) {
      const rows = await call(`${base}:runQuery`, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'notes' }],
            where: { fieldFilter: { field: { fieldPath: 'projectId' }, op: 'EQUAL', value: { stringValue: projectId } } },
            limit: 300,
          },
        }),
      });
      return rows.filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields || {}) }))
        .filter((n) => n.type === 'fallo' && n.bug).map((n) => ({ id: n.id, title: n.bug.title, what: n.bug.what, status: n.bug.status })).slice(0, 40);
    },
    // ---- Claude connector (mcp.js): bugs are notes of type 'fallo'; comments live in notes/{id}/comments ----
    /** Every bug ('fallo' note) as {id, ...note}. The caller filters by app/state/text. */
    async allBugs() {
      const rows = await call(`${base}:runQuery`, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'notes' }],
            where: { fieldFilter: { field: { fieldPath: 'type' }, op: 'EQUAL', value: { stringValue: 'fallo' } } },
            limit: 500,
          },
        }),
      });
      return rows.filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields || {}) }))
        .filter((n) => n.bug);
    },
    async getBug(id) {
      const d = await call(`${base}/notes/${encodeURIComponent(id)}`);
      const n = { id, ...fromFields(d.fields || {}) };
      return n.type === 'fallo' && n.bug ? n : null;
    },
    /** Notes of an app (every type) as {id, ...note}; the caller filters (e.g. not 'fallo', after last_verified). */
    async notesOf(projectId) {
      const rows = await call(`${base}:runQuery`, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'notes' }],
            where: { fieldFilter: { field: { fieldPath: 'projectId' }, op: 'EQUAL', value: { stringValue: projectId } } },
            limit: 300,
          },
        }),
      });
      return rows.filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields || {}) }));
    },
    /** PR de GitHub que guardó tools/pr-links.mjs (meta/prs). */
    async prList() {
      return fromFields((await call(`${base}/meta/prs`)).fields || {}).list || [];
    },
    async createNote(email, { projectId, date, text, proposal }) {
      const id = randomId();
      await commit({
        update: {
          name: `${root}/notes/${id}`,
          fields: toFields({ projectId, date, type: 'feedback', text, source: 'ai-chat', ...(proposal ? { proposal: true } : {}), createdBy: email, updatedBy: email }),
        },
        updateTransforms: [serverTime('createdAt'), serverTime('updatedAt')],
        currentDocument: { exists: false },
      });
      return id;
    },
    /** Thread of a bug ('notes') or of a task ('tasks'), oldest first. */
    async comments(parentId, col = 'notes') {
      const d = await call(`${base}/${col}/${encodeURIComponent(parentId)}/comments?pageSize=200`);
      return (d.documents || []).map((x) => fromFields(x.fields || {})).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    },
    /** Creates a new bug note exactly as firestore.rules validates it (createdAt/updatedAt = request time). */
    async createBug(email, { projectId, date, text, bug, original = '' }) {
      const id = randomId();
      await commit({
        update: {
          name: `${root}/notes/${id}`,
          fields: toFields({ projectId, date, type: 'fallo', text, source: 'ai-chat', bug, ...(original ? { original } : {}), createdBy: email, updatedBy: email }),
        },
        updateTransforms: [serverTime('createdAt'), serverTime('updatedAt')],
        currentDocument: { exists: false },
      });
      return id;
    },
    async setBug(id, email, bug) {
      await commit({
        update: { name: `${root}/notes/${id}`, fields: toFields({ bug, updatedBy: email }) },
        updateMask: { fieldPaths: ['bug', 'updatedBy'] },
        updateTransforms: [serverTime('updatedAt')],
        currentDocument: { exists: true },
      });
    },
    async addComment(noteId, email, text) {
      const id = randomId();
      await commit({
        update: { name: `${root}/notes/${noteId}/comments/${id}`, fields: toFields({ text, via: 'claude', createdBy: email }) },
        updateTransforms: [serverTime('createdAt')],
        currentDocument: { exists: false },
      });
      return id;
    },
    // ---- Guías pedidas (guide_requests/): "how do I…?" with no guide, counted per app+topic ----
    async listGuideRequests() {
      const data = await call(`${base}/guide_requests?pageSize=300`);
      return (data.documents || []).map((d) => ({ id: d.name.split('/').pop(), ...fromFields(d.fields || {}) }));
    },
    async createGuideRequest(email, { projectId, task }) {
      const id = randomId();
      await commit({
        update: { name: `${root}/guide_requests/${id}`, fields: toFields({ projectId, task, count: 1, createdBy: email, updatedBy: email }) },
        updateTransforms: [serverTime('createdAt'), serverTime('updatedAt')],
        currentDocument: { exists: false },
      });
      return id;
    },
    async bumpGuideRequest(id, email, count) {
      await commit({
        update: { name: `${root}/guide_requests/${id}`, fields: toFields({ count, updatedBy: email }) },
        updateMask: { fieldPaths: ['count', 'updatedBy'] },
        updateTransforms: [serverTime('updatedAt')],
        currentDocument: { exists: true },
      });
    },
    // ---- Tareas ----
    /** Every task as {id, ...task}; `status` = 'abierta' | 'en_curso' | 'hecha' filters on the server, 'pendiente' = anything not hecha. */
    async listTasks(status = null) {
      const rows = await call(`${base}:runQuery`, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'tasks' }],
            ...(status ? { where: { fieldFilter: { field: { fieldPath: 'status' }, op: status === 'pendiente' ? 'NOT_EQUAL' : 'EQUAL', value: { stringValue: status === 'pendiente' ? 'hecha' : status } } } } : {}),
            limit: 500,
          },
        }),
      });
      return rows.filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields || {}) }));
    },
    async getTask(id) {
      const d = await call(`${base}/tasks/${encodeURIComponent(id)}`);
      return { id, ...fromFields(d.fields || {}) };
    },
    /** New open task, exactly as firestore.rules validates it. `priority` (alta|media|baja) and `dueDate` (YYYY-MM-DD) are optional. */
    async createTask(email, { text, projectId, assignee, origin, priority = null, dueDate = null, extra = {} }) {
      const id = randomId();
      await commit({
        update: {
          name: `${root}/tasks/${id}`,
          // `extra` = context, source, options, recommendation (cleanTaskContext in public/task-rules.js), only the ones given.
          fields: toFields({ text, projectId, status: 'abierta', assignee, origin, createdBy: email, updatedBy: email, closedAt: null, ...(priority ? { priority } : {}), ...(dueDate ? { dueDate } : {}), ...extra }),
        },
        updateTransforms: [serverTime('createdAt'), serverTime('updatedAt')],
        currentDocument: { exists: false },
      });
      return id;
    },
    /** Tasks (any state) answered since `iso`, newest first. */
    async repliedTasks(iso) {
      const rows = await call(`${base}:runQuery`, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'tasks' }],
            where: { fieldFilter: { field: { fieldPath: 'lastReplyAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: iso } } },
            orderBy: [{ field: { fieldPath: 'lastReplyAt' }, direction: 'DESCENDING' }],
            limit: 100,
          },
        }),
      });
      return rows.filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields || {}) }));
    },
    /** Answer inside a task: the comment and the task's counter go together (firestore.rules asks for both). */
    async addTaskReply(taskId, email, text) {
      await commit(
        {
          update: { name: `${root}/tasks/${taskId}/comments/${randomId()}`, fields: toFields({ text, via: 'claude', createdBy: email }) },
          updateTransforms: [serverTime('createdAt')],
          currentDocument: { exists: false },
        },
        {
          update: { name: `${root}/tasks/${taskId}`, fields: toFields({ lastReplyBy: email }) },
          updateMask: { fieldPaths: ['lastReplyBy'] },
          updateTransforms: [serverTime('lastReplyAt'), { fieldPath: 'replyCount', increment: { integerValue: '1' } }],
          currentDocument: { exists: true },
        },
      );
    },
    async getPhoto(id) {
      const d = await call(`${base}/photos/${encodeURIComponent(id)}`);
      return fromFields(d.fields || {});
    },
    /** Close ('hecha', closedAt = request time) or move to 'abierta' / 'en_curso' (closedAt = null). `receipt` = the closing receipt; without one, an older receipt is erased. */
    async setTaskStatus(id, email, status, receipt = null) {
      const done = status === 'hecha';
      await commit({
        update: { name: `${root}/tasks/${id}`, fields: toFields({ status, updatedBy: email, ...(receipt ? { receipt } : {}), ...(done ? {} : { closedAt: null }) }) },
        updateMask: { fieldPaths: ['status', 'updatedBy', 'receipt', ...(done ? [] : ['closedAt'])] },
        updateTransforms: [serverTime('updatedAt'), ...(done ? [serverTime('closedAt')] : [])],
        currentDocument: { exists: true },
      });
    },
    async recentNotes(projectId, limit = 15) {
      const rows = await call(`${base}:runQuery`, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'notes' }],
            where: { fieldFilter: { field: { fieldPath: 'projectId' }, op: 'EQUAL', value: { stringValue: projectId } } },
            limit: 100,
          },
        }),
      });
      return rows.filter((r) => r.document).map((r) => fromFields(r.document.fields || {}))
        .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, limit);
    },
  };
}
