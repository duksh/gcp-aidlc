#!/usr/bin/env bun
// bun run install-into <project> [--with-mcp]
// Sets up the built edition in a project, using the engine's own setup command.
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { build, isBuilt, RUNTIME } from "./build.ts";

export async function install(project: string, options: { withMcp?: boolean } = {}): Promise<number> {
  if (!isBuilt()) await build();
  const setup = Bun.spawnSync(
    [
      "bun",
      join(RUNTIME, "claude", ".claude", "tools", "aidlc.ts"),
      "config",
      "--from",
      RUNTIME,
      "--harness",
      "claude",
      ...(options.withMcp ? ["--mcp", "defaults"] : []),
      "--yes",
    ],
    { cwd: project, stdin: "ignore", stdout: "inherit", stderr: "inherit" },
  );
  return setup.exitCode ?? 1;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const folders = args.filter((arg) => !arg.startsWith("--"));
  const unknown = args.filter((arg) => arg.startsWith("--") && arg !== "--with-mcp");
  if (folders.length !== 1 || unknown.length) {
    console.error("Usage: bun run install-into <project folder> [--with-mcp]");
    process.exit(2);
  }
  const project = resolve(folders[0]);
  if (!existsSync(project) || !statSync(project).isDirectory()) {
    console.error(`${project} is not a folder. Create it first, for example: mkdir -p ${project} && git -C ${project} init`);
    process.exit(1);
  }
  try {
    process.exit(await install(project, { withMcp: args.includes("--with-mcp") }));
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
