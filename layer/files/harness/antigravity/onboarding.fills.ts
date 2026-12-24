// harness/antigravity/onboarding.fills.ts - Google Antigravity's onboarding-doc
// fills. The packager fills core/templates/onboarding-harness.md into the
// always-on dist/antigravity/.agents/rules/aidlc-onboarding.md, which Antigravity
// cuts at 24,000 bytes: keep the slots short. The root AGENTS.md stays neutral,
// identical to the other sharing harnesses.

import type { OnboardingFills } from "../../scripts/onboarding.ts";

const fills: OnboardingFills = {
  invoke: "/aidlc",
  slots: {
    frontmatter: "---\ntrigger: always_on\ndescription: AI-DLC onboarding for Google Antigravity\n---",
    title_block: `# AI-DLC on Google Antigravity

This project uses AI-DLC (AI-Driven Development Life Cycle) for structured development, running on the **Google Antigravity harness**. The Antigravity app and the CLI (\`agy\`) share this install in \`.agents/\`. To start, type \`/aidlc\` and what you want to build. \`/aidlc\` alone carries on with open work. Other forms: \`/aidlc --doctor\` checks the setup, \`/aidlc --status\` shows where the work is, \`/aidlc --stage <slug>\` or \`--phase <name>\` jumps, \`--depth <level>\`, \`--test-strategy <level>\` and \`--review <class>\` set how much is done, and \`/aidlc compose "<task>"\` proposes a plan for that task. Shortcuts: \`/aidlc-status\`, \`/aidlc-jump\`, \`/aidlc-scope\`.`,

    prereq_bullets: `- **Google Antigravity**: the app 2.38.0 or later, or the CLI (\`agy\`) 1.5.30 or later. An older one does not say which conversation a step comes from, and AI-DLC stops its work there. The separate **Antigravity IDE** has other version numbers and is not tested: it may refuse every step, so use the app or \`agy\`.
- **Trust this folder**: until you do, Antigravity runs no hooks and no agents from it, so AI-DLC's checks are off and your approvals are never recorded. In the app, select **Trust** in the question it asks when you add the project, or in the line **This project is in Restricted Mode** above the chat box. In the terminal, choose to trust the folder when \`agy\` starts. Then start a new conversation.
- **bun**: Required for the CLI tools and hook scripts (tracking progress, writing the decision log, deciding what runs next). Install via \`curl -fsSL https://bun.sh/install | bash\`. \`bun\` must be on the PATH Antigravity sees: after installing it, quit Antigravity fully and open it again.
- **Permission prompts and the sandbox**: where Antigravity has a terminal sandbox, it runs commands inside it without asking, and asks only for a command that must run outside (in Auto mode it can decide that by itself). Without a sandbox it asks for every command. Inside, there is no network, \`.git\` is read-only, and programs in your home folder, such as Bun in \`~/.bun\`, may be missing. AI-DLC's workflow commands all start with \`{{INVOKE}} engine\`. To let those, and only those, run anywhere without a question, choose to always allow them when Antigravity asks, or on macOS and Linux add the rule \`command({{INVOKE}} engine)\` to \`permissions.allow\` in your own \`~/.gemini/antigravity-cli/settings.json\` for \`agy\`. Business and enterprise accounts need \`unsandboxed(...)\` in place of \`command(...)\` for running outside. Never allow plain \`bun\`: it runs any script. AI-DLC writes no permission into your settings.
- **Google Cloud sign-in** (to use your own Google Cloud project for the models): on the sign-in screen, choose **Use Business Account** in the app or **Use a Google Cloud project** in \`agy\`, then **Continue with Google Cloud** and **Pay As You Go**, and enter your project ID. On a server or in a script, use \`gcloud auth application-default login --project <PROJECT_ID>\` with \`AGY_ADC_AUTH=true\` set in the terminal that starts Antigravity.
- **git**: AI-DLC works best in a git repository. Run \`git init\` first if this folder is not one yet.`,

    prereq_bullets_tail: "",

    agents_note: `Each is an Antigravity subagent in \`.agents/agents/\`: the \`/aidlc\` conversation takes most roles on itself and starts the others with \`invoke_subagent\`. They use the conversation's model. The two review-only agents have no shell and no MCP servers, so they cannot approve anything.`,

    structure_extra: "",

    sections_before_resumption: `## What's different on this harness

- Questions and approvals show in Antigravity's own question box (\`ask_question\`), and as a numbered list when it cannot be used. The questions FILE with \`[Answer]:\` tags remains the source of truth.
- AI-DLC's hooks here are not told when you send a message, so a typed reply counts only when its words differ from your message before it. If AI-DLC says a reply was not counted, answer in the question box, or in other words.
- Subagents run beside the conversation and cannot ask you anything; the conversation asks for them.
- The hooks are the \`aidlc\` group in \`.agents/hooks.json\`. Your own groups there are kept. A hook that cannot run its check stops the step instead of letting it through. When you change or turn off the \`aidlc\` group, the next \`config\` stops and says so; \`--force\` puts AI-DLC's group back and keeps yours.
- While the project has AI-DLC work, \`run_workflow\` is refused: Antigravity runs the steps inside a workflow script without hooks, so AI-DLC could not check them.
- **MCP servers**: \`config --mcp defaults\` adds Google Cloud (\`gcloud\`, \`gcp-observability\`) and Context7 to \`.agents/mcp_config.json\` and keeps the servers you have there; \`--mcp none\` adds none.
- Codex keeps its skills in \`.agents/skills\` too, so one project takes Codex or Antigravity, not both.
- AI-DLC adds no line of its own to Antigravity's status line: use \`/aidlc-status\`.
- After AI-DLC adds or changes a skill, type \`/skills reload\` in \`agy\`, or start a new conversation.
`,

    sections_after_resumption: "",
  },
};

export default fills;
