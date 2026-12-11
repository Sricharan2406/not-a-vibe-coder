# Not a Vibe Coder

**Learn what your agent just built.**

Your coding agent writes the code. This VS Code extension turns your uncommitted changes into a short lesson, so you can explain it when someone asks.

- **What is this?** A plain-words explanation.
- **Walkthrough:** the important lines, one step at a time.
- **Quiz:** multiple-choice questions at Beginner, Intermediate and Advanced.
- **Tell your boss:** two sentences for your standup.
- **XP and streaks.**

![A lesson in the side panel: explanation, code walkthrough and a quiz](docs/screenshot.png)

**Install:** [Not a Vibe Coder on the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=NotaVibeCoder.not-a-vibe-coder), or search "Not a Vibe Coder" in the Extensions view. This is an early preview.

> Lessons are written by AI and **can be wrong**, including quiz answers. Check anything important.

## Get started

1. Open a project that uses Git and has uncommitted changes.
2. Pick your AI:
   - run **Not a Vibe Coder: Set my Groq key** with a free key from [console.groq.com/keys](https://console.groq.com/keys), or
   - sign in to GitHub Copilot in VS Code.
3. Open the Not a Vibe Coder icon in the side bar and click **New lesson**.

## Your code

Changed lines are sent to the AI you choose. See [PRIVACY.md](PRIVACY.md).

## Command line

    node src/cli.js <project-folder> --show    # preview, sends nothing
    node src/cli.js <project-folder> --send    # needs GROQ_API_KEY or ANTHROPIC_API_KEY

## Optional shared server

Lets users go without their own AI. You pay for their usage.

| Setting | Meaning | Default |
|---|---|---|
| `GROQ_API_KEY` or `ANTHROPIC_API_KEY` | The server's key. Never commit it. | |
| `CARD_PROVIDER` | `groq` or `anthropic`, if both keys are set | `groq` if its key is set |
| `CARD_MODEL` | Override the model | |
| `CARD_CHECK` | `off` skips the second pass that checks quiz answers | on |
| `USER_DAILY_LIMIT` / `TOTAL_DAILY_LIMIT` | Requests per day | 20 / 500 |
| `USAGE_FILE` | Where daily counts are saved | `usage.json` |
| `HOST`, `PORT` | Where to listen | `127.0.0.1:8787` |

    npm run server

Host it behind HTTPS, run one copy only, use your host's rate limiting, and set a spending limit with your AI provider.

## Development

    npm install
    npm test

Press F5 in VS Code to run the extension.

Bugs, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
