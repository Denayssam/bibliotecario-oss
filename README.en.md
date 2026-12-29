<div align="center">

<img src="public/icons/icon-192.png" width="84" height="84" alt="Bibliotecario logo">

# Bibliotecario

**So your AI agents do not burn tokens and usage limits rediscovering the same things, and leave you decisions with context, not loose to-dos.**

A small board, on your own accounts, for a team and its AI agents. An agent reads the state of an app in one call, leaves a note
when it finishes so the next one does not start from zero, and whatever needs a person reaches you as a decision with options and
a recommendation, answered with one tap.

[Español](README.md) · **English**

[![License: MIT](https://img.shields.io/badge/license-MIT-2f6fde)](LICENSE)
[![MCP: remote, OAuth](https://img.shields.io/badge/MCP-remote%20%C2%B7%20OAuth-6c47ff)](#connect-your-agent)
[![Runs on free plans](https://img.shields.io/badge/runs%20on-Firebase%20%2B%20Cloudflare%20free%20plans-f38020)](#install-about-15-minutes)
[![No build step](https://img.shields.io/badge/build%20step-none-444)](#develop)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-2ea44f)](CONTRIBUTING.md)

[Save tokens](#save-tokens-and-usage-limits) · [Install](#install-about-15-minutes) · [How it works](#how-it-works) ·
[MCP tools](#mcp-tools) · [Compare](#how-it-compares) · [FAQ](#faq)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Denayssam/bibliotecario-oss)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/resumen-desktop-dark-en.png">
  <img src="docs/screenshots/resumen-desktop-light-en.png" alt="Summary: three decisions waiting, with the assistant's recommendation and one button per option">
</picture>

<sub>Screens of this edition, taken from its own code with a made-up team (Acme Web, Acme Mobile; Ana, Luis, Sofia), with the edition in English (`lang: 'en'`).</sub>

## Save tokens and usage limits

"How do I use Claude all day without burning through my usage limits?" is one of the questions communities ask most. Much of the
spend is not new work: it is each agent re-reading half the repo to get its bearings, rediscovering what another agent solved
yesterday, or digging through old chats and mails for where a to-do came from. Bibliotecario goes after those three leaks:

| | Without Bibliotecario | With Bibliotecario |
| --- | --- | --- |
| **1. An app's context** | The agent reads the README, the docs and the history to learn what is pending and what is broken. | `get_app` returns, in one call, the repo, the pending tasks, the open bugs and the recent notes. It is capped: 20 tasks, 15 bugs and 15 notes. |
| **2. What was already done** | The next session rediscovers it: what changed, what was tested, what was left out. | Each branch or session leaves a note (`add_note`) or closes its task with a receipt (`close_task`: what changed, links, tests, what it did not do). The next agent reads the notes in `get_app` and the receipt in `get_task`. |
| **3. The to-dos** | They live in old chats and mails; someone (or an agent) has to go find them and rebuild the context. | They live in one place, each with its context and its source (mail, meeting, PR, session, date). `list_tasks` brings them in order. |

And the decisions: instead of ending with "let me know what you decide" in a chat you will not reopen, the agent creates the task
with 2 to 4 options and its recommendation. You answer it in **Decide** with one tap, and the next agent reads your answer with
`get_task` instead of asking you again.

What the agent writes (notes, receipts, tasks with options) needs the door's writes on, and a fresh install is read-only, on
purpose: [how to turn them on](#connect-your-agent). Until then the agent reads, and the rest is filed from the web.

### What we measured

With `npm run measure` (in this repo): it runs the MCP door's own code with the made-up team of the screenshots, with no network and
no paid API, with the door in English (`npm run measure -- --lang en`). **Tokens ≈ characters ÷ 4**, a rule of thumb (no tokenizer
is installed), so read these as orders of magnitude.

| What your agent loads | Characters | Tokens (estimated) |
| --- | ---: | ---: |
| Tool definitions, writes off (6 tools, a fresh install) | 3,186 | ≈ 797 |
| Tool definitions, writes on (14 tools) | 14,020 | ≈ 3,505 |
| The door's instructions (`initialize`) | 3,588 to 3,870 | ≈ 897 to 968 |
| One `get_app` answer (Acme Web: 3 tasks, 1 bug) | 970 | ≈ 243 |
| One `list_tasks` answer (3 apps, 6 open tasks) | 1,204 | ≈ 301 |
| One `get_task` answer (a decision with context, source, 3 options and a recommendation) | 981 | ≈ 245 |

For reference, a comparison the project's author made of other MCP servers (we did not repeat it here: **not verified**) puts the 2
tools of Context7 at ≈ 1,829 tokens and the 24 tools of a local Notion server at ≈ 33,442. That study may count tokens another way,
so compare only orders of magnitude. Some clients load tools only when they search for them; then they weigh even less.

**Not measured:** how many tokens it saves in your real work. That depends on your repo, on how much your agent reads to get its
bearings and on how your team works. If you measure it, open an issue with your method and your numbers: it helps everyone.

## Why

Working with agents leaves a trail of half-decisions: "should the free plan export CSV?" in one chat, a failing payment in another,
a PR to review in a third. Each one needs a person, and by the time that person looks, the context is gone.

| Without it | With Bibliotecario |
| --- | --- |
| The agent ends with "let me know what you decide" in a chat you will not reopen. | The agent calls `create_task` with the context, the source (a mail, a meeting, a PR, its own session), 2 to 4 options and its recommendation. |
| You go through five tools to find out what needs you today. | **Summary** says it in one line ("3 decisions are waiting for you, in 2 apps") and lists them in order. |
| Deciding means re-reading everything. | **Decide** shows one decision at a time: press `1` to `4` (or tap) and the next one comes up. |
| The next agent asks you the same thing again. | Your answer stays on the task; any agent reads it with `get_task`, and closes the work with a receipt. |
| A bug someone hit lives in a screenshot on someone's phone. | **Bugs** keeps it with photos, severity and state, and copies a ready prompt for your code agent. |

## See it

<table>
  <tr>
    <td width="50%"><b>Decide</b>: one decision, its options and the recommendation, with the source underneath.<br><br>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/decidir-desktop-dark-en.png"><img src="docs/screenshots/decidir-desktop-light-en.png" alt="Decide: one decision with three options, the recommended one outlined"></picture></td>
    <td width="50%"><b>A task</b>: "Where it comes from", who created it and when, and its context.<br><br>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/tarea-desktop-dark-en.png"><img src="docs/screenshots/tarea-desktop-light-en.png" alt="A task page with its source, author, context and recommendation"></picture></td>
  </tr>
  <tr>
    <td width="50%"><b>Bugs</b>: what someone ran into, with a photo, severity and a state only the owner moves.<br><br>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/fallos-desktop-dark-en.png"><img src="docs/screenshots/fallos-desktop-light-en.png" alt="Bug list with counters, filters and a report with a photo"></picture></td>
    <td width="50%"><b>On the phone</b>: the same flows, installable as an app, light or dark with the system.<br><br>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/decidir-phone-dark-en.png"><img src="docs/screenshots/decidir-phone-light-en.png" width="48%" alt="Decide on a phone"></picture>
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/resumen-phone-dark-en.png"><img src="docs/screenshots/resumen-phone-light-en.png" width="48%" alt="Summary on a phone"></picture></td>
  </tr>
</table>

## What you get

- **Apps**: the list of your apps (a name and, if you want, its GitHub repo). Tasks and bugs belong to an app.
- **Summary**: an executive summary. Decisions first, then what is waiting on each person, then what comes later, with a daily
  goal and a streak.
- **Decide**: one decision at a time, answered with a tap, the keys `1` to `4`, or your own words (dictated, where the browser supports it).
- **Tasks**: the only place a pending item lives. Every task carries its context and its source, so whoever closes it does not
  need to go looking.
- **Bugs**: bug reports with photos, severity and a state that only the owner moves. One tap copies a prompt for your code agent.
- **Week**: what moved in each app this week.
- **Team**: who gets in. Only the people on the list, with a verified e-mail; the owner invites from the web and sees every agent
  connection.
- **MCP door**: a remote MCP server with its own OAuth sign-in, so your agents read and (when you allow it) write the same board.
- **Backups**: Firestore and D1 to your computer, and optionally every day to Cloudflare R2, with a restore that only re-creates
  what is missing.

## How it works

```mermaid
flowchart LR
  subgraph team["Your team"]
    B["Browser or installed app"]
    C["Claude: claude.ai, desktop, Claude Code"]
  end
  subgraph fb["Firebase (free plan)"]
    H["Hosting: the static web, no build"]
    A["Auth: Google sign-in"]
    F[("Firestore: apps, tasks, bugs, notes, team")]
  end
  subgraph cf["Cloudflare Workers (free plan)"]
    W["Worker: MCP door + OAuth"]
    K[("KV + D1: usage, door calls, claims")]
    R[("R2: daily backup, optional")]
  end
  B --> H
  B --> A
  B <--> F
  C -- "MCP over HTTPS" --> W
  W -- "the person's own sign-in, same rules" --> F
  W --> K
  W -.-> R
```

A decision, end to end:

```mermaid
sequenceDiagram
  participant Agent as Your agent (Claude)
  participant Door as MCP door
  participant You as You (web or phone)
  Agent->>Door: create_task(text, context, source, options, recommendation)
  Note over Door: Firestore rules check the shape, the author and the dates
  You->>You: Summary, then Decide: tap an option
  Note over You: the answer is saved on the task and the task closes
  Agent->>Door: get_task
  Door-->>Agent: the task with your answer
```

There is no AI inside Bibliotecario and no AI bill: the intelligence is the assistant you already use. The web is plain ES modules
served as they are, the Firestore rules are the real gate, and the Worker only adds the door, its sign-in and the backups.

## Install (about 15 minutes)

You need a Google account, a Cloudflare account, Node 22+ and the Firebase CLI (`npm i -g firebase-tools`).

1. **Fork or clone** this repo.
2. **Firebase**: create a project on the free plan, turn on Authentication (Google), Firestore and Hosting.
   Step by step: [docs/INSTALL.en.md](docs/INSTALL.en.md#1-firebase).
3. **Cloudflare**: press the button and follow it. It creates the Worker, its KV namespace and its D1 database.

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Denayssam/bibliotecario-oss)

   (The button deploys https://github.com/Denayssam/bibliotecario-oss. In your fork, change the link to your fork's URL. By hand instead: [docs/INSTALL.en.md](docs/INSTALL.en.md#2-cloudflare).)
4. **Connect both and publish the web**:

   ```
   npm ci
   firebase login
   npm run setup -- --project <firebase-project-id> --worker <worker-url> --tz <Your/Zone> --owner <you@example.com> --name "<You>" --lang en --deploy
   ```

   Commit the four files it writes (`public/config.js`, `wrangler.toml`, `firebase.json`, `.firebaserc`): none holds a secret.
   Then deploy the Worker once more so it picks up your project id (`npx wrangler@4 deploy`, or push to your fork if the button
   connected it).
5. Open `https://<firebase-project-id>.web.app`, sign in with Google, add your first app and invite your team in **Team**.

## Connect your agent

Bibliotecario is the shared memory of a team that works with AI agents: every agent of every person reads the same apps, tasks and
bugs, and leaves its work where the others (and the people) will see it. An agent can take a task for two hours (`take_task`) so two
agents do not do the same thing, and closes it with a receipt: what changed, links, tests it ran and what it did not do.

The door is a remote MCP server (Streamable HTTP) with its own OAuth sign-in: each person signs in with the Google account that is on
the team, and the owner sees every connection in **Team** and can cut any of them.

**Claude** (claude.ai or the desktop app): **Settings → Connectors → Add custom connector**, paste `https://<your-worker>/mcp` and sign in.

**Claude Code**:

```
claude mcp add --transport http bibliotecario https://<your-worker>/mcp
```

then run `/mcp` in Claude Code and sign in.

<details>
<summary><b>Other MCP clients</b> (should work, not tested yet)</summary>

The sign-in only returns to claude.ai, claude.com, `https://vscode.dev/redirect` and a loopback address (`http://localhost` or
`http://127.0.0.1`, any port): `coreRedirectAllowed` in `worker/src/door-core.js`. VS Code and Codex document those redirects for MCP
sign-in, and Cursor's team says it signs in through `http://localhost`, so they should connect too, but **only Claude is tested
today**. Custom schemes such as `cursor://` are refused. If your client fails to sign in, open an issue with its name and the
redirect it sent.

</details>

**Writes are off by default.** A fresh install publishes only the six read tools, and a write call answers that the door is
read-only. When you trust what your agents read, turn writes on:

```
npm run setup -- --writes on     # sets DOOR_WRITES = "on" in wrangler.toml
npx wrangler@4 deploy            # or push to your fork if the Deploy button connected it
```

(`--writes off` turns them off again.) With writes on, every write still goes through the Firestore rules with the person's own
session, only the owner can change a bug's state, and a connection made as "Read only" stays read-only.

The project is described for agents in [llms.txt](llms.txt).

## MCP tools

Fourteen tools. Their names, parameters and values are the same in every language (they are the API); their descriptions, the
instructions and the answers follow the edition's language, like the interface.

| Read (always on) | | Write (with `DOOR_WRITES = "on"`) | |
| --- | --- | --- | --- |
| `list_apps` | the apps of the board | `create_task` | a task with context, source, options and recommendation |
| `get_app` | one app: pending tasks, open bugs, recent notes | `reply_task` | answer a task |
| `list_tasks` | pending tasks, by app, state or person | `take_task` | take a task or a bug for two hours, so two agents do not collide |
| `get_task` | one task with its answers | `close_task` | close it with a receipt (what changed, links, tests, what was left out) |
| `search_bugs` | find a bug before reporting it again | `report_bug` | a bug, a missing feature or a confusing flow |
| `get_bug` | one bug with its comments | `comment_bug` | add what happened this time |
| | | `add_note` | a note on an app (one change of state) |
| | | `set_bug_status` | move a bug's state (the owner only) |

## On Glama

Bibliotecario is listed on [Glama](https://glama.ai/mcp/servers/Denayssam/bibliotecario-oss): browse its MCP tools and quality score, and try the server with the MCP Inspector before you install it.

[![Bibliotecario on Glama](https://glama.ai/mcp/servers/Denayssam/bibliotecario-oss/badge)](https://glama.ai/mcp/servers/Denayssam/bibliotecario-oss)

## How it compares

Bibliotecario is not a project-management suite. It is the small layer between a team and its agents: what needs a person, why, and
what they decided. If you need a full suite, use one; this table is here so you can tell which one you need.

| | Bibliotecario | Linear | Asana | A plain to-do list |
| --- | --- | --- | --- | --- |
| Runs on your own accounts | Yes: your Firebase and Cloudflare | Hosted service; no self-hosting on their pricing page | Hosted service; their pricing FAQ says they do not plan an internally hosted version | Depends on the app |
| Free to run | Yes, on the free plans (the R2 backup is optional) | Free plan, up to 250 issues | Entry plan "Personal", for 1 or 2 people | Usually |
| Official MCP server | Yes, in your Worker; read-only until you turn writes on | Yes, hosted, read and write, with a read-only option | Yes, hosted, with OAuth | Not usually |
| Where each task came from, as a field | Yes: mail, meeting, PR, agent session, chat, bug, with a date and a link | Not found on the pages we read | Not found on the pages we read | No |
| One-tap decision with options and a recommendation | Yes (Decide) | Not found on the pages we read | Approvals (approve, request changes, reject), Advanced plan and up | No |
| Agent claims and receipts (`take_task`, `close_task`) | Yes | Not found on the pages we read | Not found on the pages we read | No |
| Open source | Yes, MIT | Not checked | Not checked | Depends on the app |
| Interface languages | Spanish and English (`lang` in `public/config.js`) | Not checked | Not checked | Depends on the app |

<sub>Facts about other products come only from their own public pages, read in December 2026:
[Linear MCP](https://linear.app/docs/mcp), [Linear pricing](https://linear.app/pricing),
[Asana MCP](https://developers.asana.com/docs/using-asanas-mcp-server), [Asana plans](https://asana.com/pricing),
[Asana approvals](https://help.asana.com/s/article/approvals). "Not found" and "Not checked" mean we did not see it there, not that
it does not exist. If something here is wrong or out of date, a PR is welcome.</sub>

## Backups

Choose one, or both:

- **Local** (default): `npm run backup` saves Firestore and D1, compressed, in `~/bibliotecario-respaldos` (the last 30), after
  checking that each backup could be restored. Run it from a scheduled task on your computer.
- **Cloudflare R2** (optional): the Worker saves Firestore to an R2 bucket every day and keeps the last 30, so it does not depend on
  a computer being on. `npm run setup -- --backup r2`, one bucket and one secret. R2 has a free tier (10 GB), but Cloudflare asks
  for a payment method before it enables R2 on an account.

Either way, `npm run restore -- <file>` tells you what is missing today and, with `--write`, re-creates only that.
Step by step: [docs/INSTALL.en.md](docs/INSTALL.en.md#5-backups).

## FAQ

<details>
<summary><b>Does it really save tokens?</b></summary>

We measured what it costs to have the door connected and how long its answers are: see [What we measured](#what-we-measured), with
the method. What it saves in your real work we did not measure: it depends on how much your agent reads today to get its bearings.
The mechanism is simple: an app's state, what the last session did and the context of each to-do are one short call away, instead
of spread across the repo, the chats and the mails.

</details>

<details>
<summary><b>Does it send my data to an AI?</b></summary>

No. Bibliotecario calls no AI model. Your agent reads the board through the door, with the access you give it, like any other
connector you add to Claude.

</details>

<details>
<summary><b>Can an agent change things without me?</b></summary>

Not on a fresh install: the door is read-only until you set `DOOR_WRITES = "on"`. With writes on, each write uses the person's own
sign-in and goes through the Firestore rules, only the owner moves a bug's state, and the owner can cut any connection in **Team**.

</details>

<details>
<summary><b>Does it work with ChatGPT, Cursor, Codex or VS Code?</b></summary>

Only Claude (claude.ai, the desktop app and Claude Code) is tested. VS Code, Codex and Cursor sign in through redirects the door
accepts, so they should work; see [Other MCP clients](#connect-your-agent). ChatGPT is not tested and its redirect is not on the
list. Reports are welcome.

</details>

<details>
<summary><b>Is it in English?</b></summary>

Yes. Set `lang: 'en'` in `public/config.js` (or run `npm run setup -- --lang en`) and deploy the web and the Worker: every screen,
the sign-in, the notices, the dates and the MCP door (its tool descriptions, instructions and answers) speak English. Spanish is
the default, because it was built for a Spanish-speaking team and used there every day before it was opened. Tool and parameter
names do not change between languages. What your team writes (tasks, bugs, notes) stays in the language it was written in.
Firebase's own sign-in e-mail follows the language too, but its template is edited in the Firebase console.

</details>

<details>
<summary><b>How many people and apps?</b></summary>

One deployment is one team: the people on the list in **Team**, and as many apps as you add. It is made for a small team, and it
has no sprints, boards or time tracking, on purpose.

</details>

<details>
<summary><b>What if I stop using it?</b></summary>

Everything lives in your own Firebase project. `npm run backup` gives you all of it as compressed JSON, and `npm run restore` puts
it back.

</details>

## Develop

```
npm ci
npm run lint          # must be zero
npm test              # Worker, rules of the web and the core screens in jsdom (no network)
npm run test:rules    # Firestore rules in the emulator (Java + Firebase CLI)
npm run measure       # the numbers of "What we measured"
```

The web is plain ES modules served as they are (`public/`), with the Firebase SDK from gstatic. Every screen is one file; logic
without DOM lives in `*-rules.js` and is shared with the Worker and the tests. Colors are tokens (light and dark), touch targets are
44 px, and the CSP drops inline `style` attributes (use `el()` from `ui.js`).

**Add your own screens**: `public/extras.js` is where extra routes register (`extraRoutes`, `homeRoute`, and hooks for sign-in and
sign-out). The core never imports a screen it does not own.

## Roadmap and contributing

What may come next (listing the door in MCP directories, tested support for more agents, more languages, a hosted version) is
in [docs/ROADMAP.en.md](docs/ROADMAP.en.md). It is a proposal, not a promise. Ideas, bug reports and pull requests are welcome, in English
or Spanish: see [CONTRIBUTING.en.md](CONTRIBUTING.en.md).

## License

MIT, see [LICENSE](LICENSE).

Built by [Fluxo Tech AI](https://fluxotechai.com).
