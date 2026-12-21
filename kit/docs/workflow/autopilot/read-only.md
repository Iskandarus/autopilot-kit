# The read-only guard

`scripts/autopilot/read-only/guard.mjs` is the PreToolUse hook that keeps a read-only skill from writing. `/analyze-autopilot` forks into the kit's agent `.claude/agents/autopilot-read-only.md`, and the guard is declared in that agent's frontmatter, so it holds while the skill runs and ends with it. The agent file is the one file of `.claude/agents/` the kit ships; every other one belongs to the project, and the kit refuses a tag that ships one.

## Why a fork into an agent

The hook of an inline skill stays registered for the rest of the session, so every edit after one analysis would be refused. A forked skill's own hooks are cleared when the fork starts, so they never run. A fork that names an agent runs the hooks of the agent file and drops them when the fork ends. That is what Claude Code 2.1.353 did in the trial of 2026-12-21; a later version that ends an inline skill's hook with the skill makes the agent file unnecessary.

## Wiring

- Exec form: `command: node`, `args: ["${CLAUDE_PROJECT_DIR}/scripts/autopilot/read-only/guard.mjs"]`, a timeout of 10 seconds and `onFailure: block`. With no shell there is no quoting, and a `cd` of the session does not move the path.
- The matcher covers `Write`, `Edit`, `MultiEdit`, `NotebookEdit`, `Bash`, `PowerShell` and `Monitor`; every other tool passes.
- Open folders are repeated `--allow <folder>` arguments, read from the root of the worktree that holds the hook's `cwd` (the nearest folder up with `.git`), else from `CLAUDE_PROJECT_DIR`. `/analyze-autopilot` opens none.
- A denial is exit 0 with `permissionDecision: "deny"` and a reason that starts with `Read-only: `. A pass prints nothing: answering `allow` would skip the permission check.

## What it refuses

- A file tool whose target, with links resolved and `..` read both ways, lies outside the open folders. On Windows a path is compared without case and the Git Bash form `/d/...` is read as `D:\...`.
- In a shell command: a redirect outside the open folders except to `/dev/null`, `/dev/stdout`, `/dev/stderr`, a descriptor, PowerShell's `$null` and cmd's `nul`; the file commands, packing and unpacking, in-place editors and downloaders that write outside them; inline interpreters, and an interpreter or a shell fed its program by a pipe or a heredoc; formatters and fixers unless they only check; generators; dependency changes; every git command but the reads and the listing forms, and `--output`; the PowerShell and cmd writers, `Invoke-Expression`, `Start-Process` and the `[IO.File]::` writers.
- A command it cannot read: an unclosed quote or substitution, a program named by a variable, the code of `bash -c`, `eval`, `cmd /c` or `pwsh -Command` held in a variable. A target named by a variable counts as outside.

A false denial costs the model one retry; a false pass costs the property, so whatever the guard cannot read is refused. A program it reads and does not know passes: the table lists writers, not readers.

## Limits

The guard guards against mistakes; it is not a sandbox. It does not look into:

- script files a command runs (`bash x.sh`, `node x.mjs`, `npm run`, a Makefile), nor the code of awk or sed programs (`awk '{print > "f"}'`, sed's `w` command);
- aliases and shell functions defined before the session, and the configuration a program reads (a git alias in `.gitconfig`, an external diff, `curl -K`);
- the subagents a skill starts and their tools, and MCP tools;
- unknown programs that write, and programs that write besides what they are for (a test run that leaves a build folder, a cache);
- links matched by a glob inside an open folder.

It follows a literal `cd` only where the next command is sure to run in that folder: after `&&`, or after `;` when the folder exists. A `cd` inside a condition, a loop, a pipeline or after `||` leaves the folder unknown, and a relative target then counts as outside.
