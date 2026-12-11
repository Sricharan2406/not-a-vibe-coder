import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { generateLesson } from '../src/lesson.js';

const { panelHtml, answer, currentStreak } = createRequire(import.meta.url)('../extension/panel.cjs');

const changes = { stack: [], files: [{ path: 'a.c', diff: '+int ticks = pdMS_TO_TICKS(500);\n+vTaskDelay(ticks);' }] };
const question = (level, text) => ({ level, question: text, options: ['w', 'x', 'y', 'z'], correct: 2, why: 'because' });
const draft = {
  title: 'Delays', whatItIs: 'It waits.', boss: 'We added a delay.',
  walkthrough: [{ code: 'vTaskDelay(ticks);', explanation: 'real' }, { code: 'sleep(1);', explanation: 'invented' }],
  questions: [question('beginner', 'a'), question('intermediate', 'b'), question('advanced', 'c'), { level: 'beginner' }],
};
const reply = (body) => ({ text: `Here you go:\n\`\`\`json\n${JSON.stringify(body)}\n\`\`\``, usage: { input_tokens: 10, output_tokens: 5 } });

// random() close to 1 leaves the options in their original order
// A review that finds only the given option true.
const review = (index, right) => ({ index, options: [0, 1, 2, 3].map((position) => ({ position, verdict: position === right ? 'true' : 'false' })) });

async function run(replies, options = {}) {
  const requests = [];
  const waits = [];
  const result = await generateLesson(changes, {
    ask: async (request) => {
      requests.push(request);
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    random: () => 0.999, sleep: async (ms) => waits.push(ms), ...options,
  });
  return { ...result, requests, waits };
}

test('drops invented code and questions the check answers differently', async () => {
  const twoTrue = review(1, 2);
  twoTrue.options[0].verdict = 'true';
  const reviews = [review(0, 2), twoTrue];
  const { lesson, usage, requests } = await run([reply({ lessons: [draft] }), reply({ reviews })]);
  assert.deepEqual(lesson.walkthrough.map((s) => s.explanation), ['real']);
  assert.deepEqual(lesson.questions.map((q) => [q.question, q.checked]), [['a', true], ['c', false]]);
  assert.deepEqual(usage, { input_tokens: 20, output_tokens: 10 });
  assert.ok(!requests[1].prompt.includes('because'), 'the checker must not see the marked answer');
});

test('shuffling keeps track of the right option', async () => {
  const { lesson } = await run([reply({ lessons: [draft] })], { check: false, random: () => 0 });
  for (const q of lesson.questions) assert.equal(q.options[q.correct], 'y');
});

test('waits once for a rate limit, and survives a failed check', async () => {
  const limit = (retryAfter) => Object.assign(new Error('limit'), { status: 429, retryAfter });
  const ok = await run([reply({ lessons: [draft] }), limit(12), reply({ reviews: [review(0, 2)] })]);
  assert.deepEqual(ok.waits, [12_000]);
  assert.equal(ok.lesson.questions[0].checked, true);
  const failed = await run([reply({ lessons: [draft] }), limit(600)]);
  assert.ok(failed.lesson.questions.every((q) => q.checked === false));
});

test('makes no lesson for trivial or empty changes', async () => {
  assert.equal((await run([reply({ lessons: [] })])).lesson, null);
  assert.equal((await generateLesson({ stack: [], files: [] }, { ask: null })).lesson, null);
});

test('the panel escapes AI text and only runs its own script', () => {
  const lesson = { id: '1', files: ['a.c'], ...draft, title: '<img src=x onerror=alert(1)>', questions: [question('beginner', '<script>')] };
  const html = panelHtml([lesson], { xp: 0, streak: 0, lastDay: '', answers: {} }, 'N');
  assert.ok(!html.includes('<img'));
  assert.equal(html.match(/<script/g).length, 1);
  assert.match(html, /script-src 'nonce-N'/);
});

test('a reported question is no longer shown', () => {
  const lesson = { id: '1', files: [], ...draft, questions: [{ ...question('beginner', 'bad one'), reported: true }] };
  assert.ok(!panelHtml([lesson], { xp: 0, streak: 0, lastDay: '', answers: {} }, 'N').includes('bad one'));
});

test('backticks become code without letting HTML through', () => {
  const lesson = { id: '1', files: [], ...draft, whatItIs: 'uses `<img>` safely', questions: [] };
  const html = panelHtml([lesson], { xp: 0, streak: 0, lastDay: '', answers: {} }, 'N');
  assert.ok(html.includes('uses <code>&#60;img&#62;</code> safely'));
  assert.ok(!html.includes('<img>'));
});

test('XP is given once, and the streak counts days', () => {
  const lesson = { id: '1', questions: [question('advanced', 'a'), question('beginner', 'b')] };
  const monday = new Date(2026, 11, 7, 12);
  let stats = { xp: 0, streak: 0, lastDay: '', answers: {} };
  stats = answer(stats, lesson, 0, 2, monday);
  stats = answer(stats, lesson, 0, 2, monday);
  assert.equal(stats.xp, 30);
  stats = answer(stats, lesson, 1, 0, new Date(2026, 11, 8, 12));
  assert.deepEqual([stats.xp, stats.streak], [30, 2]);
  assert.equal(currentStreak(stats, new Date(2026, 11, 11)), 0);
});
