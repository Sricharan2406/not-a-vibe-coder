// Runs the real extension code with a stand-in for VS Code and a real local server.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createLimits } from '../src/limits.js';
import { createCardServer } from '../src/server.js';

const require = createRequire(import.meta.url);
const { cardsUrl } = require('../extension/logic.cjs');

test('only allows https, or http to this computer', () => {
  assert.equal(cardsUrl('https://cards.example.com').pathname, '/v1/cards');
  assert.ok(cardsUrl('http://127.0.0.1:8787'));
  assert.throws(() => cardsUrl('http://cards.example.com'));
  assert.throws(() => cardsUrl('file://localhost/x'));
});

test('makes cards once per change and shows them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cards-ext-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  writeFileSync(join(dir, 'a.js'), 'export const a = 1;\n');
  writeFileSync(join(dir, '.env'), 'X=1\n');

  const received = [];
  const server = createCardServer({
    verify: async (token) => (token === 'test-session' ? 'github:1' : null),
    limits: createLimits(),
    generate: async (changes) => {
      received.push(changes);
      return { lesson: { title: 'Constants', whatItIs: 'w', files: ['a.js'], walkthrough: [], boss: 'b', questions: [{ level: 'beginner', question: 'q', options: ['1', '2', '3', '4'], correct: 1, why: 'y', checked: true }] } };
    },
    log: () => {},
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const state = new Map();
  const commands = {};
  const messages = [];
  let provider;
  let asked = 0;
  const vscode = {
    ProgressLocation: { Notification: 15 },
    env: { clipboard: { writeText: async (v) => messages.push(`copied ${v}`) } },
    window: {
      createOutputChannel: () => ({ appendLine() {}, show() {} }),
      showInformationMessage: (m) => {
        messages.push(m);
        return new Promise(() => {});
      },
      showErrorMessage: async (m) => messages.push(m),
      showWarningMessage: async () => {
        asked++;
        return 'Send';
      },
      withProgress: async (_options, task) => task(),
      registerWebviewViewProvider: (_id, p) => (provider = p),
    },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: dir } }],
      getConfiguration: () => ({ get: (key) => (key === 'serverUrl' ? `http://127.0.0.1:${server.address().port}` : 'auto') }),
    },
    authentication: { getSession: async () => ({ accessToken: 'test-session' }) },
    commands: { registerCommand: (id, fn) => (commands[id] = fn) },
  };
  const load = Module._load;
  Module._load = (request, ...rest) => (request === 'vscode' ? vscode : load(request, ...rest));
  after(() => (Module._load = load));

  require('../extension/extension.cjs').activate({
    subscriptions: [],
    workspaceState: { get: (key, fallback) => state.get(key) ?? fallback, update: async (key, value) => state.set(key, value) },
    globalState: { get: (key, fallback) => state.get(`g:${key}`) ?? fallback, update: async (key, value) => state.set(`g:${key}`, value) },
    secrets: { get: async () => undefined },
  });
  let send;
  const view = { webview: { onDidReceiveMessage: (fn) => (send = fn), postMessage: (m) => messages.push(m.stats) } };
  provider.resolveWebviewView(view);

  await commands['notAVibeCoder.make']();
  await commands['notAVibeCoder.make']();

  assert.equal(received.length, 1, messages.join('; '));
  assert.deepEqual(received[0].files.map((f) => f.path), ['a.js']);
  assert.equal(asked, 1);
  assert.match(view.webview.html, /Constants/);
  assert.equal(messages.at(-1), 'No new changes to learn from yet.');

  const { id } = state.get('lessons')[0];
  await send({ type: 'answer', lesson: id, index: 0, choice: 1 });
  assert.match(messages.at(-1), /10 XP · 🔥 1 day/);
  await send({ type: 'copy', lesson: id });
  assert.equal(messages.at(-1), 'copied b');
});
