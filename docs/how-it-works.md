# How it works

Think of a printed map with a transparent sheet on top. The map is the original AI-DLC. The sheet has
only our Google Cloud markings. When a new map is printed, you keep your sheet.

```mermaid
flowchart LR
  U["Original<br/>one exact version"] --> W["Workspace<br/>.work/upstream"]
  L["layer/<br/>our changes"] --> W
  W --> B["Package"]
  B --> K{"AWS words<br/>left over?"}
  K -- "no" --> R["build/runtime"]
  K -- "yes" --> X["Stop and list them"]
  R --> P["Your project"]
```

If you know Kubernetes, this is Kustomize's idea: a base plus an overlay.

## What is in `layer/`

| Path | What it does | Example |
| --- | --- | --- |
| `renames.json` | Moves files and renames the platform agent everywhere | `aws-platform` becomes `gcp-platform` |
| `files/` | Whole guides we wrote or rewrote | `gke-patterns.md` |
| `patches/` | Small edits to steps, agents and settings | The sign-in check before a deployment |
| `replaces.json` | A fingerprint of each original guide we rewrote | Shows when the original has changed |
| `leak-allow.json` | AWS words that may stay, each with a reason | The setting `AWS_AIDLC_DEFAULT_SCOPE` |

## Edit a guide

**1. Open the workspace.**

```bash
bun run edit
```

**2. Change files** under `.work/upstream/core`, which every editor shares, or
`.work/upstream/harness/<editor>`, which holds what one editor needs. The guides are in
`.work/upstream/core/knowledge`.

**3. Save your changes back to `layer/`, then build and test.**

```bash
bun run save-layer
```

```bash
bun run build
```

```bash
bun run test
```

**4. Update your project.** Run `bun run install-into` for it again.

The build refuses to overwrite edits you have not saved. To throw them away on purpose, run
`bun run edit --discard`.

## Move to a newer original

**1. Find the commit of the new version.**

```bash
git ls-remote --tags https://github.com/awslabs/aidlc-workflows.git
```

If the version appears twice, use the line that ends in `^{}`.

**2. Put the tag and the commit in `upstream.json`, then run `bun run build`.** The commit is there
because a tag can be moved to different code, and a commit cannot.

**3. Fix what the build names.**

| Message | What to do |
| --- | --- |
| `the original changed since our version was written` | Compare the new original with our file. Copy over any useful new advice, then put the new file's SHA-256 in `layer/replaces.json`. |
| `Patch ... no longer fits the original` | Delete that patch, run `bun run edit`, make the change again and save it. |
| `still talk about AWS` | The original has new AWS text. Edit it and save. |

## What the leak check can and cannot do

It finds AWS **words**. It cannot tell whether Google Cloud advice is right. That still needs a person
who reads the guide and checks it against Google's documentation.
