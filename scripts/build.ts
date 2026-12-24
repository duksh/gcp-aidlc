#!/usr/bin/env bun
// bun run build            build/runtime/<editor>: the editions a project can install
// bun run edit             stop once .work/upstream holds the original with our layer, ready to edit
//        --discard         throw away edits in .work/upstream that were not saved
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Allow, findLeaks, listFiles, type Pin, prepareWorkspace, run } from "./lib.ts";

const ROOT = resolve(import.meta.dir, "..");
export const RUNTIME = join(ROOT, "build", "runtime");
/**
 * The editors we build for, under the original's own names. `folders` are the project folders AI-DLC
 * fills, the engine's first: two editors that share one cannot be set up in the same project.
 * `mcp` says whether the engine's --mcp option reaches this editor. `sharesOnlyWith` names the only
 * editors that can be in the same project: Copilot needs an AGENTS.md of its own.
 */
export const EDITORS: Record<string, { product: string; folders: string[]; mcp?: boolean; sharesOnlyWith?: string[] }> = {
  antigravity: { product: "Google Antigravity", folders: [".agents"], mcp: true },
  claude: { product: "Claude Code", folders: [".claude"], mcp: true },
  codex: { product: "Codex", folders: [".codex", ".agents"] },
  copilot: { product: "GitHub Copilot", folders: [".aidlc", ".github"], sharesOnlyWith: ["claude"] },
  cursor: { product: "Cursor", folders: [".cursor"] },
  opencode: { product: "opencode", folders: [".aidlc", ".opencode"] },
};
const WORK = join(ROOT, ".work", "upstream");
const LAYER = join(ROOT, "layer");

const json = <T>(path: string) => JSON.parse(readFileSync(path, "utf-8")) as T;

export function prepare(discard = false) {
  const pin = json<Pin>(join(ROOT, "upstream.json"));
  console.log(`Applying the GCP layer to ${pin.tag} (${pin.commit.slice(0, 7)})`);
  prepareWorkspace(pin, WORK, LAYER, { discard });
}

export async function build(discard = false) {
  prepare(discard);

  run(WORK, ["bun", "install", "--frozen-lockfile"]);
  // The original's own list of files that belong to the person's project, not to a release.
  const { copyChannelOmits, projectionFiles } = await import(join(WORK, "core/tools/aidlc-distribution.ts"));
  rmSync(join(ROOT, "build"), { recursive: true, force: true });
  for (const [editor, { product }] of Object.entries(EDITORS)) {
    console.log(`Packaging the ${product} edition`);
    run(WORK, ["bun", "scripts/package.ts", editor]);
    const target = join(RUNTIME, editor);
    cpSync(join(WORK, "dist", editor), target, { recursive: true });
    for (const path of copyChannelOmits(projectionFiles(target).descriptor)) rmSync(join(target, path), { force: true });
  }

  const { leaks, unused } = findLeaks(RUNTIME, json<Allow[]>(join(LAYER, "leak-allow.json")));
  if (leaks.length || unused.length) {
    for (const leak of leaks) console.error(`  ${leak.file}:${leak.line}: ${leak.text.slice(0, 160)}`);
    if (leaks.length) console.error(`${leaks.length} line(s) still talk about AWS.`);
    for (const rule of unused) console.error(`  leak-allow.json: ${rule.file} ${rule.text ?? ""} matches nothing any more; remove it`);
    rmSync(join(ROOT, "build"), { recursive: true, force: true });
    throw new Error("Leak check failed, so nothing was built.");
  }
  console.log(`Built ${Object.keys(EDITORS).length} editions (${listFiles(RUNTIME).length} files) in build/runtime. Leak check passed.`);
}

export const engineOf = (editor: string) => join(RUNTIME, editor, EDITORS[editor].folders[0], "tools", "aidlc.ts");
export const isBuilt = () => Object.keys(EDITORS).every((editor) => existsSync(engineOf(editor)));

if (import.meta.main) {
  const flags = new Set(process.argv.slice(2));
  for (const flag of flags) {
    if (flag !== "--edit" && flag !== "--discard") {
      console.error(`Unknown option ${flag}. Options: --edit, --discard`);
      process.exit(2);
    }
  }
  try {
    if (flags.has("--edit")) {
      prepare(flags.has("--discard"));
      console.log("Edit files in .work/upstream/core or .work/upstream/harness, then run `bun run save-layer`.");
    } else {
      await build(flags.has("--discard"));
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
