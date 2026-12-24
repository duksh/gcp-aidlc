// harness/antigravity/manifest.ts - the Google Antigravity distribution row.
//
// Projects the harness-neutral core/ tree into dist/antigravity/.agents/. One
// tree serves the Antigravity app and the CLI (`agy`): both read a project's
// .agents/{skills,agents,rules}, hooks.json and mcp_config.json. The separate
// Antigravity IDE is untested: the docs do not say that it sends
// rootConversationId, without which the adapter refuses every step. No emit.ts.
//
// Antigravity specifics (from its own docs at antigravity.google/docs):
//   - .agents/skills/ is also where Codex's skills go, so one project takes one of
//     the two. The engine folders beside it (tools/, aidlc-common/, knowledge/,
//     sensors/, scopes/, hooks/) mean nothing to Antigravity.
//   - agents: .agents/agents/<name>.md are its own subagents, started by name with
//     invoke_subagent. The docs name the frontmatter keys it takes and nothing
//     about others, so the packager writes AI-DLC's own keys as YAML comments that
//     the engine reads (package.ts projectAntigravityAgent). The two reviewers get
//     a tool list without a shell and no MCP servers, so they cannot run an approval.
//   - skills: started as /<name>. No variable carries the words typed after it, so
//     the skills tell the agent to read them from the person's message. One
//     read of a skill file returns at most 800 lines or 46,080 bytes, and a
//     preloaded skill is cut at 24,000 bytes, so the orchestrator skill goes on in
//     workflow.md.
//   - rules: `trigger: always_on` is always in context, `model_decision` when its
//     description fits; at most 24,000 bytes each. A rule cannot include a file
//     through `..`, so each names the files to read.
//   - hooks: one .agents/hooks.json per project, a map of named groups. AI-DLC owns
//     the "aidlc" group and the engine merges it beside the team's (aidlc-init.ts).
//     Its commands run from .agents/. A hook that crashes lets the tool call
//     through; the adapter answers "deny" itself.
//   - Antigravity keeps permissions in the person's own settings, so none ship.
import type { HarnessManifest } from "../../scripts/manifest-types.ts";
import onboardingFills from "./onboarding.fills.ts";

const TRUST_STEP =
  "In the Antigravity app, select Trust: in the question it asks when you add this project, or else on the " +
  "Restricted Mode line above the chat box. In the terminal, " +
  "exit `agy`, start it again in this folder and choose to trust it.";

const manifest: HarnessManifest = {
  name: "antigravity",
  productName: "Google Antigravity",
  configNextStep:
    "open this project in Google Antigravity, or start `agy` in this folder, trust the folder when it asks, " +
    "start a new conversation, then run `/aidlc --doctor`",
  // The guards leave a heartbeat before each engine command, and the first
  // message of a conversation leaves one too.
  hookActivation: {
    recovery: `${TRUST_STEP} Then start a new conversation and type <entry>.`,
    missedReply:
      "AI-DLC's hooks here are not told when a message is sent, so a reply counts only when its words differ " +
      "from the person's message before it. Never answer for them: ask the question again with `ask_question`.",
    notRunYet:
      `This is expected before your first Antigravity conversation in this folder. If you already started one: ${TRUST_STEP} ` +
      "Then start a new conversation, type <entry>, and run doctor again.",
    notRunInWorkflow: `AI-DLC's checks are not running in this folder. ${TRUST_STEP} Then carry on in a new conversation.`,
    agentStep:
      "Antigravity is not running this project's AI-DLC hooks, so AI-DLC cannot see the person's replies or stop a " +
      "step that needs their approval. Only the person can allow it: do not edit `.agents/hooks.json` or any " +
      `Antigravity setting. Show the person this line and end your turn: "${TRUST_STEP} Then start a new conversation ` +
      'and type <entry>."',
  },
  // A clean chat for new work started beside other work.
  newChatStep: { text: "start a new conversation (`/new` in `agy`), then type <entry>" },
  harnessDir: ".agents",
  orchestratorSkillPath: ".agents/skills/aidlc/SKILL.md",
  tierFlavor: "antigravity",
  rootIntegrations: [
    // AI-DLC's record of each piece of work marked as generated for GitHub's and
    // GitLab's request diffs; the one source is core/templates/dot-gitattributes.
    { path: ".gitattributes", policy: "managed-block", marker: "gitattributes", shared: "union" },
    { path: ".gitignore", policy: "managed-block", marker: "gitignore", shared: "union" },
    { path: "AGENTS.md", policy: "managed-block", marker: "agents", shared: "identical" },
    // Merged into the project's own file, and only when the person asks for the
    // MCP servers.
    { path: ".agents/mcp_config.json", policy: "json-map", jsonKey: "mcpServers", optional: true },
  ],

  // Same core projection as claude, into .agents/.
  coreDirs: [
    { src: "tools", dst: "tools" },
    { src: "aidlc-common", dst: "aidlc-common" },
    { src: "knowledge", dst: "knowledge" },
    { src: "sensors", dst: "sensors" },
    { src: "scopes", dst: "scopes" },
    { src: "agents", dst: "agents" },
    { src: "hooks", dst: "hooks" },
    { src: "skills/aidlc-session-cost", dst: "skills/aidlc-session-cost" },
    { src: "skills/aidlc-replay", dst: "skills/aidlc-replay" },
    { src: "skills/aidlc-outcomes-pack", dst: "skills/aidlc-outcomes-pack" },
    { src: "skills/aidlc-issue-report", dst: "skills/aidlc-issue-report" },
    { src: "skills/aidlc-knowledge", dst: "skills/aidlc-knowledge" },
  ],

  harnessFiles: [
    { src: "skills/aidlc/SKILL.md", dst: "skills/aidlc/SKILL.md" },
    { src: "skills/aidlc/workflow.md", dst: "skills/aidlc/workflow.md" },
    { src: "skills/aidlc/question-rendering.md", dst: "skills/aidlc/question-rendering.md" },
    { src: "skills/aidlc/composer.md", dst: "skills/aidlc/composer.md" },
    { src: "skills/aidlc/tables.md", dst: "skills/aidlc/tables.md" },
    { src: "skills/aidlc-status/SKILL.md", dst: "skills/aidlc-status/SKILL.md" },
    { src: "skills/aidlc-jump/SKILL.md", dst: "skills/aidlc-jump/SKILL.md" },
    { src: "skills/aidlc-scope/SKILL.md", dst: "skills/aidlc-scope/SKILL.md" },
    // AIDLC method pointers: the standing layers always apply, a phase's when it
    // is the topic. Each names aidlc/.aidlc-engine/active-memory/, which /aidlc
    // space refreshes (aidlc-includes.ts refreshActiveMemory).
    { src: "rules/aidlc.md", dst: "rules/aidlc.md" },
    { src: "rules/aidlc-ideation-phase.md", dst: "rules/aidlc-ideation-phase.md" },
    { src: "rules/aidlc-inception-phase.md", dst: "rules/aidlc-inception-phase.md" },
    { src: "rules/aidlc-construction-phase.md", dst: "rules/aidlc-construction-phase.md" },
    { src: "rules/aidlc-operation-phase.md", dst: "rules/aidlc-operation-phase.md" },
    // The hook shim + wiring (the adapter is authored; the core hook bodies
    // beside it are packaged byte-identical to the Claude harness).
    { src: "hooks/aidlc-antigravity-adapter.ts", dst: "hooks/aidlc-antigravity-adapter.ts" },
    { src: "hooks.json", dst: "hooks.json" },
    { src: "mcp_config.json", dst: "mcp_config.json" },
    { src: "dot-gitignore", dst: ".gitignore", projectRoot: true },
  ],

  // Antigravity always reads the root AGENTS.md, which stays neutral; its own
  // onboarding is an always-on rule.
  onboarding: { dst: "AGENTS.md", projectRoot: true, harnessDst: "rules/aidlc-onboarding.md", fills: onboardingFills },

  // .agents/rules/ is Antigravity's own rules folder; core projects no rules/ dir.
  rulesRename: null,

  // Runners change workflow state, so only the person starts one.
  runnerFrontmatterAdditions: ["disable-model-invocation: true"],

  // The docs state no size for a command's output, so a directive stays small,
  // as on GitHub Copilot.
  directiveMaxBytes: 19000,

  emit: null,

  // The standing rule names the doctor the way each install runs it: a copied
  // install through its own Bun dispatcher, the native release as `aidlc`.
  nativeReplacements: [{
    from: "run `bun .agents/tools/aidlc.ts doctor` (after installing Bun from https://bun.sh/install if `bun` is not found),",
    to: "run `aidlc doctor`,",
  }],

  // Antigravity's own plugin format is not packaged, so no marketplace catalogue
  // is written.
  plugin: { manifestDir: ".antigravity-plugin", kind: "store", hostCatalogue: false },
};

export default manifest;
