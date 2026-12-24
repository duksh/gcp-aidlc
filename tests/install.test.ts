// Installs the built edition into throwaway projects. Run `bun run build` first.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EDITORS, isBuilt } from "../scripts/build.ts";
import { parse } from "../scripts/install.ts";
import { git, listFiles, run } from "../scripts/lib.ts";

const ROOT = resolve(import.meta.dir, "..");
const WORK = join(ROOT, ".work", "upstream");
const MINUTES = 60_000;
let dir: string;

beforeAll(() => {
  if (!isBuilt()) throw new Error("Run `bun run build` before the tests.");
  dir = mkdtempSync(join(tmpdir(), "gcp-aidlc-install-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function project(name: string, files: Record<string, string> = {}) {
  const path = join(dir, name);
  mkdirSync(path);
  git(path, "init", "-q");
  for (const [file, text] of Object.entries(files)) writeFileSync(join(path, file), text);
  return path;
}
const installInto = (path: string, ...flags: string[]) =>
  run(ROOT, ["bun", "scripts/install.ts", path, ...flags]);
const names = (path: string) => listFiles(join(path, ".claude")).filter((file) => /platform-agent/.test(file));
const engine = (path: string, ...args: string[]) => run(path, ["bun", ".claude/tools/aidlc.ts", ...args]);

test("keeps the project's own files and passes the engine's health check", () => {
  const path = project("mine", {
    "CLAUDE.md": "# My project\n",
    ".gitignore": "node_modules\n",
    ".mcp.json": '{"mcpServers":{"mine":{"command":"my-server"}}}\n',
  });
  installInto(path);
  expect(readFileSync(join(path, "CLAUDE.md"), "utf-8")).toBe("# My project\n");
  expect(readFileSync(join(path, ".gitignore"), "utf-8")).toStartWith("node_modules\n");
  expect(readFileSync(join(path, ".mcp.json"), "utf-8")).toBe('{"mcpServers":{"mine":{"command":"my-server"}}}\n');
  expect(engine(path, "doctor")).toContain("0 problems");
}, 2 * MINUTES);

test("the infrastructure steps are led by the Google Cloud agent, whose guides are installed", () => {
  const path = project("agent");
  installInto(path);
  const installed = names(path);
  expect(installed).toContain("agents/aidlc-gcp-platform-agent.md");
  for (const guide of ["terraform-best-practices", "cost-optimization-patterns", "gke-patterns", "data-engineering-patterns"]) {
    expect(installed).toContain(`knowledge/aidlc-gcp-platform-agent/${guide}.md`);
  }
  expect(installed.filter((file) => file.includes("aws"))).toEqual([]);
  const graph = JSON.parse(readFileSync(join(path, ".claude/tools/data/stage-graph.json"), "utf-8"));
  const stages: { slug: string; lead_agent: string }[] = Array.isArray(graph) ? graph : Object.values(graph.stages);
  for (const slug of ["infrastructure-design", "environment-provisioning"]) {
    expect(stages.find((stage) => stage.slug === slug)?.lead_agent).toBe("aidlc-gcp-platform-agent");
  }
}, 2 * MINUTES);

test("MCP servers stay off unless asked for, and are Google Cloud's when on", () => {
  const off = project("mcp-off");
  installInto(off);
  expect(existsSync(join(off, ".mcp.json"))).toBe(false);

  const on = project("mcp-on");
  installInto(on, "--with-mcp");
  const servers = JSON.parse(readFileSync(join(on, ".mcp.json"), "utf-8")).mcpServers;
  expect(Object.keys(servers).sort()).toEqual(["context7", "gcloud", "gcp-observability"]);
}, 2 * MINUTES);

test("installing over the AWS edition replaces the AWS agent, guides and servers", () => {
  // Package the untouched original beside our workspace.
  const pin = JSON.parse(readFileSync(join(ROOT, "upstream.json"), "utf-8"));
  const original = join(dir, "original");
  run(ROOT, ["git", "clone", "-q", "--no-checkout", WORK, original]);
  git(original, "fetch", "-q", "origin", pin.commit);
  git(original, "checkout", "-q", "--detach", pin.commit);
  run(original, ["bun", "install", "--frozen-lockfile"]);
  run(original, ["bun", "scripts/package.ts", "claude"]);
  const path = project("from-aws");
  run(path, ["bun", join(original, "dist/claude/.claude/tools/aidlc.ts"), "config", "--from", join(original, "dist/claude"),
    "--harness", "claude", "--mcp", "defaults", "--yes"]);
  expect(names(path)).toContain("agents/aidlc-aws-platform-agent.md");

  installInto(path, "--with-mcp");
  expect(names(path).filter((file) => file.includes("aws"))).toEqual([]);
  expect(names(path)).toContain("agents/aidlc-gcp-platform-agent.md");
  expect(readFileSync(join(path, ".mcp.json"), "utf-8")).not.toContain("aws");
  expect(engine(path, "doctor")).toContain("0 problems");
}, 5 * MINUTES);

test("a missing project folder is explained", () => {
  const result = Bun.spawnSync(["bun", "scripts/install.ts", join(dir, "nowhere")], { cwd: ROOT, stderr: "pipe" });
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain("is not a folder");
});

test("provisioning shows the Terraform plan and asks before it creates anything", () => {
  const path = project("ask-first");
  installInto(path);
  const step = readFileSync(join(path, ".claude/aidlc-common/stages/operation/environment-provisioning.md"), "utf-8");
  const plan = step.indexOf("terraform plan -out=");
  const ask = step.indexOf("apply this plan, or stop");
  const apply = step.indexOf("run `terraform apply <file>`");
  expect(plan).toBeGreaterThan(-1);
  expect(ask).toBeGreaterThan(plan);
  expect(apply).toBeGreaterThan(ask);
  expect(step).not.toContain("{{");
}, MINUTES);

for (const [editor, { product, folders }] of Object.entries(EDITORS)) {
  test(`the ${product} edition installs, passes the health check and brings the Google Cloud agent`, () => {
    const path = project(`edition-${editor}`, { "AGENTS.md": "# My project\n" });
    installInto(path, "--for", editor);
    expect(readFileSync(join(path, "AGENTS.md"), "utf-8")).toStartWith("# My project\n");
    expect(run(path, ["bun", `${folders[0]}/tools/aidlc.ts`, "doctor"])).toContain("0 problems");
    const files = folders.flatMap((folder) => listFiles(join(path, folder)));
    expect(files).toContain("agents/aidlc-gcp-platform-agent.md");
    expect(files).toContain("knowledge/aidlc-gcp-platform-agent/gke-patterns.md");
    expect(files.filter((file) => file.includes("aws-platform"))).toEqual([]);
  }, 2 * MINUTES);
}

test("two editors can share a project unless they need the same folder", () => {
  expect(parse(["p", "--for", "claude,codex"]).editors).toEqual(["claude", "codex"]);
  expect(() => parse(["p", "--for", "copilot,opencode"])).toThrow("both need the .aidlc/ folder");
  expect(() => parse(["p", "--for", "codex,antigravity"])).toThrow("both need the .agents/ folder");
  expect(() => parse(["p", "--for", "cursor,copilot"])).toThrow("GitHub Copilot can share a project only with Claude Code");
  expect(parse(["p", "--for", "copilot,claude"]).editors).toEqual(["copilot", "claude"]);
  expect(() => parse(["p", "--for", "kiro"])).toThrow('There is no edition for "kiro"');
  const path = project("pair");
  installInto(path, "--for", "claude,codex");
  expect(run(path, ["bun", ".claude/tools/aidlc.ts", "doctor"])).toContain("0 problems");
  expect(run(path, ["bun", ".codex/tools/aidlc.ts", "doctor"])).toContain("0 problems");
}, 2 * MINUTES);

test("--with-mcp says so when it cannot reach an editor", () => {
  expect(installInto(project("codex-mcp"), "--for", "codex", "--with-mcp")).toContain("does not reach Codex");
}, MINUTES);
