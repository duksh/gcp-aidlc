# Choose your editor

AI-DLC gives you the same steps, guides and approvals in six AI coding tools. Pick the one you already
use. If you use none, take the one your team uses: switching later does not change how AI-DLC works.

| Editor | `--for` name | Start AI-DLC with | Main folders in your project | Oldest version |
| --- | --- | --- | --- | --- |
| Google Antigravity | `antigravity` | `/aidlc` | `.agents/` | CLI 1.5.30, app 2.38.0 |
| Claude Code | `claude` | `/aidlc` | `.claude/` | None stated, use a current one |
| Codex | `codex` | `$aidlc` | `.codex/` and `.agents/` | 0.145.0 |
| GitHub Copilot | `copilot` | `/aidlc` | `.aidlc/` and `.github/` | CLI 1.0.74, VS Code 1.130 |
| Cursor (now called Grok Build) | `cursor` | `/aidlc` | `.cursor/` | None stated, use a current one |
| opencode | `opencode` | `/aidlc` | `.aidlc/` and `.opencode/` | 1.18.29 |

Every editor also gets an `aidlc/` folder, which holds your plans, designs and approvals.

> [!NOTE]
> **Antigravity support is new, and it is ours.** The original AI-DLC does not include it, so fewer people
> have used it. Try it on a test project first. The other five editors come from the original.
> The original also supports Kiro. **This edition does not include Kiro.**

## Before you start

Build this repository once, as the [README](../README.md#install) shows. Your project must be a Git
repository, because Codex ignores AI-DLC's hooks outside one, and Cursor may too:

```bash
git -C ~/my-project init
```

A **hook** is a small program your editor runs at set moments, for example before the AI edits a file.
AI-DLC uses hooks to record your approvals and to stop the AI when it skips one. Editors run a project's
hooks only after you say you trust the project. That is the "do once" step below. **Do not skip it:**
without it, the approvals do not work.

After that step, type `/aidlc --doctor` (`$aidlc --doctor` in Codex). It checks the setup and says how to
fix what it finds.

## Google Antigravity

```bash
bun run install-into ~/my-project --for antigravity
```

- **Do once, in the app:** choose **Trust** in the question that appears when you add the project. If the
  project was already there, choose **Trust** in the line **This project is in Restricted Mode** above the
  chat box.
- **Do once, in the CLI:** run `agy` in the project and accept the trust question.
- **Start:** type `/aidlc` and what you want to build.
- **Folder:** `.agents/`.
- **Version:** CLI 1.5.30 or newer (`agy --version`), or app 2.38.0 or newer.

This edition is for the Antigravity **app** and its **CLI**, `agy`. The separate **Antigravity IDE** has its own
version numbers and is not tested. AI-DLC may refuse every step there, so use the app or `agy` instead.

Three things to know:

- **Bun must stay installed.** AI-DLC needs it every time the AI takes a step. If Bun is missing, AI-DLC stops
  every step and says so. Install Bun again, quit Antigravity fully, open the project, then run
  `/aidlc --doctor`.
- **Commands may run in a sandbox**, a closed-off area with no network, where Git's own files cannot be changed
  and Bun may not be found. If a command fails for that reason, the AI runs it again outside the sandbox, and
  Antigravity may ask you first. AI-DLC's own commands start with
  `bun --config=.agents/tools/aidlc-bunfig.toml --no-env-file .agents/tools/aidlc.ts engine`. You can choose
  "always allow" for those. Do not choose it for `bun` alone.
- **Use new words for each reply.** AI-DLC may not count a message that repeats your last one word for word, for
  example "yes" twice in a row. Answer in the question box, or write it another way.

**Not yet checked in a real session.** We tested the approval checks by sending them the messages that
Antigravity's documentation describes, not inside Antigravity itself. One case to watch: when a helper agent
finishes, its report could be mistaken for your reply. Until this has been checked, look at the approvals
recorded in `aidlc/` and read each plan before you deploy anything.

## Claude Code

```bash
bun run install-into ~/my-project --for claude
```

- **Do once:** run `claude` in the project and choose **Yes, I trust this folder**. If it was already open,
  close it and start it again.
- **Start:** type `/aidlc` and what you want to build.
- **Folder:** `.claude/`.
- **Version:** the original states no minimum. Use a current one.

This is also what you get without `--for`.

## Codex

```bash
bun run install-into ~/my-project --for codex
```

- **Do once:** run `codex` in the project. Trust the folder, then choose **Trust all and continue** when it
  asks about hooks. If you missed that question, type `/hooks`, press `t`, then Esc.
- **Start:** type `$aidlc` and what you want to build. It is a dollar sign here, not a slash.
- **Folders:** `.codex/` and `.agents/`.
- **Version:** 0.145.0 or newer (`codex --version`).

Codex may ask about the hooks again after you update AI-DLC. Choose **Trust all and continue** again.

## GitHub Copilot

One install works in both the Copilot CLI and VS Code.

```bash
bun run install-into ~/my-project --for copilot
```

- **Do once, in the CLI:** run `copilot` in the project and choose
  **Yes, and remember this folder for future sessions**.
- **Do once, in VS Code:** trust the folder when VS Code asks. Then open Settings, search for
  **Chat: Use Hooks** (`chat.useHooks`), and check that it is on in the **User** tab. If you cannot turn it
  on, your organisation has switched it off. Ask them, or use another editor.
- **Start:** type `/aidlc` and what you want to build. In VS Code, use agent mode.
- **Folders:** `.aidlc/` and `.github/`. Your own files in `.github/`, such as workflows, stay as they are.
- **Version:** CLI 1.0.74 or newer (`copilot --version`), VS Code 1.130 or newer (`code --version`).

## Cursor (now called Grok Build)

Cursor was renamed **Grok Build** on 30 November 2026. The name to install with is still `cursor`, and one
install works in both the editor and the Cursor CLI, `agent`.

```bash
bun run install-into ~/my-project --for cursor
```

- **Do once:** open the project, or run `agent` in it, and trust the folder when Cursor asks. If the project
  was open before you ran `git init`, close Cursor fully and open it again.
- **Do once, in the new Grok Build terminal app:** run `/hooks-trust` in the project. Without it, the hooks are
  skipped and nothing tells you. Then run `/aidlc --doctor`.
- **Start:** type `/aidlc` and what you want to build.
- **Folder:** `.cursor/`.
- **Version:** the original states no minimum. It was checked with the Cursor CLI from July 2026, before the
  new name. The desktop app has been rebuilt since then. Nobody has checked AI-DLC in the new desktop app or
  the Grok Build terminal app yet, so try it on a test project first.

## opencode

```bash
bun run install-into ~/my-project --for opencode
```

- **Do once:** nothing to trust. If opencode was already open in the project, close it and start it again.
- **Start:** run `opencode` in the project, then type `/aidlc` and what you want to build.
- **Folders:** `.aidlc/` and `.opencode/`. AI-DLC also adds a few entries to `opencode.json`.
- **Version:** 1.18.29 or newer (`opencode --version`). OpenCode 2 works too.

## More than one editor in a project

Separate the names with a comma:

```bash
bun run install-into ~/my-project --for claude,cursor
```

Some editors cannot share a project, because they need the same files:

- **GitHub Copilot** can share a project only with **Claude Code**.
- **Codex** and **Google Antigravity** cannot share a project.

The installer refuses such a pair. If your team uses one, agree on one of the two for this project.

## Optional: let the assistant query Google Cloud

An **MCP server** is a small program that gives the AI extra tools. Google has two that help here:

| Name below | What the AI can do with it |
| --- | --- |
| `gcloud` | Run `gcloud` commands |
| `gcp-observability` | Read logs, metrics and traces |

AI-DLC works without them.

> [!WARNING]
> The `gcloud` server can do **anything your signed-in account can do**, including deleting resources.
> Use an account with few permissions, or
> [impersonate a limited service account](https://cloud.google.com/docs/authentication/use-service-account-impersonation).
> Read each command before you allow it, and never choose "always allow" for this server. In Antigravity, do
> not use the **Turbo** preset with it: Turbo runs MCP tools without asking.

You need [Node.js](https://nodejs.org/) 20 or newer and the
[gcloud CLI](https://cloud.google.com/sdk/docs/install). Sign in twice, because the servers use two
different sign-ins:

```bash
gcloud auth login
```

```bash
gcloud auth application-default login
```

For Google Antigravity and Claude Code, add `--with-mcp` when you install, and AI-DLC adds the servers for you,
plus Context7 for library documentation. Servers you already have are kept:

```bash
bun run install-into ~/my-project --for antigravity --with-mcp
```

For Codex, Copilot, Cursor and opencode, add them by hand as shown here. If the file already exists, add the new
entries next to the ones you have. Do not replace the file. Then restart the editor.

### Codex

Add this at the end of `.codex/config.toml`:

```toml
[mcp_servers.gcloud]
command = "npx"
args = ["-y", "@google-cloud/gcloud-mcp@0.5.3"]
default_tools_approval_mode = "prompt"

[mcp_servers.gcp-observability]
command = "npx"
args = ["-y", "@google-cloud/observability-mcp@0.2.3"]
```

`"prompt"` makes Codex ask you before every `gcloud` call. Check with `codex mcp list`. If the list is empty,
the folder is not trusted yet.

### GitHub Copilot (CLI and VS Code)

Both read the same file, `.mcp.json`, in the top folder of your project:

```json
{
  "mcpServers": {
    "gcloud": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@google-cloud/gcloud-mcp@0.5.3"],
      "tools": ["*"]
    },
    "gcp-observability": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@google-cloud/observability-mcp@0.2.3"],
      "tools": ["*"]
    }
  }
}
```

`"tools": ["*"]` offers every tool of the server. It does not approve them for you. In the CLI, check with
`copilot mcp list`.

- Older guides use `.vscode/mcp.json`, which starts with `servers`. VS Code calls that format deprecated, and
  the Copilot CLI does not read it.
- Claude Code uses the same `.mcp.json`. If you ran `--with-mcp` for it in this project, Copilot has the
  servers already.

### Cursor

Create `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "gcloud": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@google-cloud/gcloud-mcp@0.5.3"]
    },
    "gcp-observability": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@google-cloud/observability-mcp@0.2.3"]
    }
  }
}
```

Cursor may ask you to approve each server before it starts. In the CLI, `agent mcp enable gcloud` does that.

### opencode

Add these entries to the `opencode.json` that AI-DLC made. It already has a `permission` section, so put the
`gcloud_*` line inside that one:

```json
{
  "permission": {
    "gcloud_*": "ask"
  },
  "mcp": {
    "gcloud": {
      "type": "local",
      "command": ["npx", "-y", "@google-cloud/gcloud-mcp@0.5.3"],
      "enabled": true
    },
    "gcp-observability": {
      "type": "local",
      "command": ["npx", "-y", "@google-cloud/observability-mcp@0.2.3"],
      "enabled": true
    }
  }
}
```

Keep the `"gcloud_*": "ask"` line. It makes opencode ask you before every `gcloud` call. OpenCode 2 has a
newer layout for this file, but it still reads this one.
