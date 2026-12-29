// The fictional team of the public edition (Acme Web, Acme Mobile, Acme API; Ana, Luis, Sofía, @example.com), as Firestore documents.
// Used by tools/oss-screenshots.mjs (the README's screenshots) and tools/oss-measure.mjs (the README's numbers). Nothing real.
const DAY = 86400000;
const now = Date.now();
const iso = (daysAgo, hour = 15) => { const d = new Date(now - daysAgo * DAY); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
// A day of the edition's zone: its config keeps timeZone 'UTC' (and the browser runs in UTC too).
const day = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date(now + offset * DAY));
export const ANA = 'ana@example.com', LUIS = 'luis@example.com', SOFIA = 'sofia@example.com';
const person = (e) => e.replace(/[@.]/g, '-');
const task = ({ age = 1, ...t }) => ({ status: 'abierta', origin: 'web', createdBy: ANA, updatedBy: ANA, closedAt: null, createdAt: iso(age), updatedAt: iso(age), ...t });

// The same team in English (the English screenshots and the English-mode tests): same shape, same days, English texts.
const EN = {
  'Decidir si el plan gratis incluye exportar a CSV': 'Decide whether the free plan includes CSV export',
  'Tres clientes pidieron esta semana bajar sus datos. Exportar ya existe en el plan de equipo; abrirlo en el plan gratis es un cambio de una línea, pero cambia lo que se vende.':
    'Three customers asked this week to download their data. Export already exists in the team plan; opening it in the free plan is a one-line change, but it changes what we sell.',
  'Correo de soporte: “¿Puedo bajar mis datos?”': 'Support e-mail: “Can I download my data?”',
  'Sí, hasta 100 filas': 'Yes, up to 100 rows', 'No, solo en el plan de equipo': 'No, only in the team plan', 'Probar un mes y medir': 'Try it for a month and measure',
  'Sí, hasta 100 filas: responde a los tres clientes y el límite deja el valor del plan de equipo.': 'Yes, up to 100 rows: it answers the three customers and the limit keeps the value of the team plan.',
  'Elegir el proveedor de avisos push': 'Choose the push notification provider',
  'La app necesita avisar cuando cambia un pedido. Las dos opciones tienen SDK para iOS y Android.': 'The app has to notify when an order changes. Both options have SDKs for iOS and Android.',
  'Sesión de Claude Code: integración de avisos': 'Claude Code session: notifications integration',
  'Firebase Cloud Messaging: ya usamos Firebase y no suma otra cuenta.': 'Firebase Cloud Messaging: we already use Firebase and it adds no other account.',
  'Revisar el PR del nuevo registro en 3 pasos': 'Review the PR of the new 3-step sign-up', 'PR #42 · Registro en 3 pasos': 'PR #42 · 3-step sign-up',
  'Probar el pago en el teléfono': 'Test the payment on the phone', 'Fallo: el carrito se vacía': 'Bug: the cart empties itself',
  'Llamar a la tienda piloto para la demo': 'Call the pilot store for the demo', 'Reunión de los lunes': 'Monday meeting',
  'Configurar el dominio de la API': 'Set up the domain of the API', 'Publicar la versión 1.4': 'Publish version 1.4',
  'El carrito se vacía al volver de segundo plano': 'The cart empties when coming back from the background',
  'Agrego dos productos, abro otra app y al volver el carrito está vacío.': 'I add two products, open another app and when I come back the cart is empty.',
  'Que el carrito siga igual.': 'The cart stays the same.', '1. Agregar dos productos\n2. Cambiar de app 30 segundos\n3. Volver': '1. Add two products\n2. Switch apps for 30 seconds\n3. Come back',
  'Guardar no responde en Safari': 'Save does nothing in Safari', 'En Safari 18 el botón Guardar del perfil no hace nada.': 'In Safari 18 the Save button of the profile does nothing.',
  'Que guarde y muestre "Listo".': 'It saves and shows "Done".', 'Guardar desde Chrome mientras tanto.': 'Save from Chrome in the meantime.',
  'Falta exportar las facturas': 'Exporting the invoices is missing', 'No hay forma de bajar las facturas del mes.': "There is no way to download the month's invoices.",
  'Un botón para exportar.': 'A button to export.', 'Versión 1.4 publicada en las tiendas.': 'Version 1.4 published in the stores.', 'Sofía': 'Sofia',
};
/** Every text of `data()` through EN (deep): what the English edition's team would have written. */
const english = (v) => (typeof v === 'string' ? EN[v] ?? v : Array.isArray(v) ? v.map(english) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, english(x)])) : v);

/** `lang: 'en'` = the same team writing in English. */
export function data(photo, { lang = 'es' } = {}) {
  const out = spanish(photo);
  return lang === 'en' ? english(out) : out;
}

function spanish(photo) {
  return {
    members: {
      [ANA]: { person: person(ANA), name: 'Ana', role: 'owner', addedAt: 1 },
      [LUIS]: { person: person(LUIS), name: 'Luis', role: 'member', addedAt: 2 },
      [SOFIA]: { person: person(SOFIA), name: 'Sofía', role: 'member', addedAt: 3 },
    },
    projects: {
      'acme-web': { id: 'acme-web', name: 'Acme Web', repo: 'acme/web' },
      'acme-mobile': { id: 'acme-mobile', name: 'Acme Mobile', repo: 'acme/mobile' },
      'acme-api': { id: 'acme-api', name: 'Acme API', repo: 'acme/api' },
    },
    tasks: {
      t1: task({
        text: 'Decidir si el plan gratis incluye exportar a CSV', projectId: 'acme-web', assignee: person(ANA), priority: 'alta', age: 2, createdBy: LUIS,
        context: 'Tres clientes pidieron esta semana bajar sus datos. Exportar ya existe en el plan de equipo; abrirlo en el plan gratis es un cambio de una línea, pero cambia lo que se vende.',
        source: { kind: 'correo', label: 'Correo de soporte: “¿Puedo bajar mis datos?”', date: day(-2) },
        options: ['Sí, hasta 100 filas', 'No, solo en el plan de equipo', 'Probar un mes y medir'],
        recommendation: 'Sí, hasta 100 filas: responde a los tres clientes y el límite deja el valor del plan de equipo.',
      }),
      t2: task({
        text: 'Elegir el proveedor de avisos push', projectId: 'acme-mobile', assignee: person(ANA), age: 1, createdBy: LUIS,
        context: 'La app necesita avisar cuando cambia un pedido. Las dos opciones tienen SDK para iOS y Android.',
        source: { kind: 'sesion', label: 'Sesión de Claude Code: integración de avisos', date: day(-1) },
        options: ['Firebase Cloud Messaging', 'OneSignal'],
        recommendation: 'Firebase Cloud Messaging: ya usamos Firebase y no suma otra cuenta.',
      }),
      t3: task({
        text: 'Revisar el PR del nuevo registro en 3 pasos', projectId: 'acme-web', assignee: person(ANA), age: 0, createdBy: SOFIA,
        source: { kind: 'pr', label: 'PR #42 · Registro en 3 pasos', url: 'https://github.com/acme/web/pull/42', date: day(0) },
      }),
      t4: task({ text: 'Probar el pago en el teléfono', projectId: 'acme-mobile', assignee: person(LUIS), priority: 'alta', dueDate: day(0), age: 3,
        source: { kind: 'fallo', label: 'Fallo: el carrito se vacía', date: day(-3) } }),
      t5: task({ text: 'Llamar a la tienda piloto para la demo', projectId: 'acme-web', assignee: person(SOFIA), age: 4,
        source: { kind: 'reunion', label: 'Reunión de los lunes', date: day(-4) } }),
      t6: task({ text: 'Configurar el dominio de la API', projectId: 'acme-api', assignee: person(LUIS), age: 6 }),
      t7: task({ text: 'Publicar la versión 1.4', projectId: 'acme-mobile', assignee: person(LUIS), status: 'hecha', age: 5, closedAt: iso(1), updatedAt: iso(1) }),
    },
    notes: {
      n1: { projectId: 'acme-mobile', date: day(-3), type: 'fallo', text: 'El carrito se vacía al volver de segundo plano', source: 'user', createdBy: LUIS, createdAt: iso(3),
        bug: { title: 'El carrito se vacía al volver de segundo plano', what: 'Agrego dos productos, abro otra app y al volver el carrito está vacío.', expected: 'Que el carrito siga igual.', steps: '1. Agregar dos productos\n2. Cambiar de app 30 segundos\n3. Volver', severity: 'bloquea', status: 'visto', photos: photo ? ['p1'] : [], kind: 'fallo', origin: 'web' } },
      n2: { projectId: 'acme-web', date: day(-1), type: 'fallo', text: 'Guardar no responde en Safari', source: 'claude', createdBy: SOFIA, createdAt: iso(1),
        bug: { title: 'Guardar no responde en Safari', what: 'En Safari 18 el botón Guardar del perfil no hace nada.', expected: 'Que guarde y muestre "Listo".', steps: '', severity: 'molesta', status: 'abierto', photos: [], kind: 'fallo', origin: 'mcp', workaround: 'Guardar desde Chrome mientras tanto.' } },
      n3: { projectId: 'acme-api', date: day(-5), type: 'fallo', text: 'Falta exportar las facturas', source: 'user', createdBy: ANA, createdAt: iso(5),
        bug: { title: 'Falta exportar las facturas', what: 'No hay forma de bajar las facturas del mes.', expected: 'Un botón para exportar.', steps: '', severity: 'detalle', status: 'abierto', photos: [], kind: 'falta_funcion', origin: 'web' } },
      n4: { projectId: 'acme-mobile', date: day(-1), type: 'pendiente', text: 'Versión 1.4 publicada en las tiendas.', source: 'claude', createdBy: LUIS, createdAt: iso(1) },
    },
    ...(photo ? { photos: { p1: { data: photo, mime: 'image/jpeg', width: 390, height: 640, createdBy: LUIS } } } : {}),
  };
}
