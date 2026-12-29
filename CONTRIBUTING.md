# Cómo contribuir

**Español** · [English](CONTRIBUTING.en.md)

Gracias por querer mejorar Bibliotecario. Las ideas, los reportes de fallos y los pull requests son bienvenidos, en español o en inglés.

- **Ideas y fallos**: abre un issue. Di qué intentaste, qué esperabas y qué pasó.
- **Pull requests**: un propósito por PR, con una descripción corta de qué cambió y cómo lo comprobaste.
  Antes de abrirlo: `npm run lint` (en cero), `npm test`, y `npm run test:rules` si tocaste `firestore.rules`.
- **Reglas que lo mantienen funcionando**
  - Las reglas de Firestore son la puerta real. Un campo nuevo va primero en las reglas, con su prueba en `tests/`.
  - Nada en pantalla sin fuente; lo que no se sabe se dice, nunca se inventa.
  - Un día del calendario es el día del equipo: convierte los instantes con `gtDay()` de `public/dates.js`, nunca con
    `toISOString().slice(0, 10)`.
  - Todo color es un token (claro y oscuro), las zonas de toque miden 44 px y la CSP descarta los atributos `style`: arma los nodos
    con `el()` de `public/ui.js`.
  - Nada de secretos en el repo. Las herramientas usan tu `firebase login` o `GOOGLE_APPLICATION_CREDENTIALS`.
  - Una herramienta MCP nueva necesita su prueba en `worker/test/core.test.mjs`.
- **Idiomas**: la interfaz y la puerta MCP hablan español (por defecto) e inglés (`lang: 'en'` en `public/config.js`). Todo texto
  que lee una persona o un agente pasa por `tx()` o `txn()` de `public/i18n.js`, con el texto en español como llave, y su inglés va
  en `public/i18n-en.js`. `npm test` falla si un texto no tiene su inglés o si una pantalla en inglés deja algo en español
  (`worker/test/web-en.test.mjs`, `worker/test/door-en.test.mjs`). ¿Otro idioma? Abre un issue primero para acordar la forma.

Al contribuir aceptas que tu trabajo se publica con la licencia MIT de este proyecto.
