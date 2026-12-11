# Privacy

## What is sent

When you ask for a lesson, the extension reads the uncommitted changes in your open folder and sends:

- the changed lines with some surrounding lines (new files are sent whole),
- the names of those files,
- the names of the packages in `package.json`.

It asks before the first send to each destination. **Show what was sent** in the command list shows the exact text for the current session.

## Where it goes

| You use | Sent to |
|---|---|
| Your Groq key | Groq |
| GitHub Copilot | GitHub Copilot |
| A shared server | That server, then its AI provider. It also receives a GitHub sign-in token to know who you are. |

Each provider's own terms apply to what it receives. The server in this repository does not store or log your code; it saves user ids and daily counts. Someone else's server may behave differently.

## What is held back

Files ignored by Git or listed in `.cardignore`, `.env` and key files, lock and build files, large or binary files, and files where a password or token pattern is found. **This check works by pattern and can miss things.** Do not use it on code you are not allowed to share.

## What stays on your computer

Lessons, your answers, XP and streak. Your Groq key is kept in VS Code's secret storage.
