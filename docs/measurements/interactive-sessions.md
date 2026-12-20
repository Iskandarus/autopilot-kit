# Sessions of a host of runs: what was measured

Measured with the Node relay the kit shipped until v15 and with probes beside it, on Claude Code 2.1.310 to 2.1.318 and Windows 11. The text keeps the name "relay" where it names that program; what a host has to do is in the host document of the kit, `kit/docs/workflow/autopilot/host.md`.

## The wait ceiling of `claude -p`

In headless mode `claude -p` stops the background tasks still running `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` after the Lead's last turn, 600000 (10 minutes) by default, ends the session with `terminal_reason: completed` and writes to stderr `Background tasks still running <duration> after the last turn (<tasks>); stopping them. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely.` Of eight relay sessions, six ended exactly 10 minutes after the Lead's last message and 14 agents were killed that way. An earlier spike with a 25 second agent, under that window, had hidden it.

The relay set `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0` in the environment of every session it starts, whatever its own environment holds; the value 0 disables the ceiling, so a session lives as long as its agents work and the Lead ends its turn while agents run exactly as in the editor chat. The variable is not documented by Claude Code, so it is checked again after every Claude Code update.

### The measurement

Claude Code 2.1.310, measured on 2026-10-25. A session started as the relay starts one, with one background agent that works 15 minutes in three Bash calls of 5 minutes, and a control with the ceiling at one minute and an agent of 3 minutes:

| Ceiling | Agent | Ended after | Minutes after the waiting turn | Exit | Longest gap between stdout lines | Closing line | Stopping line on stderr |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 15 minutes | 15.8 | 15.4 | 0 | 5 | yes | no |
| 60000 (control) | 3 minutes | 1.5 | 1.0 | 0 | 0.9 | no | yes |

While the agent works, its own messages and the `task_progress` and `task_notification` events of its tool calls reach the session's stream, so the silence watch sees a working agent; the longest gap, 5 minutes, is one Bash call of the agent. The run also showed that one finished agent wakes the Lead twice, with its hand-back and with its task notification, which is why the closing line is read from the last result that carries one.

A spike measured whether the relay could run a session as an interactive Claude Code session with Remote Control, in a window of its own, so the owner can follow it and type into it from the Claude app. Claude Code 2.1.310, Windows 11 build 26300, Windows Terminal 1.24, measured on 2026-10-26. The parts that need the phone were measured the same day in the owner's sitting at the machine.

### The window

The window is opened from Node as `cmd /d /v:on /s /c "start "<title>" /WAIT claude --remote-control "<name>" --session-id <uuid> --permission-mode auto --settings <file> "<prompt>" & exit !errorlevel!"`, the `cmd` itself hidden, in the worktree, with every `AUTOPILOT_*`, `CLAUDE_CODE_*`, `CLAUDECODE`, `CLAUDE_PID` and `CLAUDE_EFFORT` variable removed from the environment, so the session neither acts as the autopilot nor reaches the service, and runs with no wait ceiling set. The hidden `cmd` is the root of the tree, waits for `claude` and exits with its code. A prompt passes `cmd` only without `" % ^ & | < > !` and line breaks, so a longer one goes into a file under `.scratch/spike/` and the prompt on the command line says to read it. Node's `detached` opens no window (the child gets no console), and `conhost.exe <command>` started from Node exits 0 at once with no window.

### The window and Remote Control (TC-relay-remote-control-spike-01)

`claude --remote-control [name]` exists in 2.1.310 (with `--remote-control-session-name-prefix`), and the owner's settings already hold `remoteControlAtStartup: true`. With no default terminal chosen (no `HKCU\Console\%%Startup` key, "Let Windows decide"), `start` hands the console to Windows Terminal: a new `WindowsTerminal.exe`, whose parent is a system service and not the tree, shows the window. The tree is `cmd` (with its own `conhost`), `claude` 0.9 seconds after the start, its `conhost`, and the owner's user-level MCP servers with a `conhost` each.

No sign-in and no folder trust question appeared. With the kit's settings file as it was, the window stops at "New MCP server found in this project: roadmap" (from `.mcp.json`) before anything is written: no transcript file exists while the question waits. The measured sessions therefore ran with a copy of the settings that adds `disabledMcpjsonServers: ["roadmap"]`, and then nothing is asked; `enabledMcpjsonServers` answers the question the other way.

With the question out of the way, the transcript appears at once, Remote Control writes a `system` entry with `subtype: bridge_status` ("/remote-control is active", with the session's claude.ai URL) 0.8 to 1.1 seconds after the prompt entry, with a `bridge-session` entry beside it, and the session answered READY 7.8 to 8.5 seconds after the start in five runs. The tab is titled `claude` at first and then by the session's generated title with a spinner glyph (for example "Prompt-agent-15 spike"); neither the `start` title nor the Remote Control name shows in it.

The owner's sitting ran the first session with the kit's settings file itself. The only dialog was the MCP question for `roadmap`, answered as the step instructed (the choice was not recorded), and no `roadmap` tool reached the session; there was no sign-in and no trust question. The prompt entry was written 13.9 seconds after the start, once the question was answered, `bridge_status` 1.0 second later, and READY came 18.0 seconds after the start.

The Claude app on the phone listed the session as `example-project spike 1`, the name given to `--remote-control`. It was already listed when the owner first looked, during the first step, so the seconds until it is listed were not measured; the bound is 147.7 seconds after the start (130 after READY), when that step ended.

A message sent from the app ("reply PONG") was answered 3.6 seconds after its entry, and the window showed the message and the answer; one typed in the window ("reply PING") was answered in 3.4 seconds, and the app showed both. The prompt given on the command line is recorded like one typed in the window. The two sides differ in their entries:

| Typed | Entries |
| --- | --- |
| In the app | `queue-operation` with `operation: enqueue` and the text as `content`, `dequeue` 23 ms later, then `type: user` with `promptSource: queued` and `queueSkipSlashCommands: true` |
| In the window | `type: user` with `promptSource: typed`, no `queue-operation` |

Both carry `message.content` as a string, `origin.kind: human`, `turnOrigin: human` and `entrypoint: cli`. The first message after the start is followed by an `attachment` of `type: remote_session_change` from either side (after the phone message here, after a typed one in the Esc step below), so it does not tell the side. Not measured: a message typed in the window while a turn runs, which may be queued as well.

### A 15-minute agent (TC-relay-remote-control-spike-02)

An agent prompt of one background agent that works 15 minutes, with no `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS`: the Lead ended its turn with "waiting" 18.7 seconds after the prompt, the agent's hand-back woke it 15.2 minutes later, and the closing line followed 3 seconds after that, 938 seconds after the start. An interactive session has no 10-minute ceiling.

While the agent works nothing is written to the main transcript: its longest gap, 914 seconds, is the whole run of the agent, while the agent's own `subagents/agent-*.jsonl` never went quiet for more than 302 seconds (one 5-minute Bash call). A silence watch on the main transcript alone would cut every working session; it has to read the agent transcripts as well.

The entries, in the order they came (each also carries `parentUuid`, `uuid`, `timestamp`, `sessionId`, `cwd`, `version`, `gitBranch` and `entrypoint: cli`):

| What | Entry |
| --- | --- |
| The prompt | `type: user`, `message.content` a string, `origin.kind: human`, `promptSource: typed` |
| The Lead's text | `type: assistant`, `message.content[]` with `type: text`; `message.stop_reason` is `tool_use` when a tool call follows and `end_turn` at the end of a turn |
| A tool call | `type: assistant` with a `tool_use` block (`name`, `input`), then `type: user` with a `tool_result` block of the same `tool_use_id` |
| An agent's start | a `tool_use` block named `Agent` (`description`, `subagent_type`, `prompt`), then its `tool_result` with `toolUseResult.status: async_launched`, `isAsync: true`, `agentId` and `outputFile` |
| The end of a turn | `type: system`, `subtype: stop_hook_summary`, then `subtype: turn_duration` with `durationMs`, `messageCount` and `pendingBackgroundAgentCount` (1 at both turns of this run) |
| The agent's hand-back | `queue-operation` entries (`operation: enqueue`, then `dequeue`), then `type: user` with `isMeta: true`, `origin.kind: peer`, `origin.handback: true`, `promptSource: system`, its text starting `<agent-message from="<agent id>">` |
| The closing line | the last line of the Lead's `type: assistant` text with `stop_reason: end_turn`, then the two end-of-turn entries |
| The agent's notification | after the closing turn, `type: user` with `origin.kind: task-notification`, `queueTranscriptOnly: true`, its text starting `<task-notification>`; no further turn had started when the probe ended the session 6 seconds later |

Entries such as `mode`, `permission-mode`, `last-prompt`, `ai-title`, `bridge-session`, `api-request` and `cost-state` carry no `timestamp`, so times are read from the others.

### Ending a session (TC-relay-remote-control-spike-03)

After the closing line the probe runs `taskkill /pid <cmd pid> /T /F` on the hidden `cmd` it spawned. It took 354 to 507 ms for trees of 8 processes, and 394 ms for a tree of 13 caught in the middle of a foreground Bash call (`cmd`, two `conhost`, `claude`, two MCP servers with a `conhost` each, three `bash`, the `conhost` of the shell and its `node`). Afterwards no `claude` with the session id was left, the window was gone and the `WindowsTerminal.exe` born for it had exited; in the run with the Bash call each of the 13 pids was checked with its creation time, and none was alive. The `cmd` exits with code 1.

Windows reuses process ids, so a process is never ended by its id alone. The probe recorded the hidden `cmd`'s creation time right after the spawn and kept every process it had seen as id and creation time. Just before each kill it took a fresh snapshot and ended with one `taskkill /F /pid ...` only the root and its descendants (a child counts only when it was born after its parent) whose id and creation time still matched, recording any id that was gone or now belonged to another process instead of ending it. A ping run through these checks on a loaded machine (READY after 19.7 seconds) ended all 8 processes of the tree in one `taskkill` of 1.6 seconds, skipped none, and left no survivor, no `claude` with the session id and no window. The exit time the probe recorded is when Node handled the exit, which can lag the kill by the length of one synchronous snapshot.

A left-over session is identified by its `claude.exe` process: its command line holds `--remote-control "<name>"` and `--session-id <uuid>`, and the relay knows the id it started. The window is not a usable key: its title is the generated one, and it belongs to a `WindowsTerminal.exe` outside the tree, which closes the tab by itself once the `claude` in it is gone. A left-over is ended with `taskkill /pid <claude pid> /T /F`.

### Plan limits (TC-relay-remote-control-spike-04)

The status line runs in an interactive session, and with the owner's status line command (a script of the owner's) it rewrites `~/.claude/autopilot-limits.json`. A session whose status line logged its input ran it 2.7 seconds after the start with no `rate_limits` yet, and 7.2 seconds after the start, after the first answer, with `rate_limits.five_hour` and `seven_day` (`used_percentage`, `resets_at`); then not once in the next 65 idle seconds. The status line follows the session's messages, not a clock, so a session that waits writes nothing, and the file is written by the other sessions on the machine too (14 writes during the 15-minute run). Not measured: whether an agent's messages feed the Lead's status line while the Lead waits.

No plan limit was hit during the spike. The entry of one, from an earlier `claude -p` transcript under `~/.claude/projects` (2.1.295, `entrypoint: sdk-cli`): `type: assistant` with `message.model: <synthetic>`, `message.content` one text "You've hit your session limit - resets <time> (<zone>)", `isApiErrorMessage: true`, `error: rate_limit`, `apiErrorStatus: 429`, `apiError: usage_limit_reached`, and `apiErrorParams.rate_limit_info` and `quotaLimits` with `status: rejected`, `resetsAt` (epoch seconds) and `rateLimitType: five_hour`. Other API errors have the same form with another `error`: `authentication_failed`, `server_error`, `model_not_found`, `oauth_org_not_allowed`.

### Ends by the owner and by something else (TC-relay-remote-control-spike-05, -06)

Each kill is a `taskkill /F` of one process from the probe, 11 to 12 seconds after the start and 3 to 4 seconds after READY, with the session idle:

| End | Exit code of `claude` | Exit after the kill | Window | After the last turn in the transcript |
| --- | --- | --- | --- | --- |
| `taskkill /F` of `claude` (stands for a crash) | 1 | 0.4 s | closed, Windows Terminal exited | nothing |
| `taskkill /T /F` of the tree | 1 | within the taskkill (0.4 to 0.5 s) | closed, Windows Terminal exited | nothing |
| `taskkill /F` of the `conhost` under `claude` | 0 | 2.3 s | closed, Windows Terminal exited | `last-prompt`, `cost-state` |
| `taskkill /F` of the `WindowsTerminal.exe` of the window | 129 | 1.3 s | gone with it | `cost-state`, `last-prompt`, `cost-state` |

A Windows Terminal was ended only when it was shown to host the session: a `PseudoConsoleWindow` that Windows reports for a process of the session's tree (its console client) is owned by a window of that `WindowsTerminal.exe`, the terminal was born after the launch, and it owns the pseudo console of no other process. The rule held with a plain `cmd` window and in the ping above, where the new terminal owned the pseudo console window of `claude` and no other. The kill in the table was made before this check, by the one terminal born after the launch.

The MCP servers and the `conhost` under `claude` ended by themselves after a kill of `claude` alone.

The ends by the owner, steps `05-*` of the sitting, each in a fresh session with the settings of the probe that answered READY 5 to 15 seconds after the start. The sitting does not record the moment of the owner's action, so the delay between the action and the exit is not measured; the exit is given after the start and after the step was shown, which was right after READY:

| End by the owner | Exit code of `claude` | Exit | Window | Last three entries |
| --- | --- | --- | --- | --- |
| The window closed with its X | 129 | 59.4 s; 29.4 s | closed, its `WindowsTerminal.exe` exited | `cost-state`, `last-prompt`, `cost-state` |
| `/exit` | 0 | 26.4 s; 15.1 s | closed, Windows Terminal exited | `file-history-snapshot`, `last-prompt`, `cost-state` |
| Ctrl+C twice | 0 | 28.5 s; 5.4 s | closed, Windows Terminal exited | `cost-state`, `last-prompt`, `cost-state` |
| Esc during a turn | alive | - | open | `assistant` text `DONE`, `stop_hook_summary`, `turn_duration` |
| The stop button in the app | alive | - | open | `api-request-blob`, `api-request`, `user` text `[Request interrupted by user]` |
| Archive in the app | alive | - | open, Remote Control disconnected | `turn_duration`, `system` `informational`, `bridge-session` |

In the three exits a `bridge-session` entry came first after the last `turn_duration`, then the entries in the table; `/exit` wrote a `cost-state` before its last three and no entry for the command itself. After the X the session disappeared from the app's list of connected sessions, rather than being shown as disconnected, and the owner saw the same after `/exit` and Ctrl+C.

Esc was not measured during a turn: the session ran `sleep 90` as a background task (the Bash call returned "Command running in background"), so its turn had ended in 9 seconds before the owner pressed Esc, which did nothing visible; a new message could be typed, the task's notification later woke the session and it answered DONE. No `[Request interrupted by user]` was written.

The stop button in the app, pressed while the same background `sleep 90` ran, stopped the task: a `<task-notification>` with `<status>killed</status>` and the summary that the task "was stopped by the user or by the app connected to" the session was queued. The next message from the app took that notification into its turn (`operation: remove`, then an `attachment` of `type: queued_command`), and the stop pressed while the model worked on it ended the turn with a `type: user` entry whose content is one text block `[Request interrupted by user]`, with no `origin` and no `promptSource`, and with no `stop_hook_summary` or `turn_duration` after it. The app showed nothing for the second stop and "stopped" for the first, and kept the session in its list.

The app offered to archive the session, and the owner did. After it, the transcript got a `type: system` entry with `subtype: informational`, `level: warning` and the content "Remote Control disconnected - this session was ended or archived from another device or app (code 4090)", then a `bridge-session` entry, and the window printed that Remote Control was disconnected; `claude` and the window kept running. The three sessions left alive were ended by the sitting with one `taskkill` of 8 processes each, in 307 to 487 ms, and nothing was left.

**Verdict.** An end by the owner can be told from a kill or a crash, by one rule: a `claude` that ran its own exit writes `cost-state` after the last `turn_duration` and exits 0 or 129, while one ended with `taskkill /F` writes nothing after the last turn and exits 1. An exit with no `cost-state` after the last turn is a kill, a crash or the relay's own `taskkill /T /F` (which the relay knows it made); an exit with one is not a kill of `claude` itself. 129 is a lost terminal (128 plus the hangup signal).

The rule cannot tell an end by the owner from the loss of the window by something else, because to `claude` both are the loss of its console: the X and a kill of its `WindowsTerminal.exe` give the same 129 and the same last entries, and `/exit`, Ctrl+C twice and a kill of the `conhost` under `claude` all exit 0 with `cost-state` last. Ctrl+C and the `conhost` kill differed only in the trailing entries (two `cost-state` after a `bridge-session` against one after a `last-prompt`), in one run each, which is too little to build on. The three ends by the owner that leave `claude` running (Esc, the stop button, the archive) end no process: the stop leaves a session that waits for the next message, and the archive leaves one that runs on in its window without Remote Control, marked by the `informational` warning with code 4090.

### What follows for a host

- Nothing measured stands in the way: the window, the listing in the app, a message from the phone and the end of the tree all work.
- The MCP question for `roadmap` holds the window before the transcript exists, and it came up in the spike's worktree, a folder of its own, so any new folder a session runs in can ask it again; the settings of a session have to answer it, by disabling the project servers or approving them.
- The silence watch reads the agents' transcripts as well as the main one, and the end of a session is read from the exit code and the entries after the last turn by the rule above: 0 or 129 with `cost-state` is an end by the owner or a lost window, not a crash. A turn stopped from the app ends with the `[Request interrupted by user]` entry and no `turn_duration`, so a watch for the end of a turn takes that entry as one too.
- A message from the phone is told by `promptSource: queued`, one typed in the window by `promptSource: typed`.
- Not measured: Esc during a foreground turn, the seconds until the app lists a session, a message typed in the window during a turn, and the status line while an agent works.