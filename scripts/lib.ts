// The pieces of the build. See docs/how-it-works.md for the picture.
import { Glob } from "bun";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export type Pin = { repository: string; tag: string; commit: string };
export type Renames = { paths: [string, string][]; textIn: string[]; text: [string, string][] };
/** An accepted AWS mention. `file` is a path or a glob; without `text` the whole file is accepted. */
export type Allow = { file: string; text?: string; reason: string };
export type Leak = { file: string; line: number; text: string };

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Runs a command and returns its output exactly as printed. Throws with the command's own error. */
export function run(cwd: string, command: string[]): string {
  const result = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) {
    const output = `${result.stderr.toString()}\n${result.stdout.toString()}`.trim();
    throw new Error(`\`${command.join(" ")}\` failed in ${cwd}\n${output}`);
  }
  return result.stdout.toString();
}

const GIT_SETTINGS = [
  "user.name=build",
  "user.email=build@localhost",
  "commit.gpgsign=false",
  "core.autocrlf=false",
  "core.quotepath=false",
  "advice.detachedHead=false",
].flatMap((setting) => ["-c", setting]);
const gitRaw = (cwd: string, ...args: string[]) => run(cwd, ["git", ...GIT_SETTINGS, ...args]);
export const git = (cwd: string, ...args: string[]) => gitRaw(cwd, ...args).trim();

/** Every file under `root`, as sorted "/"-separated paths. */
export function listFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

function write(path: string, data: string | Uint8Array) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

/** Downloads the pinned original into `work`, and stops if the tag is not the commit we reviewed. */
export function fetchUpstream(pin: Pin, work: string) {
  mkdirSync(work, { recursive: true });
  // `git init` is safe to repeat, and keeps commands here from reaching a repository further up.
  git(work, "init", "-q");
  const cached = Bun.spawnSync(["git", "cat-file", "-e", `${pin.commit}^{commit}`], { cwd: work, stderr: "ignore" });
  if (cached.exitCode !== 0) {
    git(work, "fetch", "-q", "--depth", "1", pin.repository, `refs/tags/${pin.tag}`);
    const found = git(work, "rev-parse", "FETCH_HEAD^{commit}");
    if (found !== pin.commit) {
      throw new Error(
        `${pin.tag} is commit ${found}, but upstream.json expects ${pin.commit}.\n` +
          "If you are updating on purpose, review the new version and put its commit in upstream.json.",
      );
    }
  }
  git(work, "checkout", "-q", "--force", "--detach", pin.commit);
  git(work, "clean", "-fdq");
}

export function applyRenames(root: string, renames: Renames) {
  for (const [from, to] of renames.paths) {
    if (!existsSync(join(root, from))) throw new Error(`renames.json moves ${from}, but the original no longer has it`);
    mkdirSync(dirname(join(root, to)), { recursive: true });
    renameSync(join(root, from), join(root, to));
  }
  const unused = new Set(renames.text.map(([from]) => from));
  for (const folder of renames.textIn) {
    for (const file of listFiles(join(root, folder))) {
      const path = join(root, folder, file);
      const data = readFileSync(path);
      if (data.includes(0)) continue; // not a text file
      const before = data.toString("utf-8");
      let after = before;
      for (const [from, to] of renames.text) {
        if (!after.includes(from)) continue;
        unused.delete(from);
        after = after.replaceAll(from, to);
      }
      if (after !== before) writeFileSync(path, after);
    }
  }
  if (unused.size) throw new Error(`renames.json rewrites ${[...unused].join(", ")}, but the original no longer says it`);
}

/** Copies whole files over the original. `replaces` holds the hash of each original we have read and replaced. */
export function applyFiles(root: string, layer: string, replaces: Record<string, string>) {
  const files = listFiles(layer);
  const problems: string[] = [];
  for (const file of files) {
    const original = join(root, file);
    const expected = replaces[file];
    if (!existsSync(original)) {
      if (expected) problems.push(`${file}: the original was removed or moved`);
    } else if (!expected) {
      problems.push(`${file}: the original now has its own file with this name`);
    } else if (sha256(readFileSync(original)) !== expected) {
      problems.push(`${file}: the original changed since our version was written`);
    }
  }
  if (problems.length) {
    throw new Error(
      `The layer replaces files that no longer match the original:\n  ${problems.join("\n  ")}\n` +
        "Compare the new original with layer/files, bring over what matters, then update layer/replaces.json.",
    );
  }
  for (const file of files) write(join(root, file), readFileSync(join(layer, file)));
}

export function applyPatches(root: string, dir: string) {
  for (const patch of listFiles(dir)) {
    try {
      git(root, "apply", "--whitespace=nowarn", resolve(dir, patch));
    } catch (error) {
      throw new Error(`Patch ${patch} no longer fits the original.\n${(error as Error).message}`);
    }
  }
}

const readJson = <T>(path: string, fallback: T): T =>
  existsSync(path) ? (JSON.parse(readFileSync(path, "utf-8")) as T) : fallback;

// Two commits in the workspace mark where our work starts and ends.
const BASE = "layer-base"; // the original, renamed
const APPLIED = "layer-applied"; // plus our files and patches

function mark(work: string, tag: string) {
  git(work, "add", "-A");
  git(work, "commit", "-q", "--no-verify", "--allow-empty", "-m", tag);
  git(work, "tag", "-f", tag);
}

function hasUnsavedEdits(work: string): boolean {
  if (!existsSync(join(work, ".git")) || !git(work, "tag", "-l", APPLIED)) return false;
  return git(work, "status", "--porcelain") !== "" || git(work, "rev-parse", "HEAD") !== git(work, "rev-parse", APPLIED);
}

/** Leaves `work` holding the original with our layer on top. */
export function prepareWorkspace(pin: Pin, work: string, layer: string, options: { discard?: boolean } = {}) {
  if (!options.discard && hasUnsavedEdits(work)) {
    throw new Error(`${work} has edits that are not in layer/ yet. Run \`bun run save-layer\`, or add --discard.`);
  }
  if (existsSync(join(work, ".git"))) git(work, "tag", "-d", ...git(work, "tag", "-l", "layer-*").split("\n").filter(Boolean));
  fetchUpstream(pin, work);
  applyRenames(work, readJson<Renames>(join(layer, "renames.json"), { paths: [], textIn: [], text: [] }));
  mark(work, BASE);
  applyFiles(work, join(layer, "files"), readJson(join(layer, "replaces.json"), {}));
  applyPatches(work, join(layer, "patches"));
  mark(work, APPLIED);
}

/**
 * Turns the edits in the workspace back into layer/. New files and reference guides are kept
 * whole, because people read them; everything else is kept as a patch.
 */
export function saveLayer(work: string, layer: string) {
  git(work, "add", "-A");
  const changes = gitRaw(work, "diff", "--cached", "--no-renames", "--name-status", "-z", BASE).split("\0").filter(Boolean);
  const files: string[] = [];
  const patches: string[] = [];
  const replaces: Record<string, string> = {};
  for (let i = 0; i < changes.length; i += 2) {
    const [status, file] = [changes[i], changes[i + 1]];
    if (status === "D") throw new Error(`${file} was deleted. Use layer/renames.json to move or rename a file.`);
    if (status === "A") files.push(file);
    else if (file.startsWith("core/knowledge/")) {
      files.push(file);
      replaces[file] = sha256(gitRaw(work, "show", `${BASE}:${file}`));
    } else patches.push(file);
  }
  const patchText = patches.map((file) => gitRaw(work, "diff", "--cached", BASE, "--", file));

  for (const name of ["files", "patches", "replaces.json"]) rmSync(join(layer, name), { recursive: true, force: true });
  for (const file of files) {
    mkdirSync(dirname(join(layer, "files", file)), { recursive: true });
    cpSync(join(work, file), join(layer, "files", file));
  }
  patches.forEach((file, i) => write(join(layer, "patches", `${file}.patch`), patchText[i]));
  write(join(layer, "replaces.json"), `${JSON.stringify(replaces, null, 2)}\n`);
  mark(work, APPLIED);
  return { files, patches };
}

// AWS words. The first list ignores case. The second is exact, because the lower-case
// forms are ordinary words ("lambda" is a Python keyword) or mean something else.
const ANY_CASE = [
  "aws\\w*",
  "amazon",
  "bedrock",
  "cloudformation",
  "cloudwatch",
  "cloudfront",
  "cloudtrail",
  "dynamodb",
  "fargate",
  "eventbridge",
  "guardduty",
  "codepipeline",
  "codebuild",
  "codedeploy",
  "elasticache",
  "redshift",
  "cognito",
  "graviton",
  "x-ray",
  "route ?53",
  "parameter store",
  "step functions",
  "trusted advisor",
  "cost explorer",
  "savings plans?",
  "reserved instances?",
  "security groups?",
  "nacls?",
  "cfn[-_]\\w+",
];
const EXACT = [
  "CDK", "cdk", "Lambda", "S3", "EC2", "ECS", "EKS", "ECR", "RDS", "SQS", "SNS", "SSM", "SAM (?:CLI|template|deploy)", "ALB", "NLB", "EBS",
  "EFS", "IRSA", "ARNs?", "AZs?", "Aurora", "Athena", "Kinesis", "AppConfig", "Evidently", "Macie",
  "Security Hub", "Secrets Manager",
];
const LEAK = [
  new RegExp(`(?<![a-z0-9])(?:${ANY_CASE.join("|")})(?![a-z0-9])`, "i"),
  new RegExp(`(?<![A-Za-z0-9])(?:${EXACT.join("|")})(?![A-Za-z0-9])`),
];
const isLeak = (line: string) => LEAK.some((pattern) => pattern.test(line));

/** AWS words left under `root`, and allowlist entries that no longer match anything. */
export function findLeaks(root: string, allow: Allow[]): { leaks: Leak[]; unused: Allow[] } {
  const unused = new Set(allow);
  const leaks: Leak[] = [];
  for (const file of listFiles(root)) {
    const data = readFileSync(join(root, file));
    if (data.includes(0)) continue;
    const rules = allow.filter((rule) => new Glob(rule.file).match(file));
    data.toString("utf-8").split("\n").forEach((text, index) => {
      if (!isLeak(text)) return;
      // Take out only the accepted words, so they cannot hide advice on the same line.
      let rest = text;
      for (const rule of rules) {
        if (rule.text === undefined) rest = "";
        else if (rest.includes(rule.text)) rest = rest.replaceAll(rule.text, "");
        else continue;
        unused.delete(rule);
      }
      if (isLeak(rest)) leaks.push({ file, line: index + 1, text: text.trim() });
    });
  }
  return { leaks, unused: [...unused] };
}
