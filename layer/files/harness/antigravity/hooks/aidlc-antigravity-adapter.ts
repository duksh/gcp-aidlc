#!/usr/bin/env bun
// aidlc-antigravity-adapter.ts - the Google Antigravity hook shim (AUTHORED
// shell file; the aidlc-*.ts hook bodies beside it are PACKAGED core, byte-shared
// with the Claude Code harness). It turns an Antigravity payload into the
// ClaudeCodeHookInput shape, hands it to the named core hook, and turns the
// hook's answer back into Antigravity's.
//
// What Antigravity does differently (antigravity.google/docs/hooks):
//   1. A workspace hook FAILS OPEN: a non-zero exit, a timeout, bad JSON or an
//      unknown decision all let the tool call through. Only exit 0 with
//      {"decision":"deny"} stops one. So `guards` runs the checks in a child
//      process (`guards-now`) and answers "deny" itself when that child crashes,
//      runs out of time or says anything it cannot read. hooks.json answers
//      "deny" when Bun does not start.
//   2. Commands start in the folder that holds hooks.json (.agents), not in the
//      project.
//   3. conversationId differs from rootConversationId in a subagent, so a
//      subagent's call is never mistaken for the main conversation's. No field
//      names WHICH agent it is. A brief is therefore sent with a one-time mark,
//      read back from the subagent's own lastUserInput. A subagent that cannot
//      be named is held to the open review's limits.
//   4. A workspace hooks.json has no event for "the person sent a message" (only
//      a plugin in the portable format has one, from app 2.39.0 and CLI 1.6.1).
//      PreInvocation fires before every model call, so a message counts only
//      when its words are new here (see beforeModel).
//
// Usage (wired in .agents/hooks.json):
//   bun ./hooks/aidlc-antigravity-adapter.ts <target>
// where <target> is session-start | before-model | guards | after-tool | stop

import { createHash, randomUUID } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The engine is imported only where a failure to load it becomes a refusal.
type Engine = typeof import("../tools/aidlc-lib.ts");
const engine = (): Promise<Engine> => import("../tools/aidlc-lib.ts");

const HOOKS_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = process.env.AIDLC_PROJECT_DIR
  ? resolve(process.env.AIDLC_PROJECT_DIR)
  : resolve(HOOKS_DIR, "..", "..");
const PINS = { AIDLC_PROJECT_DIR: PROJECT_DIR, CLAUDE_PROJECT_DIR: PROJECT_DIR };

// Under the 60 seconds hooks.json gives the guards.
const GUARD_BUDGET_MS = 45_000;
// Antigravity's own limit on Stop hooks that keep the agent going in a row.
const MAX_CONTINUES = 10;
const KEEP_FILES_MS = 30 * 24 * 60 * 60 * 1000;

const TOO_OLD =
  "AI-DLC needs a newer Antigravity: app 2.38.0 or later, or CLI 1.5.22 or later. This one does not say which " +
  "conversation a step comes from, so AI-DLC cannot tell the person's approval from a subagent's message. The separate " +
  "Antigravity IDE has other version numbers and is not tested: there, use the Antigravity app or `agy` instead.";
const NOT_COUNTED =
  "AI-DLC did not count the latest message as a new reply from the person. Its words match an earlier message or an " +
  "agent's own text, or AI-DLC joined this conversation late, so nothing shows the person just wrote it. " +
  "If you need their decision, ask with ask_question, or ask them to reply in other words.";
const UNCLEAR_ANSWER =
  "AI-DLC could not read a clear choice in this result, so it did not count it as the person's reply. " +
  "If you need their decision, ask them to type it as a message in this chat.";

type Json = Record<string, unknown>;
interface Payload {
  conversationId?: unknown;
  rootConversationId?: unknown;
  lastUserInput?: unknown;
  cwd?: unknown;
  toolCall?: { id?: unknown; name?: unknown; args?: unknown };
  stepIdx?: unknown;
  result?: unknown;
  error?: unknown;
  invocationNum?: unknown;
  executionNum?: unknown;
  continuationActive?: unknown;
  fullyIdle?: unknown;
  terminationReason?: unknown;
}

const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const digest = (value: string): string => createHash("sha256").update(value).digest("hex").slice(0, 24);
const flat = (value: string): string => value.replace(/\s+/g, " ").trim();
const root = (payload: Payload): string => text(payload.rootConversationId);
const isSubagent = (payload: Payload): boolean => text(payload.conversationId) !== root(payload);
const knowsConversation = (payload: Payload): boolean => text(payload.conversationId) !== "" && root(payload) !== "";
const systemStep = (message: string): Json => ({ injectSteps: [{ systemMessage: { systemMessage: message } }] });
const deny = (reason: string): Json => ({ decision: "deny", reason });
// "allow" still goes through the person's own permissions. It is spelled out
// because the CLI before 1.5.30 refused a call when the decision was missing.
const allow = (overwrite?: Json): Json => ({ decision: "allow", ...(overwrite ? { overwrite } : {}) });

const checkFailed = (what: string): Json =>
  deny(
    `AI-DLC ${what}, so this step was stopped. Try it once more. If it is stopped again, tell the person to run ` +
      "`{{INVOKE}} doctor` in a terminal, which names what is broken.",
  );

function parse(input: string): Payload {
  const payload: unknown = JSON.parse(input);
  if (!isObject(payload)) throw new Error("the hook input is not a JSON object");
  return payload;
}

// --- Tools ---------------------------------------------------------------------
//
// The retired names (view_file, write_to_file, replace_file_content) are kept
// beside the current ones: the matcher is "*", so an older app still sends them.

const REVIEWERS = new Set(["aidlc-architecture-reviewer-agent", "aidlc-product-lead-agent"]);
const READ_TOOLS = new Map(Object.entries({
  read_file: "Read",
  view_file: "Read",
  list_dir: "LS",
  list_directory: "LS",
  find_file: "Glob",
  find_by_name: "Glob",
  search_directory: "Grep",
  grep_search: "Grep",
}));
const WRITE_TOOLS = new Map(Object.entries({
  write_file: "Write",
  write_to_file: "Write",
  create_file: "Write",
  edit_file: "Edit",
  replace_file_content: "Edit",
  multi_replace_file_content: "Edit",
}));
const DISPATCH_TOOLS = new Set(["invoke_subagent", "start_subagent"]);
// Tools that start other agents: closed to AI-DLC's own subagents.
const DELEGATION_TOOLS = new Set([...DISPATCH_TOOLS, "define_subagent", "run_workflow"]);
// They change no file and run no command.
const HARMLESS_TOOLS = new Set([
  "ask_question", "define_subagent", "finish", "generate_image", "list_resources", "manage_subagents", "manage_task",
  "read_resource", "read_url_content", "schedule", "search_web", "send_message", "update_steps",
]);
const isMcp = (name: string): boolean => name === "call_mcp_tool" || name.startsWith("mcp_");

// These two open an address: a file:// one is a read of that file.
const ADDRESS_TOOLS = new Set(["read_resource", "read_url_content"]);
const isFileAddress = (address: string): boolean => /^file:/i.test(address);

/** Every value under a key the pattern matches, at any depth. */
function valuesOf(value: unknown, key: RegExp): string[] {
  if (Array.isArray(value)) return value.flatMap((entry) => valuesOf(entry, key));
  if (!isObject(value)) return [];
  return Object.entries(value).flatMap(([name, entry]) => {
    if (!key.test(name)) return valuesOf(entry, key);
    return (Array.isArray(entry) ? entry : [entry]).filter((item): item is string => typeof item === "string" && item !== "");
  });
}

const workingDir = (payload: Payload): string => {
  const cwd = text(payload.cwd);
  return cwd ? resolve(PROJECT_DIR, cwd) : PROJECT_DIR;
};

function filesOf(payload: Payload, args: Json): string[] {
  const named = [
    ...valuesOf(args, /(?:path|file|directory|uri)s?$/i),
    ...valuesOf(args, /urls?$/i).filter(isFileAddress),
  ].map((path) => {
    if (isFileAddress(path)) return fileURLToPath(path);
    if (path === "~" || path.startsWith("~/")) return join(homedir(), path.slice(1));
    return isAbsolute(path) ? path : resolve(workingDir(payload), path);
  });
  return [...new Set(named)];
}

function toolOf(payload: Payload): { name: string; args: Json } {
  const name = text(payload.toolCall?.name);
  const args = payload.toolCall?.args ?? {};
  if (!name || !isObject(args)) throw new Error("the hook input names no tool call");
  return { name, args };
}

/** The core hooks' reading of one tool call: one entry for each file it touches. */
function coreCalls(payload: Payload, name: string, args: Json): Array<{ tool_name: string; tool_input: Json }> {
  const commands = valuesOf(args, name === "manage_task" ? /^input$/i : /^command_?line$/i)
    .map((command) => ({ tool_name: "Bash", tool_input: { command } }));
  if (name === "run_command" || name === "manage_task") {
    if (commands.length === 0) throw new Error("the command could not be read");
    return commands;
  }
  const files = filesOf(payload, args);
  if (READ_TOOLS.has(name) || ADDRESS_TOOLS.has(name)) {
    return (files.length > 0 ? files : [workingDir(payload)]).map((file) => ({
      tool_name: READ_TOOLS.get(name) ?? "Read",
      tool_input: { file_path: file, path: file, pattern: valuesOf(args, /pattern$/i)[0] ?? "*" },
    }));
  }
  if (WRITE_TOOLS.has(name) && files.length === 0) throw new Error("the file to change could not be read");
  const edits = valuesOf(args, /^replacement(?:content)?$/i);
  const before = valuesOf(args, /^target(?:content)?$/i);
  const change: Json = edits.length > 0
    ? {
        new_string: edits.join("\n"),
        old_string: before.join("\n"),
        edits: edits.map((after, index) => ({ old_string: before[index] ?? "", new_string: after })),
      }
    : { content: valuesOf(args, /content$/i).join("\n") || JSON.stringify(args) };
  // A tool AI-DLC does not know goes to the guards under its own name, which
  // they treat as able to change anything, and as an edit of any file it names.
  // A command line on another tool is checked beside its files, never instead of them.
  return [
    ...commands,
    ...(WRITE_TOOLS.has(name) ? [] : [{ tool_name: name, tool_input: args }]),
    ...files.map((file) => ({ tool_name: WRITE_TOOLS.get(name) ?? "Edit", tool_input: { file_path: file, ...change } })),
  ];
}

// --- What this adapter remembers -------------------------------------------------
//
// Small files in the engine's sessions folder (gitignored; the core guards refuse
// the agent any write there). A file created with "wx" is a claim: the one
// delivery that creates it acts, a repeated one does nothing.

let storeDir: string | null = null;
async function store(): Promise<string> {
  if (storeDir === null) {
    const { sessionsDir } = await import("../tools/aidlc-record-core.ts");
    const dir = join(sessionsDir(PROJECT_DIR), "antigravity");
    mkdirSync(dir, { recursive: true });
    storeDir = dir;
  }
  return storeDir;
}

async function readNote<T>(name: string): Promise<T | null> {
  try {
    const value: unknown = JSON.parse(readFileSync(join(await store(), name), "utf-8"));
    return isObject(value) ? (value as T) : null;
  } catch {
    return null;
  }
}

async function writeNote(name: string, value: object): Promise<void> {
  const path = join(await store(), name);
  const pending = `${path}.${process.pid}.tmp`;
  writeFileSync(pending, JSON.stringify(value), "utf-8");
  renameSync(pending, path);
}

async function claim(name: string): Promise<boolean> {
  try {
    closeSync(openSync(join(await store(), name), "wx"));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

async function prune(): Promise<void> {
  const dir = await store();
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (Date.now() - statSync(path).mtimeMs > KEEP_FILES_MS) rmSync(path, { force: true });
  }
}

interface Chat {
  /** Digest of the person's latest message, and how many were counted. */
  text: string;
  turns: number;
  /** Digests of texts shown since then that were not the person's. */
  others?: string[];
  /** Digests of this turn's question-box answers, which the host may repeat as a message. */
  answers?: string[];
  /** The turn ended for good after `text`. */
  ended?: boolean;
  /** Stops answered with "continue" in a row. */
  continues?: number;
}
const chatFile = (payload: Payload): string => `chat-${digest(root(payload))}.json`;
const messageOf = (payload: Payload): string => digest(flat(text(payload.lastUserInput)));
const readChat = async (payload: Payload): Promise<Chat> =>
  (await readNote<Chat>(chatFile(payload))) ?? { text: messageOf(payload), turns: 0 };

// Words an agent handed to Antigravity to deliver (a timer's prompt, a message, a
// brief) and AI-DLC's own Stop reasons: they are never the person's. Long ones
// are looked for inside a message. Short ones ("Yes") are in many real replies,
// so only a message that says nothing else counts as theirs. A timer's prompt
// does come back in this conversation, in a wording of the host's that is not
// documented, so there a message that starts or ends with it counts too.
const AGENT_WORDS_KEPT = 400;
const LONG_WORDS = 40;
async function rememberAgentWords(payload: Payload, words: string, timer = false): Promise<void> {
  const said = flat(words).slice(0, AGENT_WORDS_KEPT);
  if (said) await writeNote(`words-${digest(root(payload))}-${digest(said)}${timer ? "-timer" : ""}.json`, { said, timer });
}

const bare = (value: string): string =>
  value.replace(/<[^>]*>/g, " ").replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, "");

const conversationsIn = (value: string): string[] =>
  value.match(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi) ?? [];

/** The host's note about a subagent names it; the person has no reason to. */
async function namesSubagent(payload: Payload): Promise<boolean> {
  for (const id of conversationsIn(text(payload.lastUserInput))) {
    if (id !== root(payload) && (await readNote(childFile(id))) !== null) return true;
  }
  return text(payload.lastUserInput).search(MARK) !== -1;
}

async function areAgentWords(payload: Payload): Promise<boolean> {
  const message = flat(text(payload.lastUserInput));
  // The message by itself, and what follows each colon of a host's lead-in.
  const wholes = new Set(message.split(":").map((_, index, parts) => bare(parts.slice(index).join(":"))));
  const prefix = `words-${digest(root(payload))}-`;
  const isWordCharacter = (value: string | undefined) => value !== undefined && /[\p{L}\p{N}_]/u.test(value);
  for (const name of readdirSync(await store()).filter((file) => file.startsWith(prefix) && file.endsWith(".json"))) {
    const { said = "", timer = false } = (await readNote<{ said: string; timer?: boolean }>(name)) ?? {};
    if (said && said.length < LONG_WORDS) {
      const short = bare(said);
      if (message === said || (short && wholes.has(short))) return true;
      const whole = bare(message);
      if (timer && short && ((whole.startsWith(short) && !isWordCharacter(whole[short.length])) ||
        (whole.endsWith(short) && !isWordCharacter(whole[whole.length - short.length - 1])))) return true;
      continue;
    }
    for (let at = said ? message.indexOf(said) : -1; at !== -1; at = message.indexOf(said, at + 1)) {
      const cut = said.length === AGENT_WORDS_KEPT;
      if (!isWordCharacter(message[at - 1]) && (cut || !isWordCharacter(message[at + said.length]))) return true;
    }
  }
  return false;
}

// --- Which agent a subagent is -----------------------------------------------------

const MARK = /<!-- aidlc-dispatch:([0-9a-f-]{36}) -->/g;
const UNNAMED = "unidentified-subagent";
const childFile = (conversation: string): string => `child-${digest(conversation)}.json`;

/** The agent a dispatch entry starts. A general type given an AI-DLC role is that agent. */
function agentOf(entry: Json): string {
  const type = text(entry.TypeName).trim();
  const role = text(entry.Role).trim();
  return !/-agent$/.test(type) && /^[a-z0-9][a-z0-9-]*-agent$/.test(role) ? role : type || "self";
}

function dispatchEntries(args: Json): Json[] | null {
  const entries = args.Subagents ?? (typeof args.Prompt === "string" ? [args] : null);
  if (!Array.isArray(entries) || entries.length === 0) return null;
  return entries.every((entry) => isObject(entry) && typeof entry.Prompt === "string") ? entries : null;
}

/** The name this subagent was started under, or null. Kept from the first event that shows it. */
async function nameOfSubagent(payload: Payload): Promise<string | null> {
  const file = childFile(text(payload.conversationId));
  const known = await readNote<{ agent: string }>(file);
  if (known?.agent) return known.agent;
  for (const [, id] of text(payload.lastUserInput).matchAll(MARK)) {
    const sent = await readNote<{ agent: string; root: string }>(`sent-${id}.json`);
    // A mark names one subagent: a brief copied into another names nobody.
    if (!sent || sent.root !== root(payload) || !(await claim(`sent-${id}.used`))) continue;
    await writeNote(file, { agent: sent.agent });
    return sent.agent;
  }
  if (known === null) await writeNote(file, { agent: "" });
  return null;
}

// --- Core hooks ----------------------------------------------------------------

async function runCore(file: string, payload: Json): Promise<{ stdout: string; code: number }> {
  const { bunLaunchFlags } = await import("../tools/aidlc-runtime-paths.ts");
  const hook = join(HOOKS_DIR, file);
  const token = file === "aidlc-record-human-turn.ts" ? randomUUID() : "";
  const compiled = process.env.AIDLC_COMPILED_EXECUTABLE;
  const internal = ["--internal-aidlc-record-human-turn", hook];
  const command = compiled
    ? [compiled, ...(token ? internal : ["engine", "hook", file.replace(/^aidlc-|\.ts$/g, "")])]
    : [process.execPath, ...bunLaunchFlags(), ...(token ? [join(HOOKS_DIR, "..", "tools", "aidlc.ts"), ...internal] : [hook])];
  const child = Bun.spawnSync(command, {
    stdin: Buffer.from(JSON.stringify(payload), "utf-8"),
    stdout: "pipe",
    stderr: "ignore",
    cwd: PROJECT_DIR,
    env: { ...process.env, ...PINS, ...(token ? { AIDLC_INTERNAL_HUMAN_TURN_TOKEN: token } : {}) },
  });
  return { stdout: child.stdout.toString(), code: child.exitCode ?? 1 };
}

/** What a core hook says to the agent, or "". */
function contextOf(stdout: string): string {
  for (const line of stdout.split("\n").filter((entry) => entry.trim())) {
    try {
      const said = JSON.parse(line) as { additionalContext?: unknown; hookSpecificOutput?: { additionalContext?: unknown } };
      const context = text(said.additionalContext) || text(said.hookSpecificOutput?.additionalContext);
      if (context) return context;
    } catch {
      // Not this hook's answer.
    }
  }
  return "";
}

// --- guards ----------------------------------------------------------------------

async function guards(input: string, budgetMs: number): Promise<Json> {
  let payload: Payload;
  let name: string;
  try {
    payload = parse(input);
    name = toolOf(payload).name;
  } catch {
    return checkFailed("could not read this tool call");
  }
  // The main conversation's reads are held to nothing, so they cost no engine load.
  if (READ_TOOLS.has(name) && knowsConversation(payload) && !isSubagent(payload)) return allow();

  const { bunLaunchFlags } = await import("../tools/aidlc-runtime-paths.ts");
  const compiled = process.env.AIDLC_COMPILED_EXECUTABLE;
  const command = compiled
    ? [compiled, "engine", "adapter", "antigravity", "guards-now"]
    : [process.execPath, ...bunLaunchFlags(), fileURLToPath(import.meta.url), "guards-now"];
  const child = Bun.spawn(command, {
    stdin: Buffer.from(input, "utf-8"),
    stdout: "pipe",
    stderr: "ignore",
    env: process.env,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const outOfTime = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), budgetMs);
  });
  const said = await Promise.race([
    Promise.all([new Response(child.stdout).text(), child.exited]).then(([stdout]) => stdout),
    outOfTime,
  ]);
  clearTimeout(timer);
  if (said === null) {
    child.kill("SIGKILL");
    return checkFailed("ran out of time for its safety check");
  }
  try {
    const answer: unknown = JSON.parse(said);
    if (isObject(answer) && (answer.decision === "allow" || answer.decision === "deny")) return answer;
  } catch {
    // The checks ended without an answer.
  }
  return checkFailed("could not finish its safety check");
}

/** The checks themselves. Anything thrown here reaches `guards` as a refusal. */
async function judge(input: string): Promise<Json> {
  const payload = parse(input);
  const { name, args } = toolOf(payload);
  accessSync(PROJECT_DIR, constants.R_OK | constants.X_OK);
  if (!statSync(PROJECT_DIR).isDirectory()) throw new Error("the project folder cannot be read");
  process.chdir(PROJECT_DIR);
  const lib = await engine();

  const inWorkflow = <T>(read: () => T): T => {
    const workflow = lib.enterHookWorkflow(PROJECT_DIR, root(payload) || undefined);
    try {
      return read();
    } finally {
      workflow.restore();
    }
  };
  const working = inWorkflow(() => existsSync(lib.stateFilePath(PROJECT_DIR)));

  let agent = "";
  let reviewer = "";
  if (!knowsConversation(payload)) {
    agent = reviewer = inWorkflow(() => openReviewer(lib)) ?? "";
    if (working && !READ_TOOLS.has(name) && !HARMLESS_TOOLS.has(name)) {
      return deny(`${TOO_OLD} This step was stopped. Tell the person to update Antigravity, then open this project again.`);
    }
  } else if (isSubagent(payload)) {
    // A subagent nobody can name may be the reviewer: it gets the reviewer's limits.
    reviewer = inWorkflow(() => openReviewer(lib)) ?? "";
    agent = (await nameOfSubagent(payload)) ?? (reviewer || UNNAMED);
  }

  const checked = async (files: string[], call: { tool_name: string; tool_input: Json }): Promise<Json | null> => {
    const forwarded = JSON.stringify({
      hook_event_name: "PreToolUse",
      ...call,
      cwd: resolve(workingDir(payload), text(args.Cwd)),
      ...(root(payload) ? { session_id: root(payload) } : {}),
      ...(agent ? { agent_type: agent, agent_id: text(payload.conversationId) } : {}),
      ...(isMcp(name) ? { aidlc_external_tool: "mcp" } : {}),
      // Antigravity runs commands through PowerShell on Windows.
      ...(process.platform === "win32" ? { aidlc_shell: "powershell" } : {}),
    });
    for (const file of files) {
      const said = await lib.runHookHere(join(HOOKS_DIR, file), forwarded, PINS);
      if (said?.code === 0) {
        if (call.tool_name === "Task") call.tool_input = rewritten(said.stdout) ?? call.tool_input;
        continue;
      }
      if (said?.code === 2) return deny(said.stderr.trim() || "AI-DLC does not allow this step now. Run `{{INVOKE}} next`.");
      const hook = file.replace(/^aidlc-|\.ts$/g, "");
      const line = said?.stderr.trim().split("\n")[0] || "it could not be loaded";
      lib.recordHookDrop(PROJECT_DIR, hook, `${hook} failed under the Antigravity adapter: ${line.slice(0, 240)}`);
      return checkFailed("could not finish its safety check");
    }
    return null;
  };

  // A script's own tool calls skip hooks (docs, SDK workflows), so nothing here
  // could stop one from changing the approvals or these hooks.
  if (name === "run_workflow" && (working || lib.anyIntentRecordExists(PROJECT_DIR))) {
    return deny(
      "AI-DLC cannot check the steps inside a workflow script, so run_workflow is off in a project with AI-DLC work. " +
        "Use invoke_subagent or your ordinary tools for this task.",
    );
  }
  const reviewing = agent !== "" && (agent === reviewer || REVIEWERS.has(agent));
  const delegating = DELEGATION_TOOLS.has(name) && agent !== "" &&
    (agent === UNNAMED ? working : /^aidlc-.*-agent$/.test(agent));
  if (delegating || (isMcp(name) && reviewing)) {
    const standsAside = inWorkflow(() => lib.decideFence(PROJECT_DIR, "reviewer-scope").decision === "stand-aside");
    if (!standsAside) {
      return deny(
        delegating
          ? "An AI-DLC subagent does its own work and cannot start other agents. Do this task directly, or report back."
          : "An AI-DLC reviewer reads files and writes its review, and cannot use MCP tools. If you need what this tool " +
            "gives, say so in your review.",
      );
    }
  }
  if (DISPATCH_TOOLS.has(name)) return dispatch(payload, args, working, checked);
  if (name === "schedule" || name === "send_message") {
    // What this conversation sends to a subagent never comes back as its own latest message.
    const recipient = text(args.Recipient).trim();
    const toSubagent = name === "send_message" && !isSubagent(payload) && recipient !== root(payload) &&
      recipient !== "" && (await readNote(childFile(recipient))) !== null;
    if (name === "schedule") await rememberAgentWords(payload, text(args.Prompt), true);
    else if (!toSubagent) await rememberAgentWords(payload, text(args.Message));
  }
  // Text typed into a running command is a command too.
  const typesCommand = name === "manage_task" && valuesOf(args, /^input$/i).length > 0;
  const reads = READ_TOOLS.has(name) || (ADDRESS_TOOLS.has(name) && valuesOf(args, /ur[il]s?$/i).some(isFileAddress));
  if (HARMLESS_TOOLS.has(name) && !typesCommand && !reads) return allow();

  for (const call of coreCalls(payload, name, args)) {
    const refusal = await checked(
      reads
        ? ["aidlc-reviewer-scope.ts"]
        : [
            "aidlc-state-transition-guard.ts",
            "aidlc-reviewer-scope.ts",
            "aidlc-review-freeze.ts",
            "aidlc-plan-approval-guard.ts",
          ],
      call,
    );
    if (refusal) return refusal;
  }
  return allow();
}

function openReviewer(lib: Engine): string | null {
  const path = lib.reviewerDispatchPath(PROJECT_DIR);
  if (!existsSync(path) || Date.now() - statSync(path).mtimeMs > lib.REVIEWER_DISPATCH_TTL_MS) return null;
  const reviewer = (JSON.parse(readFileSync(path, "utf-8")) as { reviewer?: unknown }).reviewer;
  if (typeof reviewer !== "string" || !reviewer) throw new Error("the open review's record names no reviewer");
  return reviewer;
}

function rewritten(stdout: string): Json | null {
  if (!stdout.trim()) return null;
  const input = (JSON.parse(stdout) as { hookSpecificOutput?: { updatedInput?: unknown } }).hookSpecificOutput?.updatedInput;
  return isObject(input) ? input : null;
}

// One invoke_subagent call can start several agents. The plan approval is checked
// for all of them before any start is recorded. `overwrite`
// replaces whole top-level arguments: the full list goes back.
async function dispatch(
  payload: Payload,
  args: Json,
  working: boolean,
  checked: (files: string[], call: { tool_name: string; tool_input: Json }) => Promise<Json | null>,
): Promise<Json> {
  const entries = dispatchEntries(args);
  if (entries === null) return checkFailed("could not read which subagents this step starts");
  for (const entry of entries) await rememberAgentWords(payload, text(entry.Prompt));
  if (!working) return allow();

  const calls = entries.map((entry) => ({
    tool_name: "Task",
    tool_input: { subagent_type: agentOf(entry), prompt: text(entry.Prompt) } as Json,
  }));
  for (const [index, call] of calls.entries()) {
    const agent = text(call.tool_input.subagent_type);
    const workspace = text(entries[index].Workspace);
    if (/^aidlc-.*-agent$/.test(agent) && workspace && workspace !== "inherit") {
      return deny(
        `Start ${agent} again without Workspace "${workspace}": in a separate copy, AI-DLC cannot see its files or check its steps.`,
      );
    }
    const refusal = await checked(["aidlc-plan-approval-guard.ts"], call);
    if (refusal) return refusal;
  }
  const sent: Json[] = [];
  for (const [index, call] of calls.entries()) {
    const refusal = await checked(["aidlc-deliver-stage-rules.ts"], call);
    if (refusal) return refusal;
    const id = randomUUID();
    await writeNote(`sent-${id}.json`, { agent: call.tool_input.subagent_type, root: root(payload) });
    // Marks copied from an earlier brief would name the wrong agent.
    const prompt = text(call.tool_input.prompt).replace(MARK, "").trimEnd();
    sent.push({ ...entries[index], Prompt: `${prompt}\n\n<!-- aidlc-dispatch:${id} -->` });
  }
  return allow(Array.isArray(args.Subagents) ? { Subagents: sent } : { Prompt: sent[0].Prompt });
}

// --- The person's turns ----------------------------------------------------------

async function recordPerson(payload: Payload, turn: Json): Promise<string> {
  return contextOf((await runCore("aidlc-record-human-turn.ts", { ...turn, session_id: root(payload) })).stdout);
}

// PreInvocation comes before every model call: the first after a message, the
// next ones in the same turn, a wake-up when a subagent or timer finishes, and a
// Stop hook's continuation (the person's own Stop hooks too). Nothing in the
// payload tells these apart, but lastUserInput keeps the person's latest message
// through all of them. So a message is counted when its words differ from the
// last one's, once, and never when an agent wrote them. The same words sent
// twice in a row cannot be told from a second model call: they are not counted,
// and the agent is told how to get an answer that can be (ask_question has an id
// of its own for each question).
async function beforeModel(payload: Payload): Promise<Json> {
  if (!knowsConversation(payload)) return {};
  if (isSubagent(payload)) {
    await nameOfSubagent(payload);
    return {};
  }
  const words = text(payload.lastUserInput);
  if (!words.trim()) return {};
  const message = messageOf(payload);
  const known = await readNote<Chat>(chatFile(payload));
  if (known && (known.text === message || known.others?.includes(message))) {
    if (!known.ended) return {};
    await writeNote(chatFile(payload), { ...known, ended: false });
    return systemStep(NOT_COUNTED);
  }
  const chat: Chat = { text: message, turns: (known?.turns ?? 0) + 1 };
  // Without a record, only a conversation's first model call shows a new message:
  // later, the record was lost or AI-DLC was added midway.
  if (known === null && payload.invocationNum !== 0) {
    await writeNote(chatFile(payload), chat);
    return systemStep(NOT_COUNTED);
  }
  // The person's latest message stays on record beside a text that is not
  // theirs: the host may show it again, and it is not new then.
  const repeated = known?.answers?.includes(message) === true;
  if (repeated || (await namesSubagent(payload)) || (await areAgentWords(payload))) {
    const kept: Chat = known ?? { text: "", turns: 0 };
    await writeNote(chatFile(payload), { ...kept, ended: false, others: [...(kept.others ?? []), message].slice(-100) });
    return repeated ? {} : systemStep(NOT_COUNTED);
  }
  if (!(await claim(`turn-${digest(root(payload))}-${chat.turns}-${message}`))) return {};
  // Written before the turn is recorded: a crash in between loses a turn, which
  // the person can repeat, and never counts one twice.
  await writeNote(chatFile(payload), chat);

  // SessionStart fires only for a new conversation, so one opened again is
  // matched to its work here, before the turn is recorded.
  await runCore("aidlc-session-start.ts", {
    hook_event_name: "SessionStart",
    source: "resume",
    session_id: root(payload),
    rebind_check: true,
  });
  const lib = await engine();
  if (lib.promptMovesSelection(words)) lib.takeSessionSelectionNotice(PROJECT_DIR, root(payload));
  const context = await recordPerson(payload, { hook_event_name: "UserPromptSubmit", prompt: words });
  return context ? systemStep(context) : {};
}

interface Question {
  question: string;
  options: Array<{ id: string; text: string }>;
  many: boolean;
}

function questionsOf(args: Json): Question[] {
  return (Array.isArray(args.questions) ? args.questions : []).filter(isObject).map((entry) => ({
    question: text(entry.question),
    options: (Array.isArray(entry.options) ? entry.options : []).map((option, index) =>
      isObject(option)
        ? { id: text(option.id), text: text(option.text) || text(option.label) }
        : { id: String(index), text: text(option) }),
    many: entry.is_multi_select === true,
  }));
}

const NOT_CHOSEN =
  /\b(?:skip|cancel|dismiss|declin|timed? ?out|unanswered|no (?:answer|response|reply|selection)|not |n't\b|default|automatic|auto-|unavailable|error)/i;

const PICK = "\u0000";
// The only words that may stand before a pick: "User selected", "Question 1",
// "The person's answer is". Any others may say that nobody chose.
const LEAD_IN =
  /^(?:(?:question|q) ?\d* ?)?(?:(?:the )?(?:user|person)(?: s)? ?)?(?:has |have )?(?:(?:selected|chosen|chose|picked|answered|responded|replied|answers?|responses?|selection|choice|a)(?: (?:with|is|was|options?))*(?: \d{1,2})?)?$/;
const isLeadIn = (words: string): boolean =>
  !words.includes("?") && LEAD_IN.test(words.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, " ").trim());

/**
 * The person's picks for each question, in the question's own words. Antigravity
 * documents the result only as "the text output of the tool call", so only known
 * shapes count: the SDK's response fields, or an offered option with nothing
 * around it but the question and a lead-in such as "User selected".
 * "skipped" when nobody answered; null when it cannot be read either way.
 */
function picksOf(asked: Question[], result: string): Record<string, string | string[]> | "skipped" | null {
  if (asked.length === 0 || asked.some(({ question }) => !question) || !result.trim()) return null;
  const picks: Record<string, string | string[]> = {};

  let structured: unknown = null;
  try {
    structured = JSON.parse(result);
  } catch {
    // Plain text.
  }
  const responses = isObject(structured) ? structured.responses : structured;
  if (Array.isArray(responses) && responses.every((entry) => isObject(entry) &&
    ("selected_option_ids" in entry || "freeform_response" in entry || "skipped" in entry))) {
    if (responses.length === 0) return "skipped";
    if (responses.length !== asked.length) return null;
    for (const [index, response] of (responses as Json[]).entries()) {
      const { question, options, many } = asked[index];
      if (response.skipped === true) continue;
      const chosen = (Array.isArray(response.selected_option_ids) ? response.selected_option_ids : [])
        .map((id) => options.find((option) => option.id !== "" && option.id === String(id))?.text);
      if (chosen.includes(undefined)) return null;
      const said = [...chosen, text(response.freeform_response).trim()].filter((pick): pick is string => !!pick);
      if (said.length > 0) picks[question] = many || said.length > 1 ? said : said[0];
    }
    return Object.keys(picks).length > 0 ? picks : "skipped";
  }

  let from = 0;
  const starts = asked.map(({ question }) => {
    const at = result.indexOf(question, from);
    if (at !== -1) from = at + question.length;
    return at;
  });
  if (asked.length > 1 && starts.includes(-1)) return null;
  let skipped = false;
  for (const [index, { question, options, many }] of asked.entries()) {
    const before = index === 0 && starts[0] !== -1 ? result.slice(0, starts[0]) : "";
    let left = starts[index] === -1 ? result : result.slice(starts[index] + question.length, starts[index + 1]);
    const chosen: string[] = [];
    // Longest first, so "Approve with changes" is not also read as "Approve".
    for (const option of [...options].sort((a, b) => b.text.length - a.text.length)) {
      if (!option.text) return null;
      const quoted = option.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const named = new RegExp(`(?<![\\p{L}\\p{N}_])${quoted}(?![\\p{L}\\p{N}_])`, "gu");
      if (!named.test(left)) continue;
      chosen.push(option.text);
      left = left.replace(named, PICK);
    }
    if (NOT_CHOSEN.test(`${before} ${left}`)) {
      skipped = true;
      continue;
    }
    // Every option named reads as the question repeated, not as an answer.
    if (chosen.length === 0 || (!many && chosen.length > 1) || chosen.length === options.length) return null;
    // The person may write their own answer, and "I would approve if..." approves nothing.
    const [lead, ...rest] = left.split(PICK);
    if (!isLeadIn(before) || !isLeadIn(lead) || rest.some((words) => /[\p{L}?]/u.test(words.replace(/\band\b/gi, "")))) {
      return null;
    }
    picks[question] = many ? options.map((option) => option.text).filter((option) => chosen.includes(option)) : chosen[0];
  }
  return Object.keys(picks).length > 0 ? picks : skipped ? "skipped" : null;
}

async function afterQuestion(payload: Payload, args: Json): Promise<string> {
  const call = text(payload.toolCall?.id) || (Number.isInteger(payload.stepIdx) ? `step ${payload.stepIdx}` : "");
  if (!call || text(payload.error)) return "";
  const asked = questionsOf(args);
  const picks = picksOf(asked, text(payload.result));
  if (picks === null) return UNCLEAR_ANSWER;
  if (!(await claim(`answer-${digest(root(payload))}-${digest(call)}`))) return "";
  const said = picks === "skipped" ? [] : Object.values(picks).flat();
  await writeNote(chatFile(payload), {
    ...(await readChat(payload)),
    answers: [...said, said.join("\n"), text(payload.result)].map((words) => digest(flat(words))),
  });
  return recordPerson(payload, {
    hook_event_name: "PostToolUse",
    tool_name: "ask_question",
    tool_input: {
      questions: asked.map(({ question, options, many }) => ({
        question,
        options: options.map((option) => ({ label: option.text })),
        multiSelect: many,
      })),
    },
    tool_response: { answers: picks === "skipped" ? {} : picks },
  });
}

// --- after-tool, stop, session-start -------------------------------------------------

async function afterTool(payload: Payload): Promise<Json> {
  const { name, args } = toolOf(payload);
  if (!knowsConversation(payload)) return {};
  const failed = text(payload.error) !== "";
  const shared = { hook_event_name: "PostToolUse", session_id: root(payload), cwd: workingDir(payload) };
  let note = "";
  if (name === "ask_question") {
    if (!isSubagent(payload)) note = await afterQuestion(payload, args);
  } else if (WRITE_TOOLS.has(name) && !failed) {
    for (const file of filesOf(payload, args).filter((path) => existsSync(path))) {
      const call = { ...shared, tool_name: WRITE_TOOLS.get(name) ?? "Edit", tool_input: { file_path: file } };
      await runCore("aidlc-write-audit-log.ts", call);
      await runCore("aidlc-run-sensors.ts", call);
    }
  } else if (name === "run_command") {
    note = contextOf((await runCore("aidlc-rebuild-stage-graph.ts", {
      ...shared,
      tool_name: "Bash",
      tool_input: { command: text(args.CommandLine) },
      tool_response: text(payload.result),
    })).stdout);
  } else if (DISPATCH_TOOLS.has(name) && !failed) {
    // The result names the conversations it started, in no documented order: it
    // says which agent each one is only when they are all the same.
    const agents = [...new Set((dispatchEntries(args) ?? []).map(agentOf))];
    const agent = agents.length === 1 ? agents[0] : "";
    for (const id of conversationsIn(text(payload.result))) {
      const known = await readNote<{ agent: string }>(childFile(id));
      if (id !== root(payload) && !known?.agent && (agent || known === null)) await writeNote(childFile(id), { agent });
    }
  }
  return note && typeof payload.result === "string" ? { overwriteResult: `${payload.result}\n\n${note}` } : {};
}

async function stop(payload: Payload): Promise<Json> {
  if (!knowsConversation(payload)) return {};
  const reason = text(payload.terminationReason);
  if (isSubagent(payload)) {
    const agent = await nameOfSubagent(payload);
    if (agent && payload.fullyIdle !== false && reason !== "ERROR" && reason !== "USER_CANCELED") {
      await runCore("aidlc-log-subagent.ts", {
        hook_event_name: "SubagentStop",
        agent_type: agent,
        agent_id: text(payload.conversationId),
        session_id: root(payload),
      });
    }
    return {};
  }
  const { answers: _answered, ...chat } = await readChat(payload);
  const again = payload.continuationActive === true || Number(payload.executionNum) > 0;
  const continues = again ? (chat.continues ?? 0) : 0;
  // Only a turn the agent ended by itself is kept going: not one the person
  // cancelled, one that failed or hit a limit, or one that wakes up by itself
  // when its background work finishes.
  if ((reason === "" || reason === "NO_TOOL_CALL") && payload.fullyIdle === true && continues < MAX_CONTINUES) {
    const said = await runCore("aidlc-continue-workflow.ts", {
      hook_event_name: "Stop",
      session_id: root(payload),
      stop_hook_active: again,
    });
    const answer: unknown = said.stdout.trim() ? JSON.parse(said.stdout) : null;
    if (isObject(answer) && answer.decision === "block" && text(answer.reason)) {
      await writeNote(chatFile(payload), { ...chat, continues: continues + 1, ended: false });
      await rememberAgentWords(payload, text(answer.reason));
      return { decision: "continue", reason: text(answer.reason) };
    }
  }
  await writeNote(chatFile(payload), { ...chat, continues, ended: payload.fullyIdle === true });
  return {};
}

async function sessionStart(payload: Payload): Promise<Json> {
  if (!knowsConversation(payload)) return systemStep(`${TOO_OLD} Tell the person to update it before they use AI-DLC.`);
  if (isSubagent(payload)) {
    await nameOfSubagent(payload);
    return {};
  }
  const context = contextOf((await runCore("aidlc-session-start.ts", {
    hook_event_name: "SessionStart",
    source: "startup",
    session_id: root(payload),
  })).stdout);
  await prune().catch(() => {});
  return context ? systemStep(context) : {};
}

const TARGETS: Record<string, (payload: Payload) => Promise<Json>> = {
  "session-start": sessionStart,
  "before-model": beforeModel,
  "after-tool": afterTool,
  stop,
};

async function recordFailure(target: string, error: unknown): Promise<void> {
  try {
    const said = error instanceof Error ? error.message : String(error);
    (await engine()).recordHookDrop(PROJECT_DIR, `antigravity-${target}`, said.slice(0, 240));
  } catch {
    // Nowhere to write it.
  }
}

async function answerTo(target: string, input: string, extraArgs: string[]): Promise<Json> {
  if (target === "guards") {
    try {
      return await guards(input, Number(extraArgs[0]) || GUARD_BUDGET_MS);
    } catch {
      return checkFailed("could not run its safety check");
    }
  }
  if (target === "guards-now") {
    try {
      return await judge(input);
    } catch (error) {
      await recordFailure(target, error);
      throw error;
    }
  }
  if (!Object.hasOwn(TARGETS, target)) return {};
  try {
    return await TARGETS[target](parse(input));
  } catch (error) {
    // These hooks only record and advise: a failure never holds up the agent.
    await recordFailure(target, error);
    return {};
  }
}

export async function run(target: string, input: string, extraArgs: string[] = []): Promise<number> {
  process.stdout.write(`${JSON.stringify(await answerTo(target, input, extraArgs))}\n`);
  return 0;
}

if (import.meta.main) {
  process.exit(await run(process.argv[2] ?? "", await Bun.stdin.text(), process.argv.slice(3)));
}
