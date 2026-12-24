#!/usr/bin/env bun
// bun run build            build/runtime/claude: the edition a project installs
// bun run edit             stop once .work/upstream holds the original with our layer, ready to edit
//        --discard         throw away edits in .work/upstream that were not saved
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Allow, findLeaks, listFiles, type Pin, prepareWorkspace, run } from "./lib.ts";

const ROOT = resolve(import.meta.dir, "..");
export const RUNTIME = join(ROOT, "build", "runtime");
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

  console.log("Packaging the Claude Code edition");
  run(WORK, ["bun", "install", "--frozen-lockfile"]);
  run(WORK, ["bun", "scripts/package.ts", "claude"]);
  const target = join(RUNTIME, "claude");
  rmSync(join(ROOT, "build"), { recursive: true, force: true });
  cpSync(join(WORK, "dist", "claude"), target, { recursive: true });

  // The original's own list of files that belong to the person's project, not to a release.
  const { copyChannelOmits, projectionFiles } = await import(join(WORK, "core/tools/aidlc-distribution.ts"));
  for (const path of copyChannelOmits(projectionFiles(target).descriptor)) rmSync(join(target, path), { force: true });

  const { leaks, unused } = findLeaks(target, json<Allow[]>(join(LAYER, "leak-allow.json")));
  if (leaks.length || unused.length) {
    for (const leak of leaks) console.error(`  ${leak.file}:${leak.line}: ${leak.text.slice(0, 160)}`);
    if (leaks.length) console.error(`${leaks.length} line(s) still talk about AWS.`);
    for (const rule of unused) console.error(`  leak-allow.json: ${rule.file} ${rule.text ?? ""} matches nothing any more; remove it`);
    rmSync(join(ROOT, "build"), { recursive: true, force: true });
    throw new Error("Leak check failed, so nothing was built.");
  }
  console.log(`Built ${listFiles(target).length} files in build/runtime/claude. Leak check passed.`);
}

export const isBuilt = () => existsSync(join(RUNTIME, "claude", ".claude", "tools", "aidlc.ts"));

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
      console.log("Edit files in .work/upstream/core or .work/upstream/harness/claude, then run `bun run save-layer`.");
    } else {
      await build(flags.has("--discard"));
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
