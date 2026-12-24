#!/usr/bin/env bun
// Turns edits made in .work/upstream into layer/files and layer/patches.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { saveLayer } from "./lib.ts";

const ROOT = resolve(import.meta.dir, "..");
const WORK = join(ROOT, ".work", "upstream");
if (!existsSync(join(WORK, ".git"))) {
  console.error("There is nothing to save yet. Run `bun run edit` first.");
  process.exit(1);
}
const { files, patches } = saveLayer(WORK, join(ROOT, "layer"));
console.log(`Saved ${files.length} whole file(s) and ${patches.length} patch(es) in layer/.`);
