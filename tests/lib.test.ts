import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  applyFiles,
  applyPatches,
  applyRenames,
  fetchUpstream,
  findLeaks,
  git,
  prepareWorkspace,
  saveLayer,
  sha256,
} from "../scripts/lib.ts";

let dir: string;
const at = (...parts: string[]) => join(dir, ...parts);
function put(path: string, text: string) {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text);
}
const read = (path: string) => readFileSync(at(path), "utf-8");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gcp-aidlc-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("renames", () => {
  test("moves paths and rewrites names in text files", () => {
    put("root/core/agents/aws-agent.md", "I am aws-agent");
    put("root/core/stage.md", "lead: aws-agent\nsupport: aws-agent");
    put("root/docs/x.md", "aws-agent");
    applyRenames(at("root"), {
      paths: [["core/agents/aws-agent.md", "core/agents/gcp-agent.md"]],
      textIn: ["core"],
      text: [["aws-agent", "gcp-agent"]],
    });
    expect(existsSync(at("root/core/agents/aws-agent.md"))).toBe(false);
    expect(read("root/core/agents/gcp-agent.md")).toBe("I am gcp-agent");
    expect(read("root/core/stage.md")).toBe("lead: gcp-agent\nsupport: gcp-agent");
    expect(read("root/docs/x.md")).toBe("aws-agent");
  });

  test("stops when the original no longer has a renamed path or name", () => {
    put("root/core/a.md", "nothing here");
    const none = { paths: [], textIn: ["core"], text: [] };
    expect(() => applyRenames(at("root"), { ...none, paths: [["core/gone.md", "core/b.md"]] })).toThrow("core/gone.md");
    expect(() => applyRenames(at("root"), { ...none, text: [["aws-agent", "x"]] })).toThrow("aws-agent");
  });
});

describe("replacement files", () => {
  test("adds new files and replaces known originals", () => {
    put("root/core/guide.md", "aws guide");
    put("files/core/guide.md", "gcp guide");
    put("files/core/new.md", "new guide");
    applyFiles(at("root"), at("files"), { "core/guide.md": sha256("aws guide") });
    expect(read("root/core/guide.md")).toBe("gcp guide");
    expect(read("root/core/new.md")).toBe("new guide");
  });

  test("stops and names a file whose original changed", () => {
    put("root/core/guide.md", "aws guide with new advice");
    put("files/core/guide.md", "gcp guide");
    expect(() => applyFiles(at("root"), at("files"), { "core/guide.md": sha256("aws guide") })).toThrow("core/guide.md");
    expect(read("root/core/guide.md")).toBe("aws guide with new advice");
  });

  test("stops when a new file would hide an original it does not know about", () => {
    put("root/core/new.md", "upstream added this");
    put("files/core/new.md", "ours");
    expect(() => applyFiles(at("root"), at("files"), {})).toThrow("core/new.md");
  });

  test("stops when a replaced original was removed", () => {
    put("root/core/other.md", "x");
    put("files/core/guide.md", "gcp guide");
    expect(() => applyFiles(at("root"), at("files"), { "core/guide.md": sha256("aws guide") })).toThrow("core/guide.md");
  });
});

test("a patch that no longer applies stops the build and is named", () => {
  put("root/a.md", "one\ntwo\n");
  git(at("root"), "init", "-q");
  put("patches/a.md.patch", "--- a/a.md\n+++ b/a.md\n@@ -1,2 +1,2 @@\n one\n-two\n+three\n");
  applyPatches(at("root"), at("patches"));
  expect(read("root/a.md")).toBe("one\nthree\n");
  expect(() => applyPatches(at("root"), at("patches"))).toThrow("a.md.patch");
});

describe("leak check", () => {
  test("reports file and line, in prose and in names", () => {
    put("out/a.md", "fine\nUse CloudWatch alarms\n");
    put("out/b.json", '{"x":"aws_s3_bucket"}');
    expect(findLeaks(at("out"), []).leaks.map((l) => `${l.file}:${l.line}`)).toEqual(["a.md:2", "b.json:1"]);
  });

  test("does not flag Google Cloud terms or ordinary words", () => {
    put(
      "out/a.md",
      "Cloud KMS, Secret Manager, a secrets manager, IAM, Cloud Run\nWell-Architected Framework\npython lambda x: x\nSam inspects the laws and flaws\nTAM, SAM and SOM size a market\n",
    );
    expect(findLeaks(at("out"), []).leaks).toEqual([]);
  });

  test("honours the allowlist by line, and by whole file", () => {
    put("out/a.md", "AWS_AIDLC_DEFAULT_SCOPE is set\nUse AWS\n");
    put("out/.claude/tools/t.ts", "bedrock");
    const { leaks, unused } = findLeaks(at("out"), [
      { file: "a.md", text: "AWS_AIDLC_DEFAULT_SCOPE", reason: "engine variable" },
      { file: "**/*.ts", reason: "engine code" },
    ]);
    expect(leaks.map((l) => l.line)).toEqual([2]);
    expect(unused).toEqual([]);
  });

  test("an allowed name does not hide AWS advice on the same line", () => {
    put("out/a.md", "Set AWS_AIDLC_DEFAULT_SCOPE, then open CloudWatch\n");
    const allow = [{ file: "**", text: "AWS_AIDLC_DEFAULT_SCOPE", reason: "engine variable" }];
    expect(findLeaks(at("out"), allow).leaks.length).toBe(1);
  });

  test("reports allowlist entries that match nothing", () => {
    put("out/a.md", "clean");
    const allow = [{ file: "a.md", reason: "old" }];
    expect(findLeaks(at("out"), allow).unused).toEqual(allow);
  });
});

describe("workspace", () => {
  function upstream() {
    put("up/core/agents/aws-agent.md", "aws-agent\n");
    put("up/core/knowledge/g.md", "aws guide\n");
    put("up/core/stage.md", "one\nuse aws\nthree\n");
    git(at("up"), "init", "-q");
    git(at("up"), "add", "-A");
    git(at("up"), "commit", "-qm", "x");
    git(at("up"), "tag", "v1");
    put("layer/renames.json", JSON.stringify({
      paths: [["core/agents/aws-agent.md", "core/agents/gcp-agent.md"]],
      textIn: ["core"],
      text: [["aws-agent", "gcp-agent"]],
    }));
    return { repository: at("up"), tag: "v1", commit: git(at("up"), "rev-parse", "HEAD") };
  }

  test("stops when the tag points at a different commit", () => {
    const pin = upstream();
    expect(() => fetchUpstream({ ...pin, commit: "0".repeat(40) }, at("work"))).toThrow("v1");
  });

  test("edits saved from the workspace rebuild to the same result", () => {
    const pin = upstream();
    prepareWorkspace(pin, at("work"), at("layer"));
    put("work/core/stage.md", "one\nuse gcp\nthree\n");
    put("work/core/knowledge/g.md", "gcp guide\n");
    put("work/core/knowledge/new.md", "new\n");
    expect(() => prepareWorkspace(pin, at("work"), at("layer"))).toThrow("save-layer");
    saveLayer(at("work"), at("layer"));
    expect(existsSync(at("layer/patches/core/stage.md.patch"))).toBe(true);
    expect(read("layer/files/core/knowledge/g.md")).toBe("gcp guide\n");

    rmSync(at("work"), { recursive: true });
    prepareWorkspace(pin, at("work"), at("layer"));
    expect(read("work/core/stage.md")).toBe("one\nuse gcp\nthree\n");
    expect(read("work/core/knowledge/g.md")).toBe("gcp guide\n");
    expect(read("work/core/knowledge/new.md")).toBe("new\n");
    expect(read("work/core/agents/gcp-agent.md")).toBe("gcp-agent\n");
  });

  test("saving with nothing changed leaves the layer as it was", () => {
    const pin = upstream();
    put("layer/files/core/knowledge/new.md", "new\n");
    put("layer/replaces.json", "{}");
    prepareWorkspace(pin, at("work"), at("layer"));
    saveLayer(at("work"), at("layer"));
    expect(read("layer/files/core/knowledge/new.md")).toBe("new\n");
    expect(existsSync(at("layer/patches"))).toBe(false);
  });
});
