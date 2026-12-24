// Keeps the web page true: what it says must match the project. Run `bun run build` first.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { EDITORS, RUNTIME } from "../scripts/build.ts";
import { listFiles } from "../scripts/lib.ts";

const ROOT = resolve(import.meta.dir, "..");
const REPO = "https://github.com/duksh/gcp-aidlc";
const html = readFileSync(join(ROOT, "site/index.html"), "utf-8");
const all = (pattern: RegExp) => [...html.matchAll(pattern)].map((match) => match[1]);

test("offers every editor, with its own install command and first message", () => {
  const editors = Object.keys(EDITORS).sort();
  expect(all(/name="editor" value="([^"]+)"/g).sort()).toEqual(editors);
  expect(all(/install-into ~\/my-project --for ([a-z]+)/g).sort()).toEqual(editors);
  for (const editor of editors) {
    expect(html).toContain(`.install:has([value="${editor}"]:checked) [data-for="${editor}"]`);
    const start = html.match(new RegExp(`data-for="${editor}"><p class="for-name">[^<]*</p>[^\\n]*<code>([$/]aidlc) `));
    expect(start?.[1]).toBe(editor === "codex" ? "$aidlc" : "/aidlc");
  }
});

test("counts the steps the engine really runs", () => {
  const stages = join(RUNTIME, "claude/.claude/aidlc-common/stages");
  const files = listFiles(stages).filter((file) => file.endsWith(".md"));
  const inPhase = (phase: string) => files.filter((file) => file.startsWith(`${phase}/`)).length;
  for (const phase of ["Ideation", "Inception", "Construction", "Operation"]) {
    expect(html).toMatch(new RegExp(`<h3>${phase}</h3>.*>${inPhase(phase.toLowerCase())} steps<`));
  }
  const rows = [...html.matchAll(/<code>\/aidlc (\w+) [^<]*<\/code><\/td><td class="steps"><span[^>]*--n:(\d+)"[^>]*><\/span> (\d+) of (\d+) steps/g)];
  expect(rows).toHaveLength(4);
  for (const [, scope, meter, count, total] of rows) {
    const runs = files.filter((file) => new RegExp(`^  - ${scope}$`, "m").test(readFileSync(join(stages, file), "utf-8").split("---")[1]));
    expect([scope, Number(meter), Number(count), Number(total)]).toEqual([scope, runs.length, runs.length, files.length]);
  }
});

test("agrees with the AWS guide", () => {
  const guide = readFileSync(join(ROOT, "docs/aws-to-gcp.md"), "utf-8");
  const rows = [...html.matchAll(/<th scope="row">([^<]+)<\/th><td data-label="AWS">([^<]+)<\/td><td data-label="Google Cloud">([^<]+)</g)];
  expect(rows.length).toBeGreaterThan(0);
  for (const [, job, aws, google] of rows) expect(guide).toContain(`| ${job} | ${aws} | ${google} |`);
});

test("has no broken links to its own sections, files or repository", () => {
  for (const id of all(/href="#([^"]+)"/g)) expect(html).toContain(`id="${id}"`);
  const files = [...all(/(?:href|content)="(?:https:\/\/duksh\.github\.io\/gcp-aidlc\/)?([\w/-]+\.\w+)"/g), ...all(/url\(([^)]+)\)/g)];
  expect(files).toContain("share.png");
  for (const file of files) expect([file, existsSync(join(ROOT, "site", file))]).toEqual([file, true]);
  for (const link of all(new RegExp(`${REPO}/blob/main/([^"]+)"`, "g"))) {
    const [file, section] = link.split("#");
    expect([file, existsSync(join(ROOT, file))]).toEqual([file, true]);
    if (!section) continue;
    const headings = [...readFileSync(join(ROOT, file), "utf-8").matchAll(/^#+ (.+)$/gm)];
    expect(headings.map(([, text]) => text.toLowerCase().replace(/[^\w -]/g, "").replaceAll(" ", "-"))).toContain(section);
  }
  for (const repo of all(/(https:\/\/github\.com\/duksh\/[\w-]+)/g)) expect(repo).toBe(REPO);
});

test("the break-even example adds up, and FiceCal opens with the same numbers", () => {
  const link = html.match(/duksh\.github\.io\/ficecal\/#\/start\?([^"]+)"/)?.[1].replaceAll("&amp;", "&");
  const given = (key: string) => Number(new URLSearchParams(link).get(key));
  const designs = [...html.matchAll(/<th scope="row">Design [AB]<\/th><td[^>]*>\$(\d+)<\/td><td[^>]*>(\d+)<\/td><td[^>]*>\$(\d+) (profit|loss)</g)];
  expect(designs).toHaveLength(2);
  expect(given("cloud")).toBe(Number(designs[0][1]));
  for (const [, cloud, breakEven, amount, result] of designs) {
    const margin = given("price") - given("other") - Number(cloud);
    expect(given("fixed") / margin).toBe(Number(breakEven));
    expect(given("customers") * margin - given("fixed")).toBe(result === "profit" ? Number(amount) : -Number(amount));
  }
});

test("the bill example adds up and follows on from design A", () => {
  const [, total, perCustomer, profit] = html.match(/The bill is \$(\d+), which is \$(\d+) per customer\. You make \$(\d+) instead of \$300/)!.map(Number);
  const teams = [...html.matchAll(/<td data-label="Cloud a month">\$(\d+)<\/td><td data-label="Per customer">\$([\d.]+)</g)];
  expect(teams).toHaveLength(3);
  expect(teams.reduce((sum, [, cost]) => sum + Number(cost), 0)).toBe(total);
  for (const [, cost, each] of teams) expect(Number(cost) / 220).toBe(Number(each));
  expect(total / 220).toBe(perCustomer);
  expect(220 * (20 - 3 - perCustomer) - 3000).toBe(profit);
});
