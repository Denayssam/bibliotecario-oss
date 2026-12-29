# Contributing

Thanks for wanting to make Bibliotecario better. Ideas, bug reports and pull requests are welcome, in English or Spanish.

- **Ideas and bugs**: open an issue. Say what you tried, what you expected and what happened.
- **Pull requests**: one purpose per PR, with a short description of what changed and how you checked it.
  Before opening it: `npm run lint` (zero), `npm test`, and `npm run test:rules` if you touched `firestore.rules`.
- **Rules that keep it working**
  - The Firestore rules are the real gate. A new field goes in the rules first, with a test in `tests/`.
  - Nothing on screen without a source; what is not known is said, never made up.
  - A calendar day is the team's day: convert instants with `gtDay()` from `public/dates.js`, never `toISOString().slice(0, 10)`.
  - Every color is a token (light and dark), touch targets are 44 px, and inline `style` attributes are dropped by the CSP:
    build nodes with `el()` from `public/ui.js`.
  - No secrets in the repo. The tools use your `firebase login` or `GOOGLE_APPLICATION_CREDENTIALS`.
  - A new MCP tool needs its test in `worker/test/core.test.mjs`.
- **Translations**: the interface is in Spanish. A translation layer is a welcome contribution; open an issue first so we agree on
  the shape.

By contributing you agree that your work is released under the MIT license of this project.
