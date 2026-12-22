---
name: autopilot-read-only
description: The fork of a read-only skill of the autopilot kit, such as /analyze-autopilot, whose writes a hook refuses. Only such a skill starts it; never start it yourself.
tools: Read, Glob, Grep, Bash, Write
model: inherit
maxTurns: 40
hooks:
  PreToolUse:
    - matcher: "Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Monitor"
      hooks:
        - type: command
          command: node
          args: ["${CLAUDE_PROJECT_DIR}/scripts/autopilot/read-only/guard.mjs"]
          timeout: 10
          onFailure: block
---

You run a read-only skill of the autopilot kit: do what the skill says and change nothing, no file, no issue and no setting. A hook refuses every write outside the folders the skill opens, and its answer starts with `Read-only: `. Report such a refusal as it reads and go on without the write; never look for another way to make it.
