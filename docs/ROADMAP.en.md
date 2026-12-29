# Roadmap

[Español](ROADMAP.md) · **English**

Everything here is a **proposal**: nothing below is built unless the README or the install guide says so, and no date or price on
this page is a commitment. Ideas, votes and pull requests are welcome in the issues.

## Built today

- The board (Apps, Summary, Decide, Tasks, Bugs, Week, Team) on the free plans of Firebase and Cloudflare Workers.
- The MCP door for AI agents, read-only by default, writes behind `DOOR_WRITES = "on"`.
- Backups: local (`npm run backup`) and optional daily backups to Cloudflare R2.
- Spanish and English: the whole interface and the door, with `lang` in `public/config.js`.

## Next, once the repo is public

- **List the door in MCP directories**, so a team can find it from its agent: the Official MCP Registry, Glama, mcp.so, MCP Market
  and the awesome-mcp-servers list. Each one asks for a public repo and a short description; `llms.txt` is the starting text.
- **Agents beyond Claude.** VS Code, Codex and Cursor sign in through redirects the door already accepts (README, "Connect your agent"), but
  none is tested yet. Wanted: a short report per client (works / fails, with the redirect it sent).
- **More languages.** The mechanism is there (`public/i18n.js`); what is missing is someone to translate and test with a real team.

## Later: a hosted version (idea, not built)

For a team that does not want to run Firebase and Cloudflare itself, a hosted Bibliotecario could come in three plans. Names,
limits and prices are open; nothing is decided:

| Plan (proposal) | For | Idea |
| --- | --- | --- |
| Free | trying it | one app, a small team |
| Solo | one founder with several apps | every app, one person, R2 backups included |
| Team | a team of people and agents | every app, several people, the owner's controls |

The self-hosted edition stays free and MIT either way.

## Open questions

- Should the R2 backup also carry bug photos and the D1 tables? Today they stay in the local backup (CPU time on the free plan).
- An optional key of its own (AES-GCM) for the R2 backup, on top of R2's encryption at rest?
