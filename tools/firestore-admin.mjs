// Shared server-side Firestore access for the local tools (sync-portfolio, sync-notes).
// Uses @google-cloud/firestore (the client firebase-admin wraps): it bypasses the rules.
// Credentials, in order: GOOGLE_APPLICATION_CREDENTIALS if set; the service-account key in the per-user config folder
// (bibliotecario/service-account.json, see serviceAccountPath) if it exists, never inside the repo; otherwise the Firebase CLI
// login (`firebase login`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { GoogleAuth, JWT, UserRefreshClient } from 'google-auth-library';
import { usePeople } from '../public/people-rules.js';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MIRROR = process.env.BIBLIOTECARIO_MIRROR || path.resolve(REPO_ROOT, '..');
export const VAULT = process.env.BIBLIOTECARIO_VAULT || path.join(MIRROR, 'vault');

export function readProjectId() {
  const rc = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.firebaserc'), 'utf8'));
  return rc.projects.default;
}

/** Firebase CLI login as a Google auth client (the CLI's own public OAuth client, refresh token from its login). */
function firebaseCliAuthClient() {
  const cfgPath = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const refreshToken = cfg?.tokens?.refresh_token;
  if (!refreshToken) throw new Error('No Firebase CLI login. Run: firebase login');
  // Use the CLI's own public OAuth client instead of copying its ids into this repo.
  const globalRoot = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['root', '-g'], { encoding: 'utf8', shell: process.platform === 'win32' }).trim();
  const api = createRequire(path.join(globalRoot, 'firebase-tools', 'package.json'))('./lib/api.js');
  return new UserRefreshClient(api.clientId(), api.clientSecret(), refreshToken);
}

/** Fixed place for the service-account key (outside the repo). */
export function serviceAccountPath() {
  const base = process.env.APPDATA || path.join(os.homedir(), '.config');
  return path.join(base, 'bibliotecario', 'service-account.json');
}

/** Key file contents if the key exists; null if not. A key that exists but is not a service account fails loudly. Never prints it. */
function serviceAccountKey() {
  const p = serviceAccountPath();
  if (!fs.existsSync(p)) return null;
  let key;
  try { key = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { throw new Error(`${p} is not valid JSON.`); }
  if (key?.type !== 'service_account' || !key.private_key || !key.client_email) {
    throw new Error(`${p} is not a service-account key (type/private_key/client_email missing).`);
  }
  return key;
}

export async function openFirestore() {
  const { Firestore, FieldValue } = await import('@google-cloud/firestore');
  const projectId = readProjectId();
  let options = { projectId };
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    const key = serviceAccountKey();
    // `auth` (not the deprecated `credentials` option) carries the explicit login.
    const authClient = key
      ? new JWT({ email: key.client_email, key: key.private_key })
      : firebaseCliAuthClient();
    options = { projectId, auth: new GoogleAuth({ authClient }) };
  }
  const db = new Firestore(options);
  usePeople((await db.collection('members').get()).docs.map((d) => ({ ...d.data(), email: d.id }))); // names and ids for every tool
  return { db, FieldValue, projectId };
}
