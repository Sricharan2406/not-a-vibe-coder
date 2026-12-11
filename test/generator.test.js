import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { generateLesson } from '../src/lesson.js';
import { collectChanges } from '../src/collect.js';
import { findSecret, pathProblem } from '../src/filter.js';

// Fake secrets are assembled here so that scanners don't flag this file.
const fake = (...parts) => parts.join('');

const root = mkdtempSync(join(tmpdir(), 'cards-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

function write(path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: root, stdio: 'ignore' });

test('detects common secrets', () => {
  const secrets = [
    fake('+const k = "sk-ant-', 'a'.repeat(30), '";'),
    fake('+AKIA', 'ABCDEFGHIJKLMNOP'),
    fake('+ghp_', 'a1'.repeat(18)),
    fake('+-----BEGIN ', 'RSA PRIVATE KEY-----'),
    fake('+url = "postgres://admin:', 'hunter22@db.local/app"'),
    fake('-  password: "', 'correct horse battery"'),
    fake('+DB_PASSWORD=', 'p4ssw0rd99'),
    fake('+#define WIFI_PASS ', '"homenetwork"'),
    fake('+const char *pass = ', '"homenetwork";'),
    fake('+  WiFi.begin("MyRouter", ', '"homenetwork");'),
  ];
  for (const text of secrets) assert.ok(findSecret(text), text);
});

test('leaves ordinary code alone', () => {
  const code = [
    '+const apiKey = process.env.API_KEY;',
    '+function login(password: string) {}',
    '+const token = await getToken(user);',
    '+url = `redis://${host}:6379`',
  ];
  for (const text of code) assert.equal(findSecret(text), null, text);
});

test('excludes sensitive and generated paths', () => {
  for (const p of ['.env', 'api/.env.local', 'prod.env', 'certs/server.pem', 'config/secrets.yaml', 'package-lock.json']) {
    assert.ok(pathProblem(p), p);
  }
  for (const p of ['src/auth.ts', 'src/environment.ts', 'src/tokenizer.js']) assert.equal(pathProblem(p), null, p);
});

test('collects only safe changes', () => {
  git('init', '-q');
  write('app/src/auth.js', 'export const a = 1;\n');
  write('app/src/db.js', fake('const password = "', 'oldpassword123";\n'));
  write('app/package.json', JSON.stringify({ dependencies: { redis: '^4' } }));
  git('add', '-A');
  git('commit', '-qm', 'start');

  write('app/src/auth.js', 'export const a = 2;\n');
  write('app/src/db.js', 'const password = process.env.DB;\n'); // removing a secret still shows it in the diff
  write('app/src/cache.js', 'export const cache = new Map();\n');
  write('app/.env', 'X=1\n');
  write('app/private/notes.js', 'export {};\n');
  write('app/.cardignore', 'private/\n');
  write('outside.js', 'export {};\n'); // in the repository, but not in the folder we were given

  const { stack, files, skipped } = collectChanges(join(root, 'app'));

  assert.deepEqual(stack, ['redis']);
  assert.deepEqual(files.map((f) => f.path), ['.cardignore', 'src/auth.js', 'src/cache.js']);
  assert.deepEqual(skipped.map((s) => s.path), ['.env', 'private/notes.js', 'src/db.js']);
  assert.ok(!JSON.stringify({ files, skipped }).includes('oldpassword123'));
});

