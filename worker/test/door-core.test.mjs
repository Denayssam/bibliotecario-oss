// The pure parts of the public edition's door (worker/src/door-core.js): the switch for writes and the sign-in redirects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writesOn, isWriteTool, coreRedirectAllowed, WRITES_OFF, READ_ONLY_NOTE } from '../src/door-core.js';

test('writes are on only when DOOR_WRITES says "on"', () => {
  for (const v of [undefined, '', 'off', 'OFF', 'true', '1', 'yes', 'onn']) assert.equal(writesOn({ DOOR_WRITES: v }), false, String(v));
  for (const v of ['on', 'ON', ' on ']) assert.equal(writesOn({ DOOR_WRITES: v }), true, v);
  assert.equal(writesOn(undefined), false);
  assert.match(WRITES_OFF, /DOOR_WRITES = "on"/);
  assert.match(READ_ONLY_NOTE, /SOLO LECTURA/);
});

test('a write tool is any tool not marked read-only', () => {
  assert.equal(isWriteTool({ annotations: { readOnlyHint: true } }), false);
  assert.equal(isWriteTool({ annotations: { readOnlyHint: false }, reads: true }), false);
  assert.equal(isWriteTool({ annotations: { readOnlyHint: false, destructiveHint: true } }), true);
  assert.equal(isWriteTool({ annotations: {} }), true);
});

test('the sign-in goes back only to Claude, VS Code and the loopback', () => {
  for (const ok of ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/x', 'https://vscode.dev/redirect', 'http://127.0.0.1:33418/',
    'http://127.0.0.1:5123/callback', 'http://localhost:8787/callback']) assert.equal(coreRedirectAllowed(ok), true, ok);
  for (const no of ['https://vscode.dev/other', 'https://vscode.dev:8443/redirect', 'https://evil.claude.ai.example/x', 'http://claude.ai/x',
    'cursor://anysphere.cursor-mcp/oauth/callback', 'https://claude.ai/x#frag', `https://user:pw${'@'}claude.ai/x`, 'http://10.0.0.2/cb', 'nada']) {
    assert.equal(coreRedirectAllowed(no), false, no);
  }
});
