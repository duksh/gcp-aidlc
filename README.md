# AI-DLC for Google Cloud

**[See the web page](https://duksh.github.io/gcp-aidlc/)**

AI-DLC (AI-Driven Development Life Cycle) turns an AI coding assistant into an organised team. You
describe an idea, and it walks through planning, design, building, deployment and operation, and
stops for your approval along the way.

The [original](https://github.com/awslabs/aidlc-workflows) assumes you build on AWS. This edition
gives you the same workflow for **Google Cloud**, using **Terraform**, with extra guides on **GKE**,
**FinOps** and **data engineering**. It runs in **Google Antigravity, Claude Code, Codex, GitHub Copilot,
Cursor (now called Grok Build) and opencode**.

```mermaid
flowchart LR
  I["Your idea"] --> P["Ideation<br/>Is it worth doing?"]
  P --> S["Inception<br/>What exactly?"]
  S --> C["Construction<br/>Design, Terraform, code, tests"]
  C --> O["Operation<br/>Deploy, observe, improve"]
  O -. "what you learned" .-> P
```

You approve the work at each step before the next one starts.

## Install

You need one of those editors, [Git](https://git-scm.com/) and [Bun](https://bun.sh/) 1.4.4 or newer. To
deploy, you also need a Google Cloud project with billing turned on, the
[gcloud CLI](https://cloud.google.com/sdk/docs/install) and
[Terraform](https://developer.hashicorp.com/terraform/install).

**1. Get this repository and build it.** The first build downloads the original.

```bash
git clone https://github.com/duksh/gcp-aidlc.git
cd gcp-aidlc
bun run build
```

**2. Add it to your project.** The project must be a Git repository. Your own files and settings are kept.

```bash
bun run install-into ~/my-project --for claude
```

Replace `claude` with your editor's name:

| Editor | Name after `--for` | Start AI-DLC with |
| --- | --- | --- |
| Google Antigravity | `antigravity` | `/aidlc` |
| Claude Code | `claude` | `/aidlc` |
| Codex | `codex` | `$aidlc` |
| GitHub Copilot | `copilot` | `/aidlc` |
| Cursor (now called Grok Build) | `cursor` | `/aidlc` |
| opencode | `opencode` | `/aidlc` |

**3. Open the project in your editor and say yes when it asks to trust the folder or its hooks.** The
approvals do not work without this. [Choose your editor](docs/editors.md) shows the exact step.

**4. Check it.** Type this in your editor (`$aidlc --doctor` in Codex):

```text
/aidlc --doctor
```

`0 problems` is what you want. A few warnings are normal at this point: AI-DLC has not run yet, and its new
files are not in Git. Commit them so your team gets the same setup.

## Your first run

Start small. In your editor, type (Codex uses `$aidlc` here and below):

```text
/aidlc infra Create a Cloud Storage bucket for monthly reports, with Terraform
```

`infra` runs 15 of the 33 steps, the ones that matter for infrastructure. Along the way you answer
questions, read a design with its reasons, and see the Terraform plan before anything is created.

| You want to | Type |
| --- | --- |
| Build a new application | `/aidlc Build a URL shortener on Cloud Run` |
| Do infrastructure only | `/aidlc infra Create a GKE Autopilot cluster for staging` |
| Try an idea quickly | `/aidlc poc Load a CSV from Cloud Storage into BigQuery` |
| See where the work stands | `/aidlc --status` |

> [!IMPORTANT]
> Creating cloud resources costs money, and AI makes mistakes. Read each plan before you approve it,
> use a test project, and set a [budget alert](https://cloud.google.com/billing/docs/how-to/budgets)
> first. A budget alert emails you. It does not stop the spending.

## What is different from the original

| Part | This edition |
| --- | --- |
| Platform agent | A Google Cloud architect leads infrastructure design and environment provisioning |
| Infrastructure code | Terraform |
| Guides | Google Cloud Well-Architected Framework, Terraform, FinOps, GKE, data engineering, security, observability, delivery |
| Before deploying | Checks your `gcloud` account, project and Terraform credentials |
| Optional MCP servers | Google's `gcloud` and observability servers |
| Before creating resources | Shows the Terraform plan and asks. The original asks after creating them |
| Engine and other approvals | Unchanged |

Coming from AWS, or learning both? See [AWS to Google Cloud](docs/aws-to-gcp.md).

### Optional: let the assistant query Google Cloud

```bash
bun run install-into ~/my-project --for claude --with-mcp
```

This adds Google's `gcloud` and observability MCP servers, plus Context7 for library documentation. It works
for Claude Code and Google Antigravity. For the others, [add the servers by hand](docs/editors.md#optional-let-the-assistant-query-google-cloud).
The `gcloud` server can do **anything your signed-in account can do**, including deleting resources.
Use an account with few permissions, or
[impersonate a limited service account](https://cloud.google.com/docs/authentication/use-service-account-impersonation).

## Will it pay for itself?

AI-DLC helps you decide **what to build**. [FiceCal](https://duksh.github.io/ficecal/), a free calculator from
the same maker, helps you see **whether it makes money**:

- **Before you build:** how many customers cover the cost of this design?
- **After the first bill:** what does each team cost per customer, and which costs have no owner? The
  [FinOps guide](layer/files/core/knowledge/aidlc-gcp-platform-agent/cost-optimization-patterns.md#cost-by-owner-for-focus-tools)
  has the BigQuery query for this.

## Change it

This repository holds only what differs from the original.
[How it works](docs/how-it-works.md) shows how to edit a guide and how to move to a newer original.

The [web page](site/index.html) follows [DESIGN.md](DESIGN.md). It publishes itself when the tests pass on `main`.

## Limits

- The original also supports Kiro. This edition does not: it has Google Antigravity instead.
- Antigravity support is new and ours, not the original's. Our tests imitate Antigravity: nobody has checked
  it in a real session yet. Try it on a test project first, and see
  [what to watch](docs/editors.md#google-antigravity).
- The approval checks catch mistakes and shortcuts. Like the original's, they do not stop an AI that disguises
  a command. Keep the real lock in Google Cloud: use an account that cannot do more than the project needs.
- The AI follows written guidance. It can still be wrong, and Google Cloud changes often.
- If you also have the original's `aidlc` command installed, do not run it in a project that uses this
  edition: it can put the AWS files back.

## Licence

[MIT-0](LICENSE), the same as the original. This is an independent project, not endorsed by Google or
Amazon. See [NOTICE](NOTICE).
