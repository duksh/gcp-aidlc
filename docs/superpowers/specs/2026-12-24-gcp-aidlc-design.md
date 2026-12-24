# GCP edition of AI-DLC: design

Status: approach and design approved in conversation on 2026-12-24.

## Intent

[awslabs/aidlc-workflows](https://github.com/awslabs/aidlc-workflows) takes an idea through 33
approved steps, from intent to operation, inside an AI coding tool. Its engine is cloud-neutral,
but its infrastructure steps, its platform agent and its reference guides assume AWS. This project
gives the same workflow to someone who builds on Google Cloud, with extra depth on GKE, FinOps and
data engineering.

## Goals

- `/aidlc` in Claude Code designs, builds, deploys and operates on Google Cloud, using Terraform.
- Small enough to read: this repo holds only what differs from the original.
- A newer original is adopted by changing one pinned version and fixing what the build names.
- The build fails if AWS instructions are left in what a user installs.

## Non-goals

- Changing the engine, the 33 steps, the approval gates or the profiles.
- Harnesses other than Claude Code. The original has no Gemini CLI support; adding it is separate work.
- Translating the original's own documentation site or its contributor tooling.
- A one-command installer binary. Install is from a clone, with Bun.

## Anti-goals

- A rename without substance: Google Cloud names pasted over AWS advice. Services differ in how they
  behave, and the guidance has to be correct for Google Cloud.
- Silently putting AWS content back, for example through the engine's updater.

## Approaches considered

| Approach | Trade-off | Decision |
| --- | --- | --- |
| Plugin for the original | Official and small, but plugins can only add. The AWS agent would still lead infrastructure design and environment provisioning. | Rejected |
| Full fork | Total control, but about 2,500 files to carry, and every update is a large merge. | Rejected |
| GCP layer over a pinned original | Small and reviewable. Needs a build step, and an update can conflict with the layer. | **Chosen** |

## How it works

1. `upstream.json` pins the original by tag and commit.
2. The build downloads that commit, checks its hash, and applies `layer/`:
   - **renames**: the platform agent and its folder, plus the names that refer to it;
   - **patches**: small edits to steps, agents, rules and settings;
   - **files**: complete replacements for reference guides, and new guides.
3. The original's own packager builds the Claude Code edition from the result.
4. A leak check reads the built edition and fails on AWS terms that are not on a short,
   explained allowlist.
5. Install runs the engine's own `config --from`, which keeps the project's existing files.

A replaced file records the hash of the original it replaces. When a newer original changes that
file, the build stops and names it, so new upstream advice is never dropped unnoticed.

## Decisions

- Pinned to `v2.12.0`, the latest stable release, rather than `main`.
- Terraform is the only infrastructure language in the guidance, with the `hashicorp/google` provider.
- MCP servers: Google's `gcloud-mcp` and `observability-mcp` replace the four AWS servers. They stay
  off until the user turns them on, as in the original.
- The updater points at this repo, so `aidlc update` cannot fetch the AWS edition.
- The engine's `AWS_AIDLC_DEFAULT_SCOPE` variable keeps its name. It selects a workflow profile and
  has nothing to do with AWS accounts; renaming it would mean changing the engine.
- The engine's Amazon Bedrock model settings stay in the code, unused. They choose where the AI model
  runs, not what gets built.
- Licence: MIT-0, the same as the original.

## Left to the builder

Function boundaries in the build script, the wording of guides, and which small edits are patches.
