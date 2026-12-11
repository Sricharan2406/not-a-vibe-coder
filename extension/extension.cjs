const { randomBytes } = require('node:crypto');
const vscode = require('vscode');
const { newChanges, markSeen } = require('./logic.cjs');
const { panelHtml, answer, statsText } = require('./panel.cjs');
const { chooseAi, setKey } = require('./ai.cjs');

const KEEP_LESSONS = 20;
const NO_STATS = { xp: 0, streak: 0, lastDay: '', answers: {} };

function activate(context) {
  const output = vscode.window.createOutputChannel('Not a Vibe Coder');
  const lessons = () => context.workspaceState.get('lessons', []);
  const stats = () => context.globalState.get('stats', NO_STATS); // XP follows you across projects
  let view;
  let running = false;

  const render = () => {
    if (view) view.webview.html = panelHtml(lessons(), stats(), randomBytes(16).toString('base64'));
  };
  const tell = (message) => void vscode.window.showInformationMessage(message);

  async function makeLesson() {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) return tell('Open a project folder first.');

    // The same filter the command line tool and the server use.
    const { collectChanges } = await import('../src/collect.js');
    let changes;
    try {
      changes = collectChanges(folder.uri.fsPath);
    } catch (error) {
      output.appendLine(`Could not read changes: ${error.message}`);
      return tell('Could not read your changes. Is this folder a git repository?');
    }

    const seen = context.workspaceState.get('seen', {});
    const files = newChanges(changes.files, seen);
    if (files.length === 0) return tell('No new changes to learn from yet.');

    const ai = await chooseAi(context);
    if (!ai) {
      const picked = await vscode.window.showWarningMessage(
        'Not a Vibe Coder needs an AI: sign in to GitHub Copilot, or add a free Groq key.',
        'Add Groq key',
      );
      if (picked) await setKey(context);
      return;
    }

    if (context.workspaceState.get('consent') !== ai.destination) {
      const picked = await vscode.window.showWarningMessage(
        'Send changed code to make a lesson?',
        {
          modal: true,
          detail: `${files.map((f) => f.path).join('\n')}\n\nThese go to ${ai.destination}. Files that look sensitive stay on this computer, but the check can miss things.`,
        },
        'Send',
      );
      if (picked !== 'Send') return;
      await context.workspaceState.update('consent', ai.destination);
    }

    output.appendLine(`--- ${new Date().toISOString()} sent to ${ai.destination} (${ai.name}) ---\n${JSON.stringify({ stack: changes.stack, files })}`);
    for (const s of changes.skipped) output.appendLine(`Kept on this computer: ${s.path} (${s.reason})`);

    const result = await ai.run({ stack: changes.stack, files });
    const left = [...(result.skipped ?? []), ...(result.dropped ?? []).map((path) => ({ path }))];
    await context.workspaceState.update('seen', markSeen(seen, files, left));
    if (!result.lesson) return tell('Nothing in these changes was worth a lesson.');

    const lesson = { ...result.lesson, id: randomBytes(6).toString('hex') };
    await context.workspaceState.update('lessons', [lesson, ...lessons()].slice(0, KEEP_LESSONS));
    render();
    tell(`New lesson: ${lesson.title}`);
  }

  async function run() {
    if (running) return;
    running = true;
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Writing your lesson…' },
        makeLesson,
      );
    } catch (error) {
      output.appendLine(`Failed: ${error.message}`);
      void vscode.window.showErrorMessage(`Not a Vibe Coder: ${error.message}`);
    } finally {
      running = false;
    }
  }

  async function onMessage(message) {
    if (message?.type === 'make') return run();
    if (message?.type === 'key') return setKey(context);
    const lesson = lessons().find((l) => l.id === message?.lesson);
    if (!lesson) return;
    if (message.type === 'report' && lesson.questions[message.index]) {
      const question = lesson.questions[message.index];
      question.reported = true;
      await context.workspaceState.update('lessons', lessons().map((l) => (l.id === lesson.id ? lesson : l)));
      output.appendLine(`Reported as wrong: ${JSON.stringify(question)}`);
      return tell('Question hidden. Details are in "Show what was sent" if you want to open an issue.');
    }
    if (message.type === 'copy') return vscode.env.clipboard.writeText(lesson.boss);
    if (message.type === 'answer') {
      await context.globalState.update('stats', answer(stats(), lesson, message.index, message.choice));
      view?.webview.postMessage({ stats: statsText(stats()) });
    }
  }

  context.subscriptions.push(
    output,
    vscode.commands.registerCommand('notAVibeCoder.make', run),
    vscode.commands.registerCommand('notAVibeCoder.setKey', () => setKey(context)),
    vscode.commands.registerCommand('notAVibeCoder.showLog', () => output.show()),
    vscode.window.registerWebviewViewProvider('notAVibeCoder.view', {
      resolveWebviewView(webviewView) {
        view = webviewView;
        view.webview.options = { enableScripts: true, localResourceRoots: [] };
        view.webview.onDidReceiveMessage(onMessage);
        render();
      },
    }),
  );
}

module.exports = { activate };
