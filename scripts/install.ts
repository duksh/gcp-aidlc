#!/usr/bin/env bun
// bun run install-into <project> [--for <editor>[,<editor>]] [--with-mcp]
// Sets up the built edition in a project, using the engine's own setup command.
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { build, EDITORS, engineOf, isBuilt, RUNTIME } from "./build.ts";

const NAMES = Object.keys(EDITORS);
const USAGE = `Usage: bun run install-into <project folder> [--for <editor>] [--with-mcp]
Editors: ${NAMES.join(", ")} (default: claude). Separate several with commas.`;

/** Reads the command line. Throws with a sentence that says what to change. */
export function parse(args: string[]): { project: string; editors: string[]; withMcp: boolean } {
  const folders: string[] = [];
  let editors = ["claude"];
  let withMcp = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--with-mcp") withMcp = true;
    else if (arg === "--for") editors = [...new Set((args[++i] ?? "").split(",").filter(Boolean))];
    else if (arg.startsWith("-")) throw new Error(`Unknown option ${arg}.\n${USAGE}`);
    else folders.push(arg);
  }
  if (folders.length !== 1 || editors.length === 0) throw new Error(USAGE);
  for (const editor of editors) {
    if (!NAMES.includes(editor)) throw new Error(`There is no edition for "${editor}".\n${USAGE}`);
    for (const other of editors) {
      const shared = other !== editor && EDITORS[other].folders.find((folder) => EDITORS[editor].folders.includes(folder));
      if (shared) {
        throw new Error(
          `${EDITORS[editor].product} and ${EDITORS[other].product} both need the ${shared}/ folder, ` +
            "so one project can use only one of them.",
        );
      }
      const alone = EDITORS[editor].sharesOnlyWith;
      if (other !== editor && alone && !alone.includes(other)) {
        throw new Error(
          `${EDITORS[editor].product} can share a project only with ${alone.map((name) => EDITORS[name].product).join(", ")}, ` +
            `not with ${EDITORS[other].product}. Both write AGENTS.md in their own way.`,
        );
      }
    }
  }
  return { project: resolve(folders[0]), editors, withMcp };
}

export async function install(project: string, editors: string[], withMcp: boolean): Promise<number> {
  if (!isBuilt()) await build();
  for (const editor of editors) {
    const { product, mcp } = EDITORS[editor];
    if (withMcp && !mcp) console.log(`--with-mcp does not reach ${product}. docs/editors.md shows how to add the servers yourself.`);
    const setup = Bun.spawnSync(
      ["bun", engineOf(editor), "config", "--from", RUNTIME, "--harness", editor,
        ...(withMcp && mcp ? ["--mcp", "defaults"] : []), "--yes"],
      { cwd: project, stdin: "ignore", stdout: "inherit", stderr: "inherit" },
    );
    if (setup.exitCode !== 0) return setup.exitCode ?? 1;
  }
  return 0;
}

if (import.meta.main) {
  try {
    const { project, editors, withMcp } = parse(process.argv.slice(2));
    if (!existsSync(project) || !statSync(project).isDirectory()) {
      throw new Error(`${project} is not a folder. Create it first, for example: mkdir -p ${project} && git -C ${project} init`);
    }
    process.exit(await install(project, editors, withMcp));
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
