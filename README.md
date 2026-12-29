<div align="center">

<img src="public/icons/icon-192.png" width="84" height="84" alt="Logo de Bibliotecario">

# Bibliotecario

**Para que tus agentes de IA no gasten tokens ni límites redescubriendo lo mismo, y te dejen decisiones con contexto, no pendientes sueltos.**

Un tablero pequeño, en tus propias cuentas, para tu equipo y sus agentes. El agente lee el estado de una app en una sola llamada,
deja una nota al terminar para que el siguiente no empiece de cero, y lo que necesita a una persona te llega como una decisión con
opciones y su recomendación, que contestas con un toque.

**Español** · [English](README.en.md)

[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-2f6fde)](LICENSE)
[![MCP: remoto, OAuth](https://img.shields.io/badge/MCP-remoto%20%C2%B7%20OAuth-6c47ff)](#conecta-tu-agente)
[![Corre en los planes gratis de Firebase y Cloudflare](https://img.shields.io/badge/corre%20en-planes%20gratis%20de%20Firebase%20%2B%20Cloudflare-f38020)](#instalación-unos-15-minutos)
[![Sin paso de build](https://img.shields.io/badge/build-ninguno-444)](#desarrollo)
[![PRs bienvenidos](https://img.shields.io/badge/PRs-bienvenidos-2ea44f)](CONTRIBUTING.md)

[Ahorra tokens](#ahorra-tokens-y-límites) · [Instalación](#instalación-unos-15-minutos) · [Cómo funciona](#cómo-funciona) ·
[Herramientas MCP](#herramientas-mcp) · [Comparación](#comparación) · [Preguntas](#preguntas-frecuentes)

[![Desplegar en Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Denayssam/bibliotecario-oss)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/resumen-desktop-dark.png">
  <img src="docs/screenshots/resumen-desktop-light.png" alt="Resumen: tres decisiones esperando, cada una con la recomendación del asistente y un botón por opción">
</picture>

<sub>Pantallas de esta edición, tomadas de su propio código con un equipo inventado (Acme Web, Acme Mobile; Ana, Luis, Sofía). También en inglés: [README.en.md](README.en.md) trae las mismas pantallas con `lang: 'en'`.</sub>

## Ahorra tokens y límites

"¿Cómo uso Claude todo el día sin quemar mis límites?" es una de las preguntas que más se repiten en las comunidades. Buena parte
del gasto no está en el trabajo nuevo: está en que cada agente vuelve a leer medio repo para ubicarse, redescubre lo que otro agente
ya resolvió ayer, o busca en chats y correos viejos de dónde salió un pendiente. Bibliotecario ataca esas tres fugas:

| | Sin Bibliotecario | Con Bibliotecario |
| --- | --- | --- |
| **1. El contexto de una app** | El agente lee el README, los docs y el historial para saber qué está pendiente y qué está roto. | `get_app` devuelve en una llamada el repo, las tareas pendientes, los fallos abiertos y las notas recientes. Tiene tope: 20 tareas, 15 fallos y 15 notas. |
| **2. Lo que ya se hizo** | La siguiente sesión redescubre lo mismo: qué se cambió, qué se probó, qué quedó fuera. | Cada rama o sesión deja una nota (`add_note`) o cierra su tarea con un recibo (`close_task`: qué cambió, enlaces, pruebas, qué no hizo). El siguiente agente lee las notas en `get_app` y el recibo en `get_task`. |
| **3. Los pendientes** | Viven en chats y correos viejos; alguien (o un agente) tiene que ir a buscarlos y reconstruir el contexto. | Viven en un solo lugar, cada uno con su contexto y su fuente (correo, reunión, PR, sesión, fecha). `list_tasks` los trae ordenados. |

Y las decisiones: en vez de terminar con "avísame qué decides" en un chat que no vas a volver a abrir, el agente crea la tarea con
2 a 4 opciones y su recomendación. Tú la contestas en **Decidir** con un toque, y el siguiente agente lee tu respuesta con
`get_task`, sin volver a preguntarte.

Lo que el agente escribe (notas, recibos, tareas con opciones) necesita las escrituras de la puerta encendidas, y una instalación
nueva viene en solo lectura, a propósito: [cómo encenderlas](#conecta-tu-agente). Mientras tanto el agente lee, y lo demás se
anota desde la web.

### Lo que medimos

Con `npm run measure` (está en este repo): corre el código de la puerta MCP con el equipo inventado de las capturas, sin red ni
APIs de pago. **Tokens ≈ caracteres ÷ 4**, una regla aproximada (no hay tokenizador instalado); en español suele haber más tokens
por carácter, así que tómalo como orden de magnitud.

| Lo que tu agente carga | Caracteres | Tokens (estimado) |
| --- | ---: | ---: |
| Definiciones de herramientas, escrituras apagadas (6 herramientas, la instalación nueva) | 3,124 | ≈ 781 |
| Definiciones de herramientas, escrituras encendidas (14 herramientas) | 13,595 | ≈ 3,399 |
| Instrucciones de la puerta (`initialize`) | 3,459 a 3,735 | ≈ 865 a 934 |
| Una respuesta de `get_app` (Acme Web: 3 tareas, 1 fallo) | 1,019 | ≈ 255 |
| Una respuesta de `list_tasks` (3 apps, 6 tareas abiertas) | 1,243 | ≈ 311 |
| Una respuesta de `get_task` (una decisión con contexto, fuente, 3 opciones y recomendación) | 982 | ≈ 246 |

Como referencia, una comparación que hizo el autor del proyecto con otros servidores MCP (no la repetimos aquí: **no verificado**)
da ≈ 1,829 tokens a las 2 herramientas de Context7 y ≈ 33,442 a las 24 de un servidor local de Notion. Ese estudio puede contar los
tokens de otra forma, así que compáralo solo como orden de magnitud. Algunos clientes cargan las herramientas solo cuando las buscan;
entonces pesan menos todavía.

**No medido:** cuántos tokens te ahorra en tu trabajo real. Depende de tu repo, de cuánto lee tu agente para ubicarse y de cómo
trabaja tu equipo. Si lo mides, abre un issue con tu método y tus números: nos sirve a todos.

## Por qué

| Sin él | Con Bibliotecario |
| --- | --- |
| El agente termina con "avísame qué decides" en un chat que no vas a volver a abrir. | El agente llama a `create_task` con el contexto, la fuente (un correo, una reunión, un PR, su propia sesión), 2 a 4 opciones y su recomendación. |
| Revisas cinco herramientas para saber qué te toca hoy. | **Resumen** lo dice en una línea ("Tienes 3 decisiones esperando, en 2 apps") y las ordena. |
| Decidir te obliga a releer todo. | **Decidir** muestra una decisión a la vez: aprieta `1` a `4` (o toca) y sale la siguiente. |
| El siguiente agente te pregunta lo mismo otra vez. | Tu respuesta queda en la tarea; cualquier agente la lee con `get_task` y cierra el trabajo con un recibo. |
| Un fallo que alguien sufrió vive en una captura en el teléfono de alguien. | **Fallos** lo guarda con fotos, gravedad y estado, y copia un prompt listo para tu agente de código. |

## Míralo

<table>
  <tr>
    <td width="50%"><b>Decidir</b>: una decisión, sus opciones y la recomendación, con la fuente debajo.<br><br>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/decidir-desktop-dark.png"><img src="docs/screenshots/decidir-desktop-light.png" alt="Decidir: una decisión con tres opciones, la recomendada resaltada"></picture></td>
    <td width="50%"><b>Una tarea</b>: de dónde viene, quién la creó y cuándo, y su contexto.<br><br>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/tarea-desktop-dark.png"><img src="docs/screenshots/tarea-desktop-light.png" alt="Página de una tarea con su fuente, autor, contexto y recomendación"></picture></td>
  </tr>
  <tr>
    <td width="50%"><b>Fallos</b>: lo que alguien sufrió, con foto, gravedad y un estado que solo mueve el dueño.<br><br>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/fallos-desktop-dark.png"><img src="docs/screenshots/fallos-desktop-light.png" alt="Lista de fallos con contadores, filtros y un reporte con foto"></picture></td>
    <td width="50%"><b>En el teléfono</b>: los mismos flujos, instalable como app, claro u oscuro según el sistema.<br><br>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/decidir-phone-dark.png"><img src="docs/screenshots/decidir-phone-light.png" width="48%" alt="Decidir en un teléfono"></picture>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/resumen-phone-dark.png"><img src="docs/screenshots/resumen-phone-light.png" width="48%" alt="Resumen en un teléfono"></picture></td>
  </tr>
</table>

## Qué trae

- **Apps**: la lista de tus apps (un nombre y, si quieres, su repo de GitHub). Las tareas y los fallos pertenecen a una app.
- **Resumen**: un resumen ejecutivo. Primero las decisiones, luego lo que espera a cada persona y después lo que viene, con una
  meta diaria y una racha.
- **Decidir**: una decisión a la vez, contestada con un toque, las teclas `1` a `4` o tus propias palabras (dictadas, donde el
  navegador lo permite).
- **Tareas**: el único lugar donde vive un pendiente. Cada tarea lleva su contexto y su fuente, para que quien la cierre no tenga
  que ir a buscar.
- **Fallos**: reportes con fotos, gravedad y un estado que solo mueve el dueño. Un toque copia un prompt para tu agente de código.
- **Semana**: qué se movió en cada app esta semana.
- **Equipo**: quién entra. Solo las personas de la lista, con correo verificado; el dueño invita desde la web y ve cada conexión de
  agente.
- **Puerta MCP**: un servidor MCP remoto con su propio inicio de sesión OAuth, para que tus agentes lean y (cuando lo permitas)
  escriban en el mismo tablero.
- **Respaldos**: Firestore y D1 a tu computadora y, si quieres, cada día a Cloudflare R2, con una restauración que solo vuelve a
  crear lo que falta.

## Cómo funciona

```mermaid
flowchart LR
  subgraph team["Tu equipo"]
    B["Navegador o app instalada"]
    C["Claude: claude.ai, escritorio, Claude Code"]
  end
  subgraph fb["Firebase (plan gratis)"]
    H["Hosting: la web estática, sin build"]
    A["Auth: inicio con Google"]
    F[("Firestore: apps, tareas, fallos, notas, equipo")]
  end
  subgraph cf["Cloudflare Workers (plan gratis)"]
    W["Worker: puerta MCP + OAuth"]
    K[("KV + D1: uso, llamadas, turnos")]
    R[("R2: respaldo diario, opcional")]
  end
  B --> H
  B --> A
  B <--> F
  C -- "MCP por HTTPS" --> W
  W -- "la sesión de la persona, las mismas reglas" --> F
  W --> K
  W -.-> R
```

Una decisión, de punta a punta:

```mermaid
sequenceDiagram
  participant Agente as Tu agente (Claude)
  participant Puerta as Puerta MCP
  participant Tu as Tú (web o teléfono)
  Agente->>Puerta: create_task(texto, contexto, fuente, opciones, recomendación)
  Note over Puerta: las reglas de Firestore revisan la forma, el autor y las fechas
  Tu->>Tu: Resumen, luego Decidir: tocas una opción
  Note over Tu: la respuesta queda en la tarea y la tarea se cierra
  Agente->>Puerta: get_task
  Puerta-->>Agente: la tarea con tu respuesta
```

Bibliotecario no lleva IA adentro ni factura de IA: la inteligencia es el asistente que ya usas. La web son módulos ES servidos tal
cual, las reglas de Firestore son la puerta real y el Worker solo agrega la puerta MCP, su inicio de sesión y los respaldos.

## Instalación (unos 15 minutos)

Necesitas una cuenta de Google, una de Cloudflare, Node 22 o más nuevo y la CLI de Firebase (`npm i -g firebase-tools`).

1. **Haz fork o clona** este repo.
2. **Firebase**: crea un proyecto en el plan gratis y activa Authentication (Google), Firestore y Hosting.
   Paso a paso: [docs/INSTALL.md](docs/INSTALL.md#1-firebase).
3. **Cloudflare**: aprieta el botón y síguelo. Crea el Worker, su espacio de KV y su base D1.

   [![Desplegar en Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Denayssam/bibliotecario-oss)

   (El botón despliega https://github.com/Denayssam/bibliotecario-oss. En tu fork, cambia el enlace por la URL de tu fork. A mano: [docs/INSTALL.md](docs/INSTALL.md#2-cloudflare).)
4. **Conecta las dos y publica la web**:

   ```
   npm ci
   firebase login
   npm run setup -- --project <id-del-proyecto-firebase> --worker <url-del-worker> --tz <Tu/Zona> --owner <tu@example.com> --name "<Tu nombre>" --deploy
   ```

   Haz commit de los cuatro archivos que escribe (`public/config.js`, `wrangler.toml`, `firebase.json`, `.firebaserc`): ninguno
   lleva un secreto. Luego despliega el Worker otra vez para que tome el id de tu proyecto (`npx wrangler@4 deploy`, o haz push a
   tu fork si el botón lo conectó).
   ¿Tu equipo trabaja en inglés? Agrega `--lang en`: la web y la puerta MCP hablan inglés (más en las preguntas frecuentes).
5. Abre `https://<id-del-proyecto-firebase>.web.app`, entra con Google, agrega tu primera app e invita a tu equipo en **Equipo**.

## Conecta tu agente

Bibliotecario es la memoria compartida de un equipo que trabaja con agentes de IA: cada agente de cada persona lee las mismas
apps, tareas y fallos, y deja su trabajo donde los demás (y las personas) lo van a ver. Un agente puede tomar una tarea por dos
horas (`take_task`) para que dos agentes no hagan lo mismo, y la cierra con un recibo: qué cambió, enlaces, pruebas que corrió y
qué no hizo.

La puerta es un servidor MCP remoto (Streamable HTTP) con su propio inicio de sesión OAuth: cada persona entra con la cuenta de
Google que está en el equipo, y el dueño ve cada conexión en **Equipo** y puede cortar cualquiera.

**Claude** (claude.ai o la app de escritorio): **Settings → Connectors → Add custom connector**, pega `https://<tu-worker>/mcp` y
entra.

**Claude Code**:

```
claude mcp add --transport http bibliotecario https://<tu-worker>/mcp
```

y luego corre `/mcp` en Claude Code y entra.

<details>
<summary><b>Otros clientes MCP</b> (deberían funcionar, aún sin probar)</summary>

El inicio de sesión solo regresa a claude.ai, claude.com, `https://vscode.dev/redirect` y una dirección loopback
(`http://localhost` o `http://127.0.0.1`, cualquier puerto): `coreRedirectAllowed` en `worker/src/door-core.js`. VS Code y Codex
documentan esos regresos para el inicio de sesión MCP, y el equipo de Cursor dice que entra por `http://localhost`, así que
deberían conectarse también, pero **hoy solo Claude está probado**. Los esquemas propios como `cursor://` se rechazan. Si tu
cliente no logra entrar, abre un issue con su nombre y el regreso que mandó.

</details>

**Las escrituras empiezan apagadas.** Una instalación nueva publica solo las seis herramientas de lectura, y una llamada que
escribe contesta que la puerta es de solo lectura. Cuando confíes en lo que leen tus agentes, enciende las escrituras:

```
npm run setup -- --writes on     # pone DOOR_WRITES = "on" en wrangler.toml
npx wrangler@4 deploy            # o haz push a tu fork si el botón lo conectó
```

(`--writes off` las vuelve a apagar.) Con escrituras, cada una pasa igual por las reglas de Firestore con la sesión de la persona,
solo el dueño cambia el estado de un fallo y una conexión hecha como "Solo lectura" sigue sin escribir.

El proyecto está descrito para agentes en [llms.txt](llms.txt).

## Herramientas MCP

Catorce herramientas. Sus nombres, sus parámetros y sus valores son los mismos en todos los idiomas (son la API); sus descripciones,
las instrucciones y las respuestas van en el idioma de la edición, como la interfaz: español, o inglés con `lang: 'en'`.

| Lectura (siempre) | | Escritura (con `DOOR_WRITES = "on"`) | |
| --- | --- | --- | --- |
| `list_apps` | las apps del tablero | `create_task` | una tarea con contexto, fuente, opciones y recomendación |
| `get_app` | una app: tareas pendientes, fallos abiertos, notas recientes | `reply_task` | contestar una tarea |
| `list_tasks` | tareas pendientes, por app, estado o persona | `take_task` | tomar una tarea o un fallo por dos horas, para que dos agentes no choquen |
| `get_task` | una tarea con sus respuestas | `close_task` | cerrarla con un recibo (qué cambió, enlaces, pruebas, qué quedó fuera) |
| `search_bugs` | buscar un fallo antes de reportarlo otra vez | `report_bug` | un fallo, una función que falta o un flujo confuso |
| `get_bug` | un fallo con sus comentarios | `comment_bug` | agregar lo que pasó esta vez |
| | | `add_note` | una nota en una app (un cambio de estado) |
| | | `set_bug_status` | mover el estado de un fallo (solo el dueño) |

## En Glama

Bibliotecario está en [Glama](https://glama.ai/mcp/servers/Denayssam/bibliotecario-oss): ahí puedes ver sus herramientas MCP y su puntaje de calidad, y probar el servidor con el MCP Inspector antes de instalarlo.

[![Bibliotecario en Glama](https://glama.ai/mcp/servers/Denayssam/bibliotecario-oss/badge)](https://glama.ai/mcp/servers/Denayssam/bibliotecario-oss)

## Comparación

Bibliotecario no es una suite de gestión de proyectos. Es la capa pequeña entre un equipo y sus agentes: qué necesita a una
persona, por qué y qué decidió. Si necesitas una suite completa, usa una; esta tabla está para que sepas cuál necesitas.

| | Bibliotecario | Linear | Asana | Una lista de pendientes |
| --- | --- | --- | --- | --- |
| Corre en tus propias cuentas | Sí: tu Firebase y tu Cloudflare | Servicio alojado; su página de precios no ofrece instalarlo en tus servidores | Servicio alojado; sus preguntas de precios dicen que no planean una versión instalada en tu empresa | Depende de la app |
| Gratis de operar | Sí, en los planes gratis (el respaldo a R2 es opcional) | Plan gratis, hasta 250 issues | Plan de entrada "Personal", para 1 o 2 personas | Normalmente |
| Servidor MCP oficial | Sí, en tu Worker; solo lectura hasta que enciendas las escrituras | Sí, alojado, lectura y escritura, con opción de solo lectura | Sí, alojado, con OAuth | Normalmente no |
| De dónde vino cada tarea, como campo | Sí: correo, reunión, PR, sesión de agente, chat, fallo, con fecha y enlace | No lo encontramos en las páginas que leímos | No lo encontramos en las páginas que leímos | No |
| Decisión de un toque con opciones y recomendación | Sí (Decidir) | No lo encontramos en las páginas que leímos | Aprobaciones (aprobar, pedir cambios, rechazar), del plan Advanced para arriba | No |
| Turnos y recibos de agentes (`take_task`, `close_task`) | Sí | No lo encontramos en las páginas que leímos | No lo encontramos en las páginas que leímos | No |
| Código abierto | Sí, MIT | No revisado | No revisado | Depende de la app |
| Idiomas de la interfaz | Español e inglés (`lang` en `public/config.js`) | No revisado | No revisado | Depende de la app |

<sub>Los datos de otros productos salen solo de sus propias páginas públicas, leídas en diciembre de 2026:
[Linear MCP](https://linear.app/docs/mcp), [precios de Linear](https://linear.app/pricing),
[Asana MCP](https://developers.asana.com/docs/using-asanas-mcp-server), [planes de Asana](https://asana.com/pricing),
[aprobaciones de Asana](https://help.asana.com/s/article/approvals). "No lo encontramos" y "No revisado" quieren decir que no lo
vimos ahí, no que no exista. Si algo está mal o desactualizado, un PR es bienvenido.</sub>

## Respaldos

Elige uno, o los dos:

- **Local** (por defecto): `npm run backup` guarda Firestore y D1, comprimidos, en `~/bibliotecario-respaldos` (los últimos 30),
  después de comprobar que cada respaldo se podría restaurar. Córrelo desde una tarea programada en tu computadora.
- **Cloudflare R2** (opcional): el Worker guarda Firestore en un bucket de R2 cada día y se queda con los últimos 30, así no
  depende de que una computadora esté encendida. `npm run setup -- --backup r2`, un bucket y un secreto. R2 tiene una capa gratis
  (10 GB), pero Cloudflare pide un medio de pago antes de activar R2 en una cuenta.

En los dos casos, `npm run restore -- <archivo>` te dice qué falta hoy y, con `--write`, vuelve a crear solo eso.
Paso a paso: [docs/INSTALL.md](docs/INSTALL.md#5-respaldos).

## Preguntas frecuentes

<details>
<summary><b>¿De verdad ahorra tokens?</b></summary>

Medimos lo que cuesta tener la puerta conectada y lo largas que son sus respuestas: está en
[Lo que medimos](#lo-que-medimos), con el método. Lo que ahorra en tu trabajo real no lo medimos: depende de cuánto lee hoy tu
agente para ubicarse. El mecanismo es simple: el estado de una app, lo que hizo la sesión anterior y el contexto de cada pendiente
están en una llamada corta, en vez de repartidos en el repo, los chats y los correos.

</details>

<details>
<summary><b>¿Manda mis datos a una IA?</b></summary>

No. Bibliotecario no llama a ningún modelo de IA. Tu agente lee el tablero por la puerta, con el acceso que le des, como cualquier
otro conector que le agregas a Claude.

</details>

<details>
<summary><b>¿Un agente puede cambiar cosas sin mí?</b></summary>

No en una instalación nueva: la puerta es de solo lectura hasta que pongas `DOOR_WRITES = "on"`. Con escrituras, cada una usa la
sesión de la persona y pasa por las reglas de Firestore, solo el dueño mueve el estado de un fallo y el dueño puede cortar
cualquier conexión en **Equipo**.

</details>

<details>
<summary><b>¿Funciona con ChatGPT, Cursor, Codex o VS Code?</b></summary>

Solo Claude (claude.ai, la app de escritorio y Claude Code) está probado. VS Code, Codex y Cursor entran por regresos que la
puerta acepta, así que deberían funcionar; mira [Otros clientes MCP](#conecta-tu-agente). ChatGPT no está probado y su regreso no
está en la lista. Los reportes son bienvenidos.

</details>

<details>
<summary><b>¿Hay versión en inglés?</b></summary>

Sí. El español es el idioma por defecto (se hizo para un equipo que habla español y se usó ahí cada día antes de abrirla), y la
edición entera también habla inglés: pon `lang: 'en'` en `public/config.js` (o corre `npm run setup -- --lang en`) y despliega la
web y el Worker. Cambian todas las pantallas, el inicio de sesión, los avisos, las fechas y la puerta MCP (descripciones de las
herramientas, instrucciones y respuestas); los nombres de herramientas y parámetros no cambian. Lo que escribe tu equipo (tareas,
fallos, notas) se queda en el idioma en que se escribió. Este README tiene su [versión en inglés](README.en.md), y la guía de
instalación también ([docs/INSTALL.en.md](docs/INSTALL.en.md)).

</details>

<details>
<summary><b>¿Cuántas personas y apps?</b></summary>

Una instalación es un equipo: las personas de la lista en **Equipo**, y tantas apps como agregues. Está hecho para un equipo
pequeño, y no tiene sprints, tableros kanban ni registro de horas, a propósito.

</details>

<details>
<summary><b>¿Y si dejo de usarlo?</b></summary>

Todo vive en tu propio proyecto de Firebase. `npm run backup` te lo da completo como JSON comprimido, y `npm run restore` lo
vuelve a poner.

</details>

## Desarrollo

```
npm ci
npm run lint          # en cero
npm test              # Worker, reglas de la web y las pantallas en jsdom (sin red)
npm run test:rules    # reglas de Firestore en el emulador (Java + CLI de Firebase)
npm run measure       # los números de "Lo que medimos"
```

La web son módulos ES servidos tal cual (`public/`), con el SDK de Firebase desde gstatic. Cada pantalla es un archivo; la lógica
sin DOM vive en `*-rules.js` y la comparten el Worker y las pruebas. Los colores son tokens (claro y oscuro), las zonas de toque
miden 44 px y la CSP descarta los atributos `style` en línea (usa `el()` de `ui.js`).

**Agrega tus propias pantallas**: `public/extras.js` es donde se registran las rutas extra (`extraRoutes`, `homeRoute` y ganchos
para entrar y salir). El núcleo nunca importa una pantalla que no es suya.

## Hoja de ruta y cómo contribuir

Lo que puede venir (publicar la puerta en directorios MCP, soporte probado para más agentes, más idiomas, una versión
alojada) está en [docs/ROADMAP.md](docs/ROADMAP.md). Es una propuesta, no una promesa. Las ideas, los reportes de fallos y los pull
requests son bienvenidos, en español o en inglés: mira [CONTRIBUTING.md](CONTRIBUTING.md).

## Licencia

MIT, mira [LICENSE](LICENSE).

Built by [Fluxo Tech AI](https://fluxotechai.com).
