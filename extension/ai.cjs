// Chooses which AI writes the lesson: the user's own first, the shared server as a fallback.
const vscode = require('vscode');
const { cardsUrl } = require('./logic.cjs');

const KEY = 'groqKey';

async function copilotModel() {
  if (!vscode.lm) return null;
  const [model] = await vscode.lm.selectChatModels({ vendor: 'copilot' });
  return model ?? null;
}

/** Returns { name, destination, run(changes) } or null if no AI is set up. */
async function chooseAi(context) {
  const settings = vscode.workspace.getConfiguration('notAVibeCoder');
  const choice = settings.get('aiSource') || 'auto';
  const { generateLesson } = await import('../src/lesson.js');

  const apiKey = (choice === 'auto' || choice === 'groq') && (await context.secrets.get(KEY));
  if (apiKey) {
    return {
      name: 'your Groq key',
      destination: 'Groq',
      run: (changes) => generateLesson(changes, { provider: 'groq', apiKey }),
    };
  }

  const model = (choice === 'auto' || choice === 'copilot') && (await copilotModel());
  if (model) {
    const ask = async ({ instructions, prompt, schema }) => {
      const text = `${instructions}\n\nReply with only JSON matching this schema:\n${JSON.stringify(schema)}\n\n${prompt}`;
      const response = await model.sendRequest(
        [vscode.LanguageModelChatMessage.User(text)],
        { justification: 'To write a lesson about your code changes.' },
      );
      let reply = '';
      for await (const part of response.text) reply += part;
      return { text: reply, usage: null };
    };
    return { name: model.name, destination: 'GitHub Copilot', run: (changes) => generateLesson(changes, { ask }) };
  }

  const address = settings.get('serverUrl');
  if ((choice === 'auto' || choice === 'server') && address) {
    const url = cardsUrl(address);
    return {
      name: 'the shared server',
      destination: `${url.origin} and on to an AI provider`,
      run: async ({ stack, files }) => {
        const session = await vscode.authentication.getSession('github', [], { createIfNone: true });
        const response = await fetch(url, {
          method: 'POST',
          headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json' },
          body: JSON.stringify({ stack, files }),
          redirect: 'error', // never forward the token or code somewhere else
          signal: AbortSignal.timeout(150_000),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? `Server error ${response.status}`);
        return data;
      },
    };
  }
  return null;
}

/** The user types the key; it is kept in VS Code's secret storage, never in settings or logs. */
async function setKey(context) {
  const key = await vscode.window.showInputBox({
    title: 'Your Groq API key',
    prompt: 'Free at console.groq.com/keys. Leave empty to remove the saved key.',
    password: true,
    ignoreFocusOut: true,
  });
  if (key === undefined) return;
  if (key.trim()) await context.secrets.store(KEY, key.trim());
  else await context.secrets.delete(KEY);
  void vscode.window.showInformationMessage(key.trim() ? 'Groq key saved.' : 'Groq key removed.');
}

module.exports = { chooseAi, setKey };
