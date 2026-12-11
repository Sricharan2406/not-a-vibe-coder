// Identifies a user by their GitHub sign-in. Tokens are never stored or logged.
import { createHash } from 'node:crypto';

const TOKEN_SHAPE = /^(gh[opurs]_|github_pat_)[A-Za-z0-9_]{20,255}$/;

export function createGitHubAuth({ fetchImpl = fetch, now = Date.now } = {}) {
  const cache = new Map(); // hash of token -> { user, until }

  /** Returns a user id, or null if the token is not valid. Throws if GitHub cannot be reached. */
  return async function verify(token) {
    if (!TOKEN_SHAPE.test(token)) return null;
    const key = createHash('sha256').update(token).digest('hex');
    const hit = cache.get(key);
    if (hit && hit.until > now()) return hit.user;

    const response = await fetchImpl('https://api.github.com/user', {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'card-server' },
      signal: AbortSignal.timeout(10_000),
    });
    let user = null;
    if (response.ok) user = `github:${(await response.json()).id}`;
    else if (response.status !== 401) throw new Error(`GitHub sign-in check failed (${response.status}).`);

    if (cache.size >= 10_000) cache.clear();
    cache.set(key, { user, until: now() + (user ? 10 : 1) * 60_000 });
    return user;
  };
}
