// Pure task rules shared by the web, the Worker and the tools (public/task-rules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPending, sortTasks, dueInfo, isValidDueDate, taskExtras, recommendationTaskText, recommendationState, TASK_TEXT_MAX } from '../../public/task-rules.js';

const NOW = '2026-11-27';
const t = (id, extra = {}) => ({ id, status: 'abierta', createdAt: `2026-11-2${id}T10:00:00Z`, ...extra });

test('isPending: abierta y en_curso cuentan, hecha no', () => {
  assert.equal(isPending({ status: 'abierta' }), true);
  assert.equal(isPending({ status: 'en_curso' }), true);
  assert.equal(isPending({ status: 'hecha' }), false);
});

test('dueInfo: vencida, hoy, mañana, en N días, sin fecha', () => {
  assert.equal(dueInfo({}, NOW), null);
  assert.deepEqual(dueInfo({ dueDate: '2026-11-25' }, NOW), { days: -2, overdue: true, kind: 'vencida', label: 'vencida hace 2 días' });
  assert.equal(dueInfo({ dueDate: '2026-11-26' }, NOW).label, 'vencida ayer');
  assert.equal(dueInfo({ dueDate: '2026-11-27' }, NOW).label, 'vence hoy');
  assert.equal(dueInfo({ dueDate: '2026-11-28' }, NOW).label, 'vence mañana');
  assert.equal(dueInfo({ dueDate: '2026-12-02' }, NOW).label, 'vence en 5 días');
});

test('sortTasks: en curso, vencidas, prioridad, fecha próxima, más reciente', () => {
  const rows = [
    t(1), // sin nada, vieja
    t(2, { priority: 'baja' }),
    t(3, { priority: 'alta', dueDate: '2026-12-10' }),
    t(4, { priority: 'alta', dueDate: '2026-11-30' }),
    t(5, { dueDate: '2026-11-20' }), // vencida
    t(6, { status: 'en_curso' }),
    t(7), // sin nada, más reciente que 1
  ];
  assert.deepEqual(sortTasks(rows, NOW).map((x) => x.id), [6, 5, 4, 3, 2, 7, 1]);
});

test('isValidDueDate y taskExtras', () => {
  assert.equal(isValidDueDate('2026-12-05'), true);
  assert.equal(isValidDueDate('5/12/2026'), false);
  assert.equal(isValidDueDate('2026-13-45'), false);
  assert.equal(taskExtras({ status: 'en_curso', priority: 'alta', dueDate: '2026-11-28' }, NOW), 'en curso · prioridad alta · vence mañana');
  assert.equal(taskExtras({ status: 'abierta' }, NOW), '');
});

test('recommendationTaskText: "Decidir si aplicamos: …" y recorte a 500 con "…"', () => {
  assert.equal(recommendationTaskText('Subir a  USD 40\n al mes'), 'Decidir si aplicamos: Subir a USD 40 al mes');
  const long = recommendationTaskText('x'.repeat(900));
  assert.equal(long.length, TASK_TEXT_MAX);
  assert.ok(long.startsWith('Decidir si aplicamos: xxx') && long.endsWith('…'));
  assert.equal(recommendationTaskText('y'.repeat(TASK_TEXT_MAX - 'Decidir si aplicamos: '.length)).length, TASK_TEXT_MAX); // justo cabe: sin "…"
});

test('recommendationState: sin tarea = sin decidir; pendiente = en decisión; solo hecha = decidida', () => {
  assert.deepEqual(recommendationState([], 's1'), { state: 'sin_decidir', task: null });
  assert.equal(recommendationState([{ id: 'a', studyId: 's2', status: 'abierta' }], 's1').state, 'sin_decidir');
  assert.equal(recommendationState([{ id: 'a', studyId: 's1', status: 'abierta' }], 's1').state, 'en_decision');
  assert.equal(recommendationState([{ id: 'a', studyId: 's1', status: 'en_curso' }], 's1').state, 'en_decision');
  const done = recommendationState([{ id: 'a', studyId: 's1', status: 'hecha' }], 's1');
  assert.deepEqual([done.state, done.task.id], ['decidida', 'a']);
  // reabierta después de cerrada: vuelve a "en decisión"
  assert.equal(recommendationState([{ id: 'a', studyId: 's1', status: 'hecha' }, { id: 'b', studyId: 's1', status: 'abierta' }], 's1').state, 'en_decision');
  assert.equal(recommendationState([{ id: 'a', status: 'abierta' }], undefined).state, 'sin_decidir'); // sin studyId nunca empareja
});
