// Reads the uncommitted changes in one folder and returns only what is safe to send.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findSecret, pathProblem } from './filter.js';

export const MAX_FILE_CHARS = 12_000;
export const MAX_TOTAL_CHARS = 60_000;
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

function git(dir, args) {
  // fsmonitor, external diff and textconv can all run programs configured by the repo.
  return execFileSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '--literal-pathspecs', ...args], {
    cwd: dir,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

const list = (output) => output.split('\0').filter(Boolean);

function isRegularFile(path) {
  try {
    return lstatSync(path).isFile(); // false for symlinks, which can point anywhere
  } catch {
    return false;
  }
}

function ignoredFiles(dir) {
  const ignored = new Set(list(git(dir, ['ls-files', '-z', '--cached', '-i', '--exclude-standard'])));
  const cardignore = join(dir, '.cardignore');
  if (isRegularFile(cardignore)) {
    const matches = git(dir, ['ls-files', '-z', '--cached', '--others', '-i', `--exclude-from=${cardignore}`]);
    for (const path of list(matches)) ignored.add(path);
  }
  return ignored;
}

function stackOf(dir) {
  const file = join(dir, 'package.json');
  if (!isRegularFile(file)) return [];
  try {
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    // Names only: version strings can be private git URLs with tokens in them.
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  } catch {
    return [];
  }
}

/**
 * @returns {{ stack: string[], files: {path: string, diff: string}[], skipped: {path: string, reason: string}[] }}
 * Only the given folder is read, even if it sits inside a larger repository.
 */
export function collectChanges(dir) {
  let base = 'HEAD';
  try {
    git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  } catch {
    git(dir, ['rev-parse', '--git-dir']); // throws a clear error if this is not a repository
    base = EMPTY_TREE;
  }

  const tracked = list(git(dir, ['diff', '--name-only', '-z', '--no-renames', '--relative', base]));
  const untracked = new Set(list(git(dir, ['ls-files', '-z', '--others', '--exclude-standard'])));
  const ignored = ignoredFiles(dir);

  const files = [];
  const skipped = [];
  let total = 0;

  for (const path of [...new Set([...tracked, ...untracked])].sort()) {
    const skip = (reason) => skipped.push({ path, reason });

    const problem = ignored.has(path) ? 'ignored by .gitignore or .cardignore' : pathProblem(path);
    if (problem) {
      skip(problem);
      continue;
    }

    let diff;
    if (untracked.has(path)) {
      const full = join(dir, path);
      if (!isRegularFile(full)) {
        skip('not a regular file');
        continue;
      }
      if (lstatSync(full).size > MAX_FILE_CHARS) {
        skip('too large');
        continue;
      }
      const content = readFileSync(full, 'utf8');
      if (content.includes('\0')) {
        skip('binary file');
        continue;
      }
      diff = `new file\n${content.split('\n').map((line) => `+${line}`).join('\n')}`;
    } else {
      diff = git(dir, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--relative', base, '--', path]);
      if (/^Binary files /m.test(diff)) {
        skip('binary file');
        continue;
      }
    }

    // Scan everything, including removed and context lines: those would be sent too.
    const secret = findSecret(diff);
    if (secret) skip(`possible ${secret}`);
    else if (diff.length > MAX_FILE_CHARS) skip('too large');
    else if (total + diff.length > MAX_TOTAL_CHARS) skip('over the size limit for one request');
    else {
      files.push({ path, diff });
      total += diff.length;
    }
  }

  return { stack: stackOf(dir), files, skipped };
}
