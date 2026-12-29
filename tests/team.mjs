// The test team. Importing it registers it (people-rules.js); seedTeam also writes it into the Firestore emulator.
import { usePeople } from '../public/people-rules.js';

export const TEAM = {
  'ana@example.com': { person: 'ana-example-com', name: 'Ana', role: 'owner', addedAt: 1 },
  'luis@example.com': { person: 'luis-example-com', name: 'Luis', role: 'member', addedAt: 2 },
};
export const TEAM_LIST = Object.entries(TEAM).map(([email, m]) => ({ email, ...m }));
usePeople(TEAM_LIST);
export const seedTeam = (env) => env.withSecurityRulesDisabled(async (ctx) => {
  for (const [email, m] of Object.entries(TEAM)) await ctx.firestore().doc(`members/${email}`).set(m);
});
