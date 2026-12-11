#!/usr/bin/env node
// Preview by default. Nothing is sent without --send.
import { buildPrompt, generateLesson } from './lesson.js';
import { collectChanges } from './collect.js';

async function sendToServer(address, token, { stack, files }) {
  const url = new URL('/v1/cards', address);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('CARD_SERVER must use https.');
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token ?? ''}`, 'content-type': 'application/json' },
    body: JSON.stringify({ stack, files }),
    redirect: 'error',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `Server error ${response.status}`);
  return data;
}

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));

if (!dir) {
  console.log('Usage: node src/cli.js <project-folder> [--show] [--send]');
  console.log('  --show  print the exact text that would be sent');
  console.log('  --send  send it and print the cards (needs GROQ_API_KEY or ANTHROPIC_API_KEY)');
  console.log('          with CARD_SERVER set, sends to your server instead (needs GITHUB_TOKEN)');
  process.exit(1);
}

try {
  const changes = collectChanges(dir);

  console.log(`Would send ${changes.files.length} file(s):`);
  for (const f of changes.files) console.log(`  ${f.path} (${f.diff.length} characters)`);
  if (changes.skipped.length) {
    console.log(`Kept on this computer (${changes.skipped.length}):`);
    for (const s of changes.skipped) console.log(`  ${s.path}: ${s.reason}`);
  }
  if (args.includes('--show') && changes.files.length) console.log(`\n${buildPrompt(changes)}`);

  if (!args.includes('--send')) {
    console.log('\nPreview only. Nothing was sent. Add --send to make cards.');
  } else {
    const { lesson, usage, dropped, skipped } = process.env.CARD_SERVER
      ? await sendToServer(process.env.CARD_SERVER, process.env.GITHUB_TOKEN, changes)
      : await generateLesson(changes, { model: process.env.CARD_MODEL });
    for (const path of dropped ?? []) console.log(`Not sent, over the size limit: ${path}`);
    for (const s of skipped ?? []) console.log(`Server did not use ${s.path}: ${s.reason}`);
    if (!lesson) console.log('\nNo lesson: nothing in these changes was worth one.');
    else {
      console.log(`\n${lesson.title}\n\n${lesson.whatItIs}`);
      for (const s of lesson.walkthrough) console.log(`\n${s.code}\n  -> ${s.explanation}`);
      for (const q of lesson.questions) {
        console.log(`\n[${q.level}] ${q.question}${q.checked === false ? '  (not double-checked)' : ''}`);
        q.options.forEach((o, i) => console.log(`  ${i === q.correct ? '*' : ' '} ${o}`));
        console.log(`  ${q.why}`);
      }
      console.log(`\nTell your boss: ${lesson.boss}`);
    }
    if (usage) console.log(`\nTokens: ${usage.input_tokens} in, ${usage.output_tokens} out`);
  }
} catch (error) {
  if (error.status === 401) console.error('The API key was rejected.');
  else console.error(error.stderr?.toString().trim() || error.message);
  process.exitCode = 1; // exit() can crash Node on Windows while a request is closing
}
