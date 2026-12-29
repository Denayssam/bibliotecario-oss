# Install Bibliotecario

[Español](INSTALL.md) · **English**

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
`https://<project-id>.web.app` (or your own domain), and leave `DOOR_WRITES` as `off` (section 4). At the end you get the Worker address, like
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
                 --owner you@example.com --name "You" --lang en --deploy
```

- Without flags it asks for each value. `--tz` is your team's time zone (an IANA name): every "day" in the app is a day there.
- It writes `public/config.js`, `wrangler.toml` (the two vars), `firebase.json` (its Content-Security-Policy allows your Worker)
  and `.firebaserc`. Commit them; none holds a secret.
- `--deploy` publishes the Firestore rules and the web. `--owner` adds you as the first owner, with your Firebase CLI login.
- `--writes on|off` decides whether AI agents may write through the MCP door (section 4). Without it, what `wrangler.toml` says stays:
  `off` in a new install. `--backup r2|local` turns the Worker's R2 backup on or off (section 5).
- `--lang es|en` is the language of the web and of the MCP door (`lang` in `public/config.js`): `es` (Spanish) by default, `en` for
  a team that works in English. Without the flag the current one stays. If you change it, deploy the web and the Worker again.
- If the Worker was deployed before you had these values, deploy it again (`npx wrangler@4 deploy`), or set `FIREBASE_PROJECT_ID`
  and `WEB_ORIGIN` in the Cloudflare dashboard (Workers → bibliotecario → Settings → Variables).

Open `https://<project-id>.web.app`, sign in with Google and add your first app. Invite the rest of the team in **Equipo**: they
sign in with the Google account of the address you typed. If nobody can get in, `npm run members -- owner <email> <Name>` adds
someone from your computer.

**Your own domain** (optional): Hosting → Add custom domain, then `npm run setup -- --domain app.your-team.com --deploy` and add the
domain to Authentication → Settings → Authorized domains. Google sign-in then runs on your domain (needed by Safari and the
installed iPhone app); add `https://<your-domain>/__/auth/handler` to the authorized redirect URIs of the "Web client" in Google
Cloud console → APIs & Services → Credentials.

## 4. Connect your agents

Claude → **Settings → Connectors → Add custom connector** → `https://<your-worker>/mcp`. It opens your web's `/conectar` page: sign
in with your team account and approve. Each person connects their own Claude; the owner sees every connection in **Equipo** and can
cut any of them. A connection can be read-only.

Claude Code: `claude mcp add --transport http bibliotecario https://<your-worker>/mcp`, then `/mcp` to sign in. Other clients and
what is tested: [Connect your agent](../README.en.md#connect-your-agent) in the README.

**Writes through the door.** The Worker var `DOOR_WRITES` decides it, and it ships as `"off"`: agents can read apps, tasks and bugs,
and every write tool (`report_bug`, `add_note`, `comment_bug`, `reply_task`, `create_task`, `close_task`, `take_task`,
`set_bug_status`) is not published and answers that the door is read-only. To turn writes on:

```
npm run setup -- --writes on
npx wrangler@4 deploy
```

Change it in `wrangler.toml` (setup does that), not only in the Cloudflare dashboard: the next `wrangler deploy` puts back what
`wrangler.toml` says. With writes on, the Firestore rules still check every write with the person's own session, as they do for the
web.

## 5. Backups

Two ways, and you can use both: **local** (your computer, the default) or **Cloudflare R2** (the Worker, every day). Both write the
same file, so the same restore works for either.

### Local

From your computer, with your Firebase CLI login and `npx wrangler@4 login`:

```
npm run backup                     # Firestore + D1, gzip, in ~/bibliotecario-respaldos (keeps the last 30)
npm run restore -- <file.json.gz>  # what is missing today; add --write to re-create only that
npm run restore:d1 -- <file.sql.gz>
```

Each backup is loaded into an empty database before it is kept: if it could not be restored, the command fails. Set
`BIBLIOTECARIO_BACKUP_COPY=/path/on/another/disk` to keep a second copy. Run `npm run backup` from a scheduled task (cron, Task
Scheduler or launchd) once a day.

### Cloudflare R2

The Worker saves `members`, `projects`, `tasks` and `notes` (with their comments) every day at 09:17 UTC, gzipped, under
`firestore/` in a bucket, and keeps the last 30. It reads the file back before keeping it and never keeps an empty one. Bug photos
and the D1 tables (connections, task turns, counters) stay in the local backup only.

What to know first:

- **R2 must be enabled on your Cloudflare account** (dashboard → R2 → Overview). Cloudflare asks for a payment method before it
  enables R2, even if you stay inside the free tier (10 GB of storage a month). A small team's backups are far below that, but it
  is your account and your card: check Cloudflare's R2 pricing page.
- **The backup needs to read Firestore without a person**, so it uses a Google service account. Make one that can only read:
  Google Cloud console → your Firebase project → IAM & Admin → Service accounts → Create, role **Cloud Datastore Viewer**, then
  Keys → Add key → JSON. Some organizations block keys; then use the local backup.
- **Encryption:** R2 encrypts every object at rest (AES-256). The backup adds no key of its own, so whoever can read the bucket can
  read the backup: keep the bucket private (the default) and your Cloudflare account to the people who own the data.
- On the Workers free plan a run has little CPU time (10 ms, with some slack). That is fine for a small board; if the cron log shows
  "Exceeded CPU limit", use the local backup or the Workers paid plan.

Turn it on:

```
npm run setup -- --backup r2                      # uncomments the bucket and the cron in wrangler.toml
npx wrangler@4 r2 bucket create bibliotecario-backups
npx wrangler@4 secret put FIREBASE_SERVICE_ACCOUNT  # paste the whole JSON key file when it asks
npx wrangler@4 deploy
```

(If your fork already had the R2 lines uncommented when you pressed "Deploy to Cloudflare", the button creates the bucket for you.)
Without the bucket or the secret the cron does nothing. Each run shows in Cloudflare → Workers → bibliotecario → Logs
(`backup_ok`, `backup_skipped` or the error). `npm run setup -- --backup local` turns it off; the files already in R2 stay there.

Delete the JSON key file from your computer once the secret is set: the secret is the only copy the Worker needs.

### Restore

From a local backup, or from R2 after downloading the file (find its name in the dashboard: R2 → bibliotecario-backups →
`firestore/`, the newest is last):

```
npx wrangler@4 r2 object get bibliotecario-backups/firestore/<file>.json.gz --file backup.json.gz --remote
npm run restore -- backup.json.gz            # lists what is missing today, writes nothing
npm run restore -- backup.json.gz --write    # re-creates only what is missing; never overwrites or deletes
```

`--only tasks,notes` limits it to some collections. The restore runs from your computer with your Firebase CLI login.

## Local development

There is no build step and no local preview yet: try changes on a second Firebase project. `npm test` runs the Worker and web
tests with no network (the screens in jsdom with a fake Firebase); `npm run test:rules` checks the Firestore rules in the emulator
(Java needed).
