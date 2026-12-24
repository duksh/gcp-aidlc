---
name: aidlc-scope
description: >
  Set or change the AI-DLC workflow scope. A Google Antigravity shortcut for
  `/aidlc --scope <name>`.
disable-model-invocation: true
---

# AI-DLC scope

`<typed words>` below is everything the person typed after `/aidlc-scope`: read it from their message.

Set the scope through the same deterministic forwarding loop as `/aidlc`.
The first argument is the scope name; pass every argument through verbatim
after the baked-in `--scope` flag.

1. If `<typed words>` is empty, print
   `Usage: /aidlc-scope <scope> [description | --depth <level> | --test-strategy <level>]`
   and stop. A missing scope must never degrade into a bare `next`.

2. Run:

   ```bash
   {{INVOKE}} engine orchestrate next --scope <typed words>
   ```

3. Act on the directive exactly as the `aidlc` skill's forwarding loop
   describes. On an active workflow, the engine names the scope-change command
   and the loop continues after it runs. On a fresh workspace, it names the
   normal workflow creation command. Stop only when the directive or a human gate
   says to stop.

The engine owns scope validation and all state changes. Do not edit the state
file directly.
