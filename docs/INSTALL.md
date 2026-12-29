# Install Bibliotecario

Three pieces, all on free plans: **Firebase** (the web, Google sign-in and the database), **Cloudflare Workers** (the MCP door for
Claude and a few calls of the web) and **your computer** (setup and backups). About 15 minutes.

Before you start: a Google account, a Cloudflare account, Node 22 or newer, and the Firebase CLI (`npm i -g firebase-tools`, then
`firebase login`).

## 1. Firebase

1. Go to the [Firebase console](https://console.firebase.google.com) and **Add project**. Google Analytics is not needed.
   Write down the **project id** (Project settings → General), for example `my-team-board`.
2. **Build → Authentication → Get started → Sign-in method**: enable **Google**. Optionally enable **Email/Password → Email link**
   too (a fallback sign-in; the free plan limits how many links go out per day).
3. **Build → Firestore Database → Create database**, in production mode, in the region closest to your team. The rules come from
   this repo in step 3; until then nobody can read anything.
4. **Build → Hosting → Get started**. You do not need to follow its CLI steps: `npm run setup -- --deploy` publishes the web.
5. **Project settings → General → Your apps → Add app → Web** (any nickname, no Hosting checkbox needed). Firebase Hosting then
   serves the web config at `/__/firebase/init.json`, which the app reads: nothing to paste in the code.

## 2. Cloudflare

**With the button** (README): it forks the repo into your GitHub, creates the Worker `bibliotecario`, a KV namespace (`USAGE`) and a
D1 database (`bibliotecario`), and deploys. When it asks for the variables, use your Firebase project id and
`https://<project-id>.web.app` (or your own domain). At the end you get the Worker address, like
`https://bibliotecario.<your-account>.workers.dev`.

The button link is `https://deploy.workers.cloudflare.com/?url=<repo url>`: put your fork's URL there in the README.

**By hand**, from the repo folder:

```
npx wrangler@4 login
npx wrangler@4 kv namespace create USAGE        # paste the id it prints under [[kv_namespaces]] in wrangler.toml
npx wrangler@4 d1 create bibliotecario          # paste the database_id under [[d1_databases]]
npx wrangler@4 deploy
```

The Worker creates its three D1 tables by itself the first time it runs (`worker/schema.sql` lists them). It needs no secret.

## 3. Connect them and publish the web

```
npm ci
npm run setup -- --project <project-id> --worker https://bibliotecario.<your-account>.workers.dev --tz America/Mexico_City \
                 --owner you@example.com --name "You" --deploy
```

- Without flags it asks for each value. `--tz` is your team's time zone (an IANA name): every "day" in the app is a day there.
- It writes `public/config.js`, `wrangler.toml` (the two vars), `firebase.json` (its Content-Security-Policy allows your Worker)
  and `.firebaserc`. Commit them; none holds a secret.
- `--deploy` publishes the Firestore rules and the web. `--owner` adds you as the first owner, with your Firebase CLI login.
- If the Worker was deployed before you had these values, deploy it again (`npx wrangler@4 deploy`), or set `FIREBASE_PROJECT_ID`
  and `WEB_ORIGIN` in the Cloudflare dashboard (Workers → bibliotecario → Settings → Variables).

Open `https://<project-id>.web.app`, sign in with Google and add your first app. Invite the rest of the team in **Equipo**: they
sign in with the Google account of the address you typed. If nobody can get in, `npm run members -- owner <email> <Name>` adds
someone from your computer.

**Your own domain** (optional): Hosting → Add custom domain, then `npm run setup -- --domain app.your-team.com --deploy` and add the
domain to Authentication → Settings → Authorized domains. Google sign-in then runs on your domain (needed by Safari and the
installed iPhone app); add `https://<your-domain>/__/auth/handler` to the authorized redirect URIs of the "Web client" in Google
Cloud console → APIs & Services → Credentials.

## 4. Connect Claude

Claude → **Settings → Connectors → Add custom connector** → `https://<your-worker>/mcp`. It opens your web's `/conectar` page: sign
in with your team account and approve. Each person connects their own Claude; the owner sees every connection in **Equipo** and can
cut any of them. A connection can be read-only.

## 5. Backups

From your computer, with your Firebase CLI login and `npx wrangler@4 login`:

```
npm run backup                     # Firestore + D1, gzip, in ~/bibliotecario-respaldos (keeps the last 30)
npm run restore -- <file.json.gz>  # what is missing today; add --write to re-create only that
npm run restore:d1 -- <file.sql.gz>
```

Each backup is loaded into an empty database before it is kept: if it could not be restored, the command fails. Set
`BIBLIOTECARIO_BACKUP_COPY=/path/on/another/disk` to keep a second copy. Run `npm run backup` from a scheduled task (cron, Task
Scheduler or launchd) once a day.

**Next step (not built yet): R2.** A Worker cron that writes the same backup to a Cloudflare R2 bucket, so it does not depend on a
computer being on. Contributions welcome.

## Local development

There is no build step and no local preview yet: try changes on a second Firebase project. `npm test` runs the Worker and web
tests with no network (the screens in jsdom with a fake Firebase); `npm run test:rules` checks the Firestore rules in the emulator
(Java needed).
