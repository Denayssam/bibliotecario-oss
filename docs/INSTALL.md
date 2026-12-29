# Instalar Bibliotecario

**Español** · [English](INSTALL.en.md)

Tres piezas, todas en planes gratis: **Firebase** (la web, el inicio de sesión con Google y la base de datos), **Cloudflare
Workers** (la puerta MCP para Claude y unas pocas llamadas de la web) y **tu computadora** (la configuración y los respaldos). Unos
15 minutos.

Antes de empezar: una cuenta de Google, una de Cloudflare, Node 22 o más nuevo y la CLI de Firebase (`npm i -g firebase-tools`, y
luego `firebase login`).

## 1. Firebase

1. Entra a la [consola de Firebase](https://console.firebase.google.com) y elige **Add project**. No hace falta Google Analytics.
   Anota el **id del proyecto** (Project settings → General), por ejemplo `mi-tablero`.
2. **Build → Authentication → Get started → Sign-in method**: activa **Google**. Si quieres, activa también **Email/Password →
   Email link** (un inicio de respaldo; el plan gratis limita cuántos enlaces salen por día).
3. **Build → Firestore Database → Create database**, en modo producción, en la región más cercana a tu equipo. Las reglas salen de
   este repo en el paso 3; mientras tanto nadie puede leer nada.
4. **Build → Hosting → Get started**. No necesitas seguir sus pasos de la CLI: `npm run setup -- --deploy` publica la web.
5. **Project settings → General → Your apps → Add app → Web** (cualquier apodo, sin marcar Hosting). Desde ahí Firebase Hosting
   sirve la configuración web en `/__/firebase/init.json`, que la app lee: no hay nada que pegar en el código.

## 2. Cloudflare

**Con el botón** (en el README): hace un fork del repo en tu GitHub, crea el Worker `bibliotecario`, un espacio de KV (`USAGE`) y
una base D1 (`bibliotecario`), y despliega. Cuando te pida las variables, usa el id de tu proyecto de Firebase y
`https://<id-del-proyecto>.web.app` (o tu propio dominio), y deja `DOOR_WRITES` en `off` (sección 4). Al final te da la dirección
del Worker, como `https://bibliotecario.<tu-cuenta>.workers.dev`.

El enlace del botón es `https://deploy.workers.cloudflare.com/?url=<url del repo>`: pon ahí la URL de tu fork en el README.

**A mano**, desde la carpeta del repo:

```
npx wrangler@4 login
npx wrangler@4 kv namespace create USAGE        # pega el id que imprime bajo [[kv_namespaces]] en wrangler.toml
npx wrangler@4 d1 create bibliotecario          # pega el database_id bajo [[d1_databases]]
npx wrangler@4 deploy
```

El Worker crea sus tres tablas de D1 solo, la primera vez que corre (`worker/schema.sql` las lista). No necesita ningún secreto.

## 3. Conéctalas y publica la web

```
npm ci
npm run setup -- --project <id-del-proyecto> --worker https://bibliotecario.<tu-cuenta>.workers.dev --tz America/Mexico_City \
                 --owner tu@example.com --name "Tu nombre" --deploy
```

- Sin banderas te pregunta cada valor. `--tz` es la zona horaria de tu equipo (un nombre IANA): cada "día" de la app es un día ahí.
- Escribe `public/config.js`, `wrangler.toml` (las dos variables), `firebase.json` (su Content-Security-Policy permite tu Worker) y
  `.firebaserc`. Haz commit de ellos; ninguno lleva un secreto.
- `--deploy` publica las reglas de Firestore y la web. `--owner` te agrega como primer dueño, con tu sesión de la CLI de Firebase.
- `--writes on|off` decide si los agentes de IA pueden escribir por la puerta MCP (sección 4). Sin la bandera se queda lo que diga
  `wrangler.toml`: `off` en una instalación nueva. `--backup r2|local` enciende o apaga el respaldo del Worker a R2 (sección 5).
- `--lang es|en` es el idioma de la web y de la puerta MCP (`lang` en `public/config.js`): `es` por defecto, `en` para un equipo que
  trabaja en inglés. Sin la bandera se queda el que haya. Si lo cambias, despliega otra vez la web y el Worker.
- Si el Worker se desplegó antes de que tuvieras estos valores, despliégalo otra vez (`npx wrangler@4 deploy`), o pon
  `FIREBASE_PROJECT_ID` y `WEB_ORIGIN` en el panel de Cloudflare (Workers → bibliotecario → Settings → Variables).

Abre `https://<id-del-proyecto>.web.app`, entra con Google y agrega tu primera app. Invita al resto del equipo en **Equipo**:
entran con la cuenta de Google del correo que escribiste. Si nadie logra entrar, `npm run members -- owner <correo> <Nombre>` agrega
a alguien desde tu computadora.

**Tu propio dominio** (opcional): Hosting → Add custom domain, luego `npm run setup -- --domain app.tu-equipo.com --deploy` y agrega
el dominio en Authentication → Settings → Authorized domains. Así el inicio con Google corre en tu dominio (lo necesitan Safari y la
app instalada en iPhone); agrega `https://<tu-dominio>/__/auth/handler` a las URI de redirección autorizadas del "Web client" en la
consola de Google Cloud → APIs & Services → Credentials.

## 4. Conecta tus agentes

Claude → **Settings → Connectors → Add custom connector** → `https://<tu-worker>/mcp`. Se abre la página `/conectar` de tu web:
entra con la cuenta del equipo y aprueba. Cada persona conecta su propio Claude; el dueño ve cada conexión en **Equipo** y puede
cortar cualquiera. Una conexión puede ser de solo lectura.

Claude Code: `claude mcp add --transport http bibliotecario https://<tu-worker>/mcp`, y luego `/mcp` para entrar. Otros clientes y
qué está probado: [Conecta tu agente](../README.md#conecta-tu-agente) en el README.

**Escrituras por la puerta.** Las decide la variable `DOOR_WRITES` del Worker, que viene en `"off"`: los agentes pueden leer apps,
tareas y fallos, y ninguna herramienta que escribe (`report_bug`, `add_note`, `comment_bug`, `reply_task`, `create_task`,
`close_task`, `take_task`, `set_bug_status`) se publica; si la llaman, contesta que la puerta es de solo lectura. Para encender las
escrituras:

```
npm run setup -- --writes on
npx wrangler@4 deploy
```

Cámbialo en `wrangler.toml` (setup lo hace), no solo en el panel de Cloudflare: el siguiente `wrangler deploy` vuelve a poner lo que
diga `wrangler.toml`. Con escrituras, las reglas de Firestore revisan igual cada escritura con la sesión de la persona, como lo
hacen para la web.

## 5. Respaldos

Dos formas, y puedes usar las dos: **local** (tu computadora, la opción por defecto) o **Cloudflare R2** (el Worker, cada día). Las
dos escriben el mismo archivo, así que la misma restauración sirve para cualquiera.

### Local

Desde tu computadora, con tu sesión de la CLI de Firebase y `npx wrangler@4 login`:

```
npm run backup                         # Firestore + D1, gzip, en ~/bibliotecario-respaldos (guarda los últimos 30)
npm run restore -- <archivo.json.gz>   # qué falta hoy; agrega --write para volver a crear solo eso
npm run restore:d1 -- <archivo.sql.gz>
```

Cada respaldo se carga en una base vacía antes de guardarse: si no se pudiera restaurar, el comando falla. Pon
`BIBLIOTECARIO_BACKUP_COPY=/ruta/en/otro/disco` para guardar una segunda copia. Corre `npm run backup` desde una tarea programada
(cron, el Programador de tareas o launchd) una vez al día.

### Cloudflare R2

El Worker guarda `members`, `projects`, `tasks` y `notes` (con sus comentarios) cada día a las 09:17 UTC, en gzip, bajo
`firestore/` en un bucket, y se queda con los últimos 30. Vuelve a leer el archivo antes de guardarlo y nunca guarda uno vacío.
Las fotos de los fallos y las tablas de D1 (conexiones, turnos de tareas, contadores) quedan solo en el respaldo local.

Lo que hay que saber antes:

- **R2 tiene que estar activado en tu cuenta de Cloudflare** (panel → R2 → Overview). Cloudflare pide un medio de pago antes de
  activar R2, aunque te quedes dentro de la capa gratis (10 GB de almacenamiento al mes). Los respaldos de un equipo pequeño quedan
  muy por debajo, pero es tu cuenta y tu tarjeta: revisa la página de precios de R2 de Cloudflare.
- **El respaldo tiene que leer Firestore sin una persona**, así que usa una cuenta de servicio de Google. Crea una que solo pueda
  leer: consola de Google Cloud → tu proyecto de Firebase → IAM & Admin → Service accounts → Create, rol **Cloud Datastore
  Viewer**, luego Keys → Add key → JSON. Algunas organizaciones bloquean las llaves; entonces usa el respaldo local.
- **Cifrado:** R2 cifra cada objeto en reposo (AES-256). El respaldo no agrega una llave propia, así que quien pueda leer el bucket
  puede leer el respaldo: deja el bucket privado (así viene) y tu cuenta de Cloudflare solo para quienes son dueños de los datos.
- En el plan gratis de Workers una ejecución tiene poco tiempo de CPU (10 ms, con algo de margen). Alcanza para un tablero pequeño;
  si el registro del cron dice "Exceeded CPU limit", usa el respaldo local o el plan de pago de Workers.

Para encenderlo:

```
npm run setup -- --backup r2                        # descomenta el bucket y el cron en wrangler.toml
npx wrangler@4 r2 bucket create bibliotecario-backups
npx wrangler@4 secret put FIREBASE_SERVICE_ACCOUNT  # pega el archivo JSON de la llave completo cuando lo pida
npx wrangler@4 deploy
```

(Si tu fork ya tenía las líneas de R2 descomentadas cuando apretaste "Deploy to Cloudflare", el botón crea el bucket por ti.) Sin
el bucket o sin el secreto el cron no hace nada. Cada ejecución sale en Cloudflare → Workers → bibliotecario → Logs (`backup_ok`,
`backup_skipped` o el error). `npm run setup -- --backup local` lo apaga; los archivos que ya están en R2 se quedan ahí.

Borra el archivo JSON de la llave de tu computadora en cuanto el secreto esté puesto: el secreto es la única copia que el Worker
necesita.

### Restaurar

Desde un respaldo local, o desde R2 después de bajar el archivo (busca su nombre en el panel: R2 → bibliotecario-backups →
`firestore/`, el más nuevo va al final):

```
npx wrangler@4 r2 object get bibliotecario-backups/firestore/<archivo>.json.gz --file respaldo.json.gz --remote
npm run restore -- respaldo.json.gz            # lista lo que falta hoy, no escribe nada
npm run restore -- respaldo.json.gz --write    # vuelve a crear solo lo que falta; nunca sobrescribe ni borra
```

`--only tasks,notes` lo limita a algunas colecciones. La restauración corre desde tu computadora con tu sesión de la CLI de
Firebase.

## Desarrollo local

No hay paso de build ni vista previa local todavía: prueba los cambios en un segundo proyecto de Firebase. `npm test` corre las
pruebas del Worker y de la web sin red (las pantallas en jsdom con un Firebase falso); `npm run test:rules` revisa las reglas de
Firestore en el emulador (hace falta Java). `npm run measure` repite los números de tokens del README.
