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

- A file tool whose target, with links resolved and `..` read both ways, lies outside the open folders. On Windows a path is compared without case, the Git Bash form `/d/...` is read as `D:\...`, and a path relative to the current folder of a drive, such as `C:kit\a`, counts as outside.
- In a shell command: a redirect outside the open folders except to `/dev/null`, `/dev/stdout`, `/dev/stderr`, a descriptor, PowerShell's `$null` and cmd's `nul`; the file commands, packing and unpacking, in-place editors and downloaders that write outside them; editors (`ex`, `vi`, `vim`, `ed`, `emacs`) unless they only print their version or help; inline interpreters, and an interpreter or a shell fed its program by a pipe or a heredoc, through a group, a subshell or `bash -c` between, but not into the body of a loop or an `if` (see the known limit below); formatters and fixers unless they only check; generators and builds (`flutter build`, `npm pack`); dependency and state changes (`terraform apply`); every git command but the reads and the listing forms, `--output`, and `fetch` or `ls-remote` with `--upload-pack`, `--exec` or `-u`; the PowerShell and cmd writers, `Invoke-Expression`, `Start-Process`, the `[IO.File]::` and `New-Object` stream writers and the cmdlets that install modules.
- A wrapper or a launcher is taken apart and its command judged in its place: `timeout`, `nohup`, `env`, `xargs`, `sudo`, `setsid`, `watch`, `flock` (whose lock file is a write), `trap`, `coproc`, `wsl`, `bash -c`, `eval`, `cmd` with `/c`, `/k` or `/r`, found as cmd finds them in joined switches such as `/s/c` and after any text such as `S:/c`, and in the Git Bash form `//c`; `pwsh`, whose parameters are read by the shortest prefix that names them; and `powershell`, read as Windows PowerShell 5.1 reads it, where the first dash word it does not know starts the command, `-i` is `-InputFormat` with a value, `-WorkingDirectory` does not move the folder and its launcher takes `-Version` or `-PSConsoleFile` with a value only as the first word. Where Windows PowerShell and pwsh differ, `powershell` is judged in every reading, as either program, with and without that first parameter.
- A command it cannot read: an unclosed quote or substitution, a program named by a variable, the code of `bash -c`, `eval`, `cmd /c` or `pwsh -Command` held in a variable, a `cmd` switch or a `powershell` or `pwsh` parameter held in a variable (and a variable where their parameters end, as in `pwsh $X Remove-Item kit/a`), a `pwsh` parameter it cannot name or tell apart from another, which holds for `powershell` too since it is also judged as pwsh, and a `cmd` switch word with a doubled or trailing `/`. A target named by a variable counts as outside.

A false denial costs the model one retry; a false pass costs the property, so whatever the guard cannot read is refused. A program it reads and does not know passes: the table lists writers, not readers.

## Limits

The guard guards against mistakes; it is not a sandbox. It does not look into:

- script files a command runs (`bash x.sh`, `node x.mjs`, `npm run`, a Makefile), nor the code of awk or sed programs (`awk '{print > "f"}'`, sed's `w` command);
- aliases and shell functions defined before the session, and the configuration a program reads (a git alias in `.gitconfig`, an external diff, `curl -K`);
- the subagents a skill starts and their tools, and MCP tools;
- unknown programs that write, and programs that write besides what they are for (a test run that leaves a build folder, a cache);
- links matched by a glob inside an open folder.

Known limit: a link made earlier in the same command is not seen. In `ln -s ../kit .scratch/k && echo x > .scratch/k/a` both writes land in `.scratch/` as the disk stands when the guard reads the command, so the call passes and the second write lands in `kit/`.

Known limit: a pipe, a heredoc or a here-string into a loop or an `if` does not reach the commands of its body, so in `cat x | while true; do python; done` or `while true; do python; done <<< x` an interpreter there that reads its program from it passes.

Known limit: `tsc` without `--noEmit` is refused even when `tsconfig.json` sets `noEmit`, since the guard does not read the configuration a program reads.

Known limit: the files gawk writes for `--profile`, `--pretty-print` and `--dump-variables` (`awkprof.out`, `awkvars.out` by default) are not refused.

Known limit: the parameters only one launcher knows (Windows PowerShell 5.1 takes `-Token`, `-UtcTimestamp` and `-v2SocketServerMode`; pwsh has no `-ImportSystemModules`) are refused as unreadable, since `powershell` is also judged as pwsh: a rare false denial, of Windows PowerShell 5.1 itself too.

Known limit: a program a variable before the command tells git to run, such as `GIT_SSH_COMMAND` or `GIT_EXTERNAL_DIFF`, is not read.

Known limit: a `CDPATH` set by the shell's own profile rather than in the command or the environment the guard sees is not known, so a `cd` it moves is followed to the folder it names.

It follows a literal `cd`, `pushd` or `Set-Location` only where the next command is sure to run in that folder: after `&&`, or after `;` when the folder exists. A `cd` inside a condition, a loop, a pipeline or after `||` leaves the folder unknown, and a relative target then counts as outside. So does a folder change it does not follow: a `cd` behind `builtin`, `command`, `time` or `exec`, a quoted or escaped `cd`, `eval` of a `cd`, a script run in the same shell (`source`, `.`, cmd's `call`), and a `cd` that `CDPATH` may move when the command or the environment sets it. A chain or a group sent to the background with `&` leaves the folder as it was before it. A command that `sudo -D`, `env -C`, `wsl --cd` or `pwsh -WorkingDirectory` runs is judged in that folder; one `powershell -WorkingDirectory` runs is judged both there and where it starts, since Windows PowerShell 5.1 takes the parameter without moving.
