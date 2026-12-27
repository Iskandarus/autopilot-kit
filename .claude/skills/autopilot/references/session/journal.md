# The journal, the events and the decisions files

Read this when you write a judgment event, when `log`, `decide` or `promoted` refuses, and in the closing phase, where the decisions are promoted. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## The journal

`start` prints `journal`, the path of `run-<date>.md` in `<git-common-dir>/autopilot/`, and `decisions`, the paths of `common.md` and `lead.md` in `<git-common-dir>/autopilot/decisions/`. Read them after `start` and nothing else of the run: the journal holds Open items, State, Previous session and This session, and the history file `run-<date>.history.md` is never read.

The journal is your memory across a compaction, so work from it: update State after every change of state (an agent started or finished with its id, role, model, last turn and context tokens, a triage, an owner's decision, a known failure, the checks in use; `begin` writes a task's branch and worktree lines and `round` its rounds line themselves), keep your own notes under `## This session`, and after a compaction first run `log compaction '{}'`, so that `continue` knows, then re-read the journal from disk.

`log handoff` rotates it: Previous session goes to the history file, This session becomes Previous session, and ticked open items and merged tasks leave, so tick an item `- [x]` when it is done.

The `decisions/` folder holds the owner's lasting decisions, one file per role, each at most 40 entries and 4096 bytes, and each agent reads its own as its first step. Besides `common.md`, which every agent reads: `lead.md` is read by the Lead, `docs` and `ops`; every other file by the agents the project names for it (`decisionFiles` of `autopilot.config.json` lists the files); `fixer` reads nothing more.

Add with `decide` and `--for`, in one short line, every answer that holds beyond its task as soon as `next` returns it in `answered`, and any other decision the owner took (a note, a send back, a merge) that a future session must not ask again. Read the Lead files before every `ask`.

The archives in `decisions/archive/<role>.md` hold the entries that no longer fit an active file: they are not read at start, are searched by `ask` with the active files, and are grepped by an agent in doubt; nothing in them is ever deleted or edited.

A decision that has become a standing rule leaves its file only through `promoted`, with the owner's answer to the one list `promotions` made in the closing phase (see the batches reference); the owner is asked once and nothing moves before the answer.

When `decide` answers `archived`, note it under This session; the owner is not asked and not told.

Its sections and the format of an agent line are in `docs/workflow/autopilot/run-journal.md`. An agent line stands in State under the `### N` of its task, one of the `test-designer` of a task not begun too: write that heading yourself, and `begin` adds its lines under it. An agent on several tasks has its line under each. When an agent returns, end its lines with `| ended`, with a note in brackets after it if you want one; `stalled` skips a line that ends in `| ended`, and `next` with `flow.next` on also one with the note. With `flow.launch` on, `launch` writes and ends the lines of the agents it launches; a `- launch: <role> | <model> | <time>` line is a launch whose agent is not started yet and counts as no agent (see [launch.md](launch.md)). The lines of the testers stay yours.

## An edit of the journal

An edit of the journal never takes a request of its own: chain it onto the command of the next step with `&&`, or send it in the same message as the next tool call, since the tool calls of one message are one request. A request spent only on the journal re-sends your whole context for a few lines; such requests were 8% of the Lead's weight in the run of 2026-10-18, and the report counts the ones left.

## The events

`ready`, `checks`, `reopen`, `ask`, `answered`, `baseline` and `next` (for a merge) write their own events, and so do the testers' steps: `status N readytest` the `test_queue` event with what the task needs, `test-take` the `test_take` event with the group and the head, `test-done` the `qa` event with the group, the `result`, the `head`, its `patchId` and what is `left`. `launch` writes `launch`, `launch_started` and `launch_ended`. `push` writes a `push` event with the pull request (`pr`), the pushed `head` and the `branch`, or a `push_conflict` event with the `files` its rebase stopped at; when the log cannot be written, it warns and the push goes on. You write the judgment events with `log`, chained onto a command you run anyway with `&&`, never as a tool call of its own:

```
node scripts/autopilot/skill.mjs log triage '{"issue":7401,"fixed":2,"rejected":1}' && node scripts/autopilot/skill.mjs status 7401 test
```

The events are `session_start` (written by `start`), `compaction`, `baseline`, `test_design`, `review`, `triage`, `qa` (written by `test-done`), `test_take` (written by `test-take`), `final_gate`, `conflict`, `escalation`, `user_wait`, `ticket_stopped`, `handoff` and `run_finished`. `start`, every `next` and `log handoff` or `log run_finished` also write a `limits` event with the used percentage and the reset time of the 5-hour and the weekly window, when the status line has saved them; the data of a judgment is a JSON object with the issue and the numbers of the judgment.

`run_finished` marks the journal finished and clears `logs/` the same way as `cleanup`.

When the run is over, `/analyze-autopilot` reports the share of the 5-hour and the weekly limit and the tokens it used (dollars appear only as an API-equivalent column for comparison); the limits are known only when the status line runs, so a run without it gives a report with the limits unknown.

## `log <event> '<json>'`

Appends one judgment event to the event log (see The run journal); chain it onto a command you run anyway; `handoff` and `run_finished` first mark the `in use` entries of the ledger of the current session (`CLAUDE_CODE_SESSION_ID`) `left`, so the leftovers line of the handoff counts them as `left`, and answer `ledger: {ok, marked}`; with ok: false and a reason the ledger is as it was: note it under Open items of the journal and go on;

`handoff` and `run_finished` refuse before any of this, with `ok: false` and `unasked`, while the journal holds a question not asked yet as a line `- [ ] owner: <question>`: ask it with `ask N` or `ask --new` and tick the line, or give `handoff` `"unasked": "<why>"` when it cannot be asked now (`run_finished` has no such way);

the answer of `handoff` names `openQuestions: [{issue, title}]`, the questions that wait for the owner (when the list of them cannot be read it gives `openQuestionsNotRead` instead, and the closing message says that the list could not be read).

## `round N <review|fixer|qa|owner|conflict>`

Records a round of the task (see Rounds under One task): a `round` event with its kind and the `- rounds: <n> (<kinds>)` line of the task's block in State; prints `rounds` and `left`. After the third it refuses with `capped: true` and writes nothing, until the owner answers or sends the task back after the latest round. With `flow.launch` on, `launch` records the round of its agent by the same rules and uses one you recorded before it.

## `decide "<text>" [--for <role,...>]`

Adds one entry to the file of each named role (`common`, `lead`, `qa`, `design`, `app`; `common` when none is named) and prints `paths`; when an entry does not fit a file (40 entries, 4096 bytes), moves the fewest oldest entries of that file, top first, to `decisions/archive/<role>.md` (append only, each move under a `## Moved <date>` line, created when missing), adds the new one and answers `archived: [{role, path, entries}]` for the files that moved something; refuses (`ok: false`, every file unchanged and no archive written) an unknown role and an entry that alone is over 4096 bytes.

## `promotions`

Read-only: lists every entry of every active decisions file, never the archives, as `candidates: [{role, name, entry, target}]` (`name` is the first 100 characters); `target` is a proposal: `CLAUDE.md` for `common` and `lead`, `.claude/agents/<agent>.md` of every agent of `testers` for `qa`, and `.claude/agents/<name>.md` of the agent or role of the same name for any other file. The step never judges which entry is a standing rule: the Lead picks them and may name another target.

## `promoted <role> "<entry name>" --to <file> --pr <n>` or `promoted <role> "<entry name>" --drop`

After the owner answered the list and the pull request `n` that adds the rule to `<file>` is merged, moves the entry out of its active file into `decisions/archive/<role>.md` under `## Promoted <date> to <file>`; `--drop` moves it under `## Dropped <date>` with no pull request. Refuses (`ok: false`, files unchanged and no archive written) a pull request that is not merged or cannot be read, an unknown role, a name that matches no entry or two, and a missing `--to` or `--pr`.
