---
trigger: always_on
description: AI-DLC standing practices for this workspace
---

<!--
  .agents/rules/aidlc.md: the always-on AI-DLC standing-practice rule (a READ
  instruction, not a copy). The AI-DLC method is authored ONCE at the workspace
  root under aidlc/spaces/<space>/memory/, the single hand-editable source of
  truth, identical on every harness.

  The paths name aidlc/.aidlc-engine/active-memory/, AI-DLC's git-ignored copy of
  the ACTIVE space's memory files, which the engine writes at session start, on a
  space switch, and with each step whose rules it sends; so these rule files are
  the same for every teammate and never change after install. The four phase rules
  beside this file are read when the phase is the topic.

  Edit the METHOD at aidlc/spaces/<space>/memory/*, never here and never in the copy.
-->

This workspace uses the AI-DLC method. Its standing practices are the layered
files listed below (org -> team -> project; strict-additive). Read them before
acting on AI-DLC work, and honour them in casual chat that touches process,
practices, or workflow questions:

- aidlc/.aidlc-engine/active-memory/org.md
- aidlc/.aidlc-engine/active-memory/team.md
- aidlc/.aidlc-engine/active-memory/project.md

If AI-DLC refuses every step here because its safety check did not start, nothing
you retry will get through. Stop and tell the person, in one message: open a
terminal in this folder and
run `bun .agents/tools/aidlc.ts doctor` (after installing Bun from https://bun.sh/install if `bun` is not found),
which names what to fix. Then quit Antigravity fully and open this folder again.
