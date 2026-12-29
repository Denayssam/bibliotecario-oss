// Verifies Firebase ID tokens (RS256) with WebCrypto against Google's public keys.
// Who is on the team is not decided here: members.js.

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwksCache = { keys: null, expires: 0 };

const b64urlToBytes = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

async function getKeys(fetchImpl) {
  if (jwksCache.keys && Date.now() < jwksCache.expires) return jwksCache.keys;
  const res = await fetchImpl(JWKS_URL);
  if (!res.ok) throw new AuthError('jwks_unavailable');
  const maxAge = Number((res.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1] || 3600);
  const { keys } = await res.json();
  jwksCache = { keys, expires: Date.now() + maxAge * 1000 };
  return keys;
}

export class AuthError extends Error {}

/** Returns the decoded claims of a valid token with a verified email, or throws AuthError. */
export async function verifyToken(token, projectId, fetchImpl = fetch) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new AuthError('malformed_token');
  const header = decodeJson(parts[0]);
  const claims = decodeJson(parts[1]);
  if (header.alg !== 'RS256' || !header.kid) throw new AuthError('bad_header');

  const jwk = (await getKeys(fetchImpl)).find((k) => k.kid === header.kid);
  if (!jwk) throw new AuthError('unknown_key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new AuthError('bad_signature');

  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId) throw new AuthError('bad_audience');
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new AuthError('bad_issuer');
  if (!claims.sub || claims.exp <= now || claims.iat > now + 300) throw new AuthError('expired');
  if (claims.email_verified !== true || !claims.email) throw new AuthError('no_email');
  return claims;
}

/** Compares two secrets in constant time (both hashed first, so lengths match). */
export async function sameSecret(given, expected) {
  if (!given || !expected) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map((v) => crypto.subtle.digest('SHA-256', enc.encode(v))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  return x.reduce((acc, v, i) => acc | (v ^ y[i]), 0) === 0;
}
