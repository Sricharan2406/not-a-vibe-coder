// Draws the side panel. All text from the AI is escaped here; the script only
// toggles what is already on the page and never builds HTML from data.
const LEVELS = ['beginner', 'intermediate', 'advanced'];
const XP = { beginner: 10, intermediate: 20, advanced: 30 };

const escape = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Escaped first, so the only tags added are the <code> ones.
const rich = (value) => escape(value).replace(/`([^`]+)`/g, '<code>$1</code>');

const day = (date) => date.toLocaleDateString('en-CA'); // local date as YYYY-MM-DD

/** Records an answer once. Returns the new stats. */
function answer(stats, lesson, index, choice, now = new Date()) {
  const key = `${lesson.id}:${index}`;
  const question = lesson.questions[index];
  if (!question || key in stats.answers || ![0, 1, 2, 3].includes(choice)) return stats;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  let { streak } = stats;
  if (stats.lastDay !== day(now)) streak = stats.lastDay === day(yesterday) ? streak + 1 : 1;
  return {
    xp: stats.xp + (choice === question.correct ? XP[question.level] : 0),
    streak,
    lastDay: day(now),
    answers: { ...stats.answers, [key]: choice },
  };
}

/** A streak ends if a whole day is missed. */
function currentStreak(stats, now = new Date()) {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return [day(now), day(yesterday)].includes(stats.lastDay) ? stats.streak : 0;
}

function questionHtml(lesson, question, index, stats) {
  if (question.reported) return '';
  const chosen = stats.answers[`${lesson.id}:${index}`];
  const done = chosen !== undefined;
  const options = question.options.map((option, i) => {
    const mark = !done ? '' : i === question.correct ? ' right' : i === chosen ? ' wrong' : '';
    return `<button class="option${mark}" data-act="choose" data-choice="${i}"${done ? ' disabled' : ''}>${rich(option)}</button>`;
  });
  return `<div class="question" data-level="${escape(question.level)}" data-index="${index}" data-correct="${Number(question.correct)}">
<p><b>${rich(question.question)}</b> <small>+${XP[question.level]} XP</small></p>
${question.checked === false ? '<p class="warn">Not double-checked.</p>' : ''}
${options.join('\n')}
<p class="why"${done ? '' : ' hidden'}>${rich(question.why)}</p>
<button class="report" data-act="report">Report wrong answer</button>
</div>`;
}

function lessonHtml(lesson, stats) {
  const steps = lesson.walkthrough.map((s, i) => `<div class="step"${i ? ' hidden' : ''}>
<small>Step ${i + 1} of ${lesson.walkthrough.length}</small>
<pre>${escape(s.code)}</pre>
<p>${rich(s.explanation)}</p>
</div>`);
  return `<section data-lesson="${escape(lesson.id)}">
<h2>${rich(lesson.title)}</h2>
<small>${escape(lesson.files.join(', '))}</small>
<h4>What is this?</h4>
<p>${rich(lesson.whatItIs)}</p>
${steps.length ? `<h4>Walk through the code</h4>
<div class="walk">${steps.join('\n')}
<div class="row"><button data-act="back">Back</button><button data-act="next">Next</button></div></div>` : ''}
<h4>Quiz</h4>
${lesson.questions.map((q, i) => questionHtml(lesson, q, i, stats)).join('\n') || '<p>No question passed the check this time.</p>'}
${lesson.questions.length ? '<p class="empty" hidden>No question left at this level.</p>' : ''}
${lesson.boss ? `<div class="boss"><h4>Tell your boss</h4><p>${rich(lesson.boss)}</p><button data-act="copy">Copy</button></div>` : ''}
</section>`;
}

const STYLE = `
body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 0 12px 20px; }
button { font: inherit; cursor: pointer; border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 6px 10px;
  background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
button.primary, .levels button.on { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.top, .row, .levels { display: flex; gap: 6px; align-items: center; margin: 8px 0; flex-wrap: wrap; }
.top span { font-weight: 600; margin-right: auto; }
section, details { border: 1px solid var(--vscode-panel-border); border-radius: 8px; padding: 10px; margin: 12px 0; }
details > section { border: 0; padding: 0; }
summary { cursor: pointer; }
h2 { font-size: 1.15em; margin: 0 0 4px; }
h4 { margin: 14px 0 4px; }
small { opacity: .7; }
pre { background: var(--vscode-textCodeBlock-background); padding: 8px; border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; }
.report { background: none; border: 0; opacity: .6; font-size: .85em; padding: 2px 0; text-decoration: underline; }
.option { display: block; width: 100%; text-align: left; margin: 4px 0; }
.option:disabled { cursor: default; opacity: .75; }
.option.right { border: 2px solid var(--vscode-testing-iconPassed, #3a3); opacity: 1; }
.option.right::after { content: "  ✓"; }
.option.wrong { border: 2px solid var(--vscode-testing-iconFailed, #c33); opacity: 1; }
.option.wrong::after { content: "  ✗"; }
.boss { border-left: 3px solid var(--vscode-button-background); padding-left: 8px; margin-top: 14px; }
.warn { color: var(--vscode-editorWarning-foreground); }
[hidden] { display: none !important; }
`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
let level = (vscode.getState() || {}).level || 'beginner';
function showLevel() {
  for (const q of document.querySelectorAll('.question')) q.hidden = q.dataset.level !== level;
  for (const note of document.querySelectorAll('.empty')) note.hidden = !!note.closest('section').querySelector('.question[data-level="' + level + '"]');
  for (const b of document.querySelectorAll('[data-act=level]')) b.classList.toggle('on', b.dataset.level === level);
}
showLevel();
window.addEventListener('message', (event) => {
  document.getElementById('stats').textContent = event.data.stats;
});
document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const act = button.dataset.act;
  const section = button.closest('section');
  if (act === 'level') {
    level = button.dataset.level;
    vscode.setState({ level });
    showLevel();
  } else if (act === 'next' || act === 'back') {
    const steps = [...button.closest('.walk').querySelectorAll('.step')];
    const now = steps.findIndex((s) => !s.hidden);
    const to = Math.min(steps.length - 1, Math.max(0, now + (act === 'next' ? 1 : -1)));
    steps.forEach((s, i) => { s.hidden = i !== to; });
  } else if (act === 'choose') {
    const question = button.closest('.question');
    const correct = Number(question.dataset.correct);
    const choice = Number(button.dataset.choice);
    question.querySelectorAll('.option').forEach((option, i) => {
      option.disabled = true;
      if (i === correct) option.classList.add('right');
      else if (i === choice) option.classList.add('wrong');
    });
    question.querySelector('.why').hidden = false;
    vscode.postMessage({ type: 'answer', lesson: section.dataset.lesson, index: Number(question.dataset.index), choice });
  } else if (act === 'report') {
    const question = button.closest('.question');
    vscode.postMessage({ type: 'report', lesson: section.dataset.lesson, index: Number(question.dataset.index) });
    question.remove();
    showLevel();
  } else if (act === 'copy') {
    vscode.postMessage({ type: 'copy', lesson: section.dataset.lesson });
    button.textContent = 'Copied';
  } else if (act === 'make' || act === 'key') {
    vscode.postMessage({ type: act });
  }
});
`;

const statsText = (stats) => `⭐ ${stats.xp} XP · 🔥 ${currentStreak(stats)} day streak`;

function panelHtml(lessons, stats, nonce) {
  const [latest, ...older] = lessons;
  const body = latest
    ? `<div class="levels">${LEVELS.map((l) => `<button data-act="level" data-level="${l}">${l[0].toUpperCase()}${l.slice(1)}</button>`).join('')}</div>
${lessonHtml(latest, stats)}
${older.map((l) => `<details><summary>${escape(l.title)}</summary>${lessonHtml(l, stats)}</details>`).join('\n')}`
    : `<h2>Understand what you built</h2>
<p>Get a short lesson about the code that changed: what it is, how it works, a quiz, and what to tell your boss.</p>
<button class="primary" data-act="make">Teach me my changes</button>
<p><button data-act="key">Use my own free Groq key</button></p>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">${STYLE}</style></head><body>
<div class="top"><span id="stats">${escape(statsText(stats))}</span><button class="primary" data-act="make">New lesson</button></div>
${body}
<p><small>Lessons are written by AI and can be wrong.</small></p>
<script nonce="${nonce}">${SCRIPT}</script>
</body></html>`;
}

module.exports = { panelHtml, answer, currentStreak, statsText };
