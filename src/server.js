// Holds the API key so users don't need one. Run it behind HTTPS (most hosts provide that).
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createGitHubAuth } from './auth.js';
import { generateLesson } from './lesson.js';
import { defaultProvider, PROVIDERS } from './providers.js';
import { MAX_FILE_CHARS, MAX_TOTAL_CHARS } from './collect.js';
import { findSecret, pathProblem } from './filter.js';
import { createLimits } from './limits.js';

const MAX_BODY_BYTES = 200_000;
const MAX_FILES = 30;
const PACKAGE_NAME = /^[@A-Za-z0-9._/-]{1,100}$/;

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk); // keep draining, but stop storing
  }
  return size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString('utf8') : null;
}

// The laptop filters first, but a changed or outdated client must not get around it.
function checkChanges(body) {
  const { stack = [], files } = body ?? {};
  if (!Array.isArray(files) || files.length > MAX_FILES || !Array.isArray(stack)) return null;

  const safe = [];
  const skipped = [];
  let total = 0;
  for (const file of files) {
    const { path, diff } = file ?? {};
    if (typeof path !== 'string' || typeof diff !== 'string' || !path || path.length > 300 || /[\r\n]/.test(path)) return null;
    total += diff.length;
    if (diff.length > MAX_FILE_CHARS || total > MAX_TOTAL_CHARS) return null;
    const problem = pathProblem(path) ?? findSecret(`${path}\n${diff}`);
    if (problem) skipped.push({ path, reason: problem });
    else safe.push({ path, diff });
  }
  const names = stack.slice(0, 100).filter((n) => typeof n === 'string' && PACKAGE_NAME.test(n) && !findSecret(n));
  return { stack: names, files: safe, skipped };
}

export function createCardServer({ verify, limits, generate, log = console.log }) {
  const busy = new Set();

  async function handle(request, response) {
    const send = (status, payload) => {
      if (!request.complete) response.setHeader('connection', 'close');
      response.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      response.end(JSON.stringify(payload));
    };

    if (request.method === 'GET' && request.url === '/health') return send(200, { ok: true });
    if (request.method !== 'POST' || request.url !== '/v1/cards') return send(404, { error: 'Not found.' });

    const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    let user;
    try {
      user = token ? await verify(token) : null;
    } catch {
      return send(503, { error: 'Could not check your sign-in. Try again shortly.' });
    }
    if (!user) return send(401, { error: 'Sign in with GitHub to make cards.' });
    if (busy.has(user)) return send(429, { error: 'Your last request is still running.' });

    busy.add(user);
    const started = Date.now();
    try {
      const raw = await readBody(request);
      if (raw === null) return send(413, { error: 'Too much code in one request.' });
      let changes = null;
      try {
        changes = checkChanges(JSON.parse(raw));
      } catch {
        // not JSON; handled below
      }
      if (!changes) return send(400, { error: 'The request was not in the expected format.' });
      if (changes.files.length === 0) return send(200, { lesson: null, skipped: changes.skipped });

      const refused = limits.take(user);
      if (refused) return send(429, { error: refused });

      try {
        const { lesson, dropped = [] } = await generate(changes);
        const skipped = [...changes.skipped, ...dropped.map((path) => ({ path, reason: 'over the size limit' }))];
        log(`${user} files=${changes.files.length} lesson=${lesson ? 1 : 0} ms=${Date.now() - started}`);
        return send(200, { lesson, skipped });
      } catch (error) {
        const providerDown = error.status === 429 || error.status >= 500;
        if (providerDown) limits.refund(user);
        // Status only: error messages can repeat the code that was sent.
        log(`${user} failed status=${error.status ?? 'unknown'} ms=${Date.now() - started}`);
        return send(providerDown ? 503 : 502, { error: 'Could not make a lesson this time.' });
      }
    } finally {
      busy.delete(user);
    }
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      log(`request error: ${error.code ?? error.name}`);
      if (!response.headersSent) response.writeHead(500).end();
    });
  });
  server.requestTimeout = 30_000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const provider = defaultProvider();
  const settings = PROVIDERS[provider];
  if (!settings || !process.env[settings.keyName]) {
    console.error(settings ? `Set ${settings.keyName} before starting the server.` : `Unknown provider "${provider}".`);
    process.exit(1);
  }
  const server = createCardServer({
    verify: createGitHubAuth(),
    limits: createLimits({
      perUser: Number(process.env.USER_DAILY_LIMIT) || 20,
      total: Number(process.env.TOTAL_DAILY_LIMIT) || 500,
      file: process.env.USAGE_FILE || 'usage.json',
    }),
    generate: (changes) => generateLesson(changes, { provider, model: process.env.CARD_MODEL }),
  });
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT) || 8787;
  server.listen(port, host, () => console.log(`Card server on http://${host}:${port} using ${provider}`));
}
