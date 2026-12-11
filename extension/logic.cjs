// The parts of the extension that don't need VS Code.
const { createHash } = require('node:crypto');

const MAX_FILES = 30; // the server refuses more
const hash = (text) => createHash('sha256').update(text).digest('hex');

function cardsUrl(address) {
  const url = new URL('/v1/cards', address);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('The card server address must use https.');
  }
  return url;
}

/** Files that changed since cards were last made for them. */
function newChanges(files, seen) {
  return files.filter((f) => seen[f.path] !== hash(f.diff)).slice(0, MAX_FILES);
}

/** Remembers what was used, leaving out anything the server skipped. */
function markSeen(seen, files, skipped = []) {
  const left = new Set(skipped.map((s) => s.path));
  const next = { ...seen };
  for (const f of files) if (!left.has(f.path)) next[f.path] = hash(f.diff);
  return next;
}

module.exports = { cardsUrl, newChanges, markSeen };
