# Bibliotecario

A private board for a small team: your apps, the tasks that need a person, the bugs people ran into, an executive summary of what
needs you today, and a one-at-a-time flow to decide. Your AI assistant (Claude) connects to it through an MCP door, so it can read
the state of an app, report a bug or leave you a decision with its context instead of a loose to-do in a chat.

It runs on the free plans of Firebase (web, sign-in, database) and Cloudflare Workers (the MCP door). No build step, no server to
keep running, no AI bill: the AI is the assistant you already use.

> Screenshots: _coming soon_ (Resumen, Decidir, a task with "De dónde viene", Fallos).

## What you get

- **Apps**: the list of your apps (a name and, if you want, its GitHub repo). Tasks and bugs belong to an app.
- **Resumen**: an executive summary. Decisions first, then what is waiting on each person, then what comes later.
- **Decidir**: one decision at a time, with its options and the recommendation, answered in a tap. A streak keeps you going.
- **Tareas**: the only place a pending item lives. Every task carries its context and its source ("De dónde viene": a mail, a
  meeting, a session, a PR), so whoever closes it does not need to go looking.
- **Fallos**: bug reports with photos, severity and a state that only the owner moves. One tap copies a prompt for your code agent.
- **Semana**: what moved in each app this week.
- **Equipo**: who gets in. Only the people on the list, with a verified e-mail; the owner invites from the web.
- **MCP door** for Claude: `list_apps`, `get_app`, `search_bugs`, `get_bug`, `report_bug`, `add_note`, `comment_bug`, `list_tasks`,
  `get_task`, `reply_task`, `create_task`, `take_task`, `close_task`, `set_bug_status`. Writes go with the person's own session, so
  the Firestore rules stay the real gate.
- **Backups** of Firestore and D1 to your computer, with a restore that only re-creates what is missing.

The interface is in Spanish (it was built for a Spanish-speaking team). Translations are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Install (about 15 minutes)

You need a Google account, a Cloudflare account, Node 22+ and the Firebase CLI (`npm i -g firebase-tools`).

1. **Fork or clone** this repo.
2. **Firebase**: create a project on the free plan, turn on Authentication (Google), Firestore and Hosting.
   Step by step: [docs/INSTALL.md](docs/INSTALL.md#1-firebase).
3. **Cloudflare**: press the button and follow it. It creates the Worker, its KV namespace and its D1 database.

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/REPLACE-WITH-OWNER/bibliotecario)

   (The button deploys https://github.com/REPLACE-WITH-OWNER/bibliotecario. In your fork, change the link to your fork's URL. By hand instead: [docs/INSTALL.md](docs/INSTALL.md#2-cloudflare).)
4. **Connect both and publish the web**:

   ```
   npm ci
   firebase login
   npm run setup -- --project <firebase-project-id> --worker <worker-url> --tz <Your/Zone> --owner <you@example.com> --name "<You>" --deploy
   ```

   Commit the four files it writes (`public/config.js`, `wrangler.toml`, `firebase.json`, `.firebaserc`): none holds a secret.
   Then deploy the Worker once more so it picks up your project id (`npx wrangler@4 deploy`, or push to your fork if the button
   connected it).
5. Open `https://<firebase-project-id>.web.app`, sign in with Google, add your first app and invite your team in **Equipo**.

## Connect Claude

In Claude: **Settings → Connectors → Add custom connector**, paste `https://<your-worker>/mcp` and sign in with the Google account
that is on your team. Claude now sees the tools above. The same address is shown in the web, in **Equipo**, together with the
assistants that are connected (you can disconnect any of them there).

The door only accepts sign-in redirects back to claude.ai, claude.com and localhost (Claude Code): see `redirectAllowed` in
`worker/src/mcp.js` to allow another client.

## Backups

`npm run backup` saves Firestore and D1, compressed, in `~/bibliotecario-respaldos` (the last 30), after checking that each backup
could be restored. `npm run restore -- <file>` tells you what is missing today and, with `--write`, re-creates only that. Run it from a
scheduled task on your computer. Details and the R2 option: [docs/INSTALL.md](docs/INSTALL.md#5-backups).

## Develop

```
npm ci
npm run lint          # must be zero
npm test              # Worker, rules of the web and the core screens in jsdom (no network)
npm run test:rules    # Firestore rules in the emulator (Java + Firebase CLI)
```

The web is plain ES modules served as they are (`public/`), with the Firebase SDK from gstatic. Every screen is one file; logic
without DOM lives in `*-rules.js` and is shared with the Worker and the tests. Colors are tokens (light and dark), touch targets are
44 px, and the CSP drops inline `style` attributes (use `el()` from `ui.js`).

**Add your own screens**: `public/extras.js` is where extra routes register (`extraRoutes`, `homeRoute`, and hooks for sign-in and
sign-out). The core never imports a screen it does not own.

## Español

Bibliotecario es un tablero privado para un equipo pequeño: sus apps, las tareas que necesitan a una persona, los fallos que alguien
sufrió, un resumen ejecutivo de lo que te espera hoy y un flujo para decidir una cosa a la vez. Tu asistente (Claude) se conecta por
una puerta MCP: lee el estado de una app, reporta un fallo o te deja una decisión con su contexto y su fuente.

Corre en los planes gratis de Firebase y Cloudflare Workers. Para instalarlo sigue los pasos de arriba ("Install") o
[docs/INSTALL.md](docs/INSTALL.md). La interfaz está en español. Las ideas y los arreglos son bienvenidos: abre un issue o un PR.

## License

MIT, see [LICENSE](LICENSE).
