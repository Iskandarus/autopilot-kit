# Sessions in batches

A session goes on to the next task only while it is still small, then ends, so the context does not grow for ever. Small means the context of the Lead's latest request, which `continue` reads from this session's transcript, is under a threshold: the `handoffTokens` of the project's configuration, else the whole number in `AUTOPILOT_HANDOFF_TOKENS`, else 150000 tokens. The host of a run starts the next session; in the editor chat the owner does.

## The prompt

`$ARGUMENTS` is one of:

- `start`, or `batch=<n> start`: the first session of a run; `n` is an upper bound on the tasks of the session.
- `continue from the journal <path>`, or with `batch=<n>` before `continue`: a later session; run `start`, which continues that journal, and read the journal and the decisions files `start` prints first.
- `recover from the journal <path>`, or with `batch=<n>` after `recover`, followed by the output of the `recover` step: the previous session was cut off; see Recovery.
- a plain number, `all`, `checkpoint` or nothing: the editor chat; a number is the bound, and `0`, `all` or nothing sets no bound, so only the rule below ends the session. `checkpoint` asks the owner in one Russian line before the session goes on.

When the `start` output has a non-empty `handoffMissing` (session ids; `[]` when none), a session before this one ended with its closing line but never logged its handoff. Before anything else, rotate its notes with `node scripts/autopilot/skill.mjs log handoff '{"reason":"...","rotatedLate":true}'`. That handoff clears the named sessions but is not this session's own, so this session still logs its own at step 7. Only a session the host noted is named; the recover prompt covers a cut one.

## When the session ends

The shift of a session is every task it begun or took over, `recover` included; keep its list in the journal under `## This session`, add a task when it is begun and drop one only when the owner's Skip releases it.

After each task that went to the owner (a `ready` or an `ask` that the service took; a task sent back and handed over again counts again) run `node scripts/autopilot/skill.mjs continue begun=<b> next=1 [bound=<n>] [ownerAskedHandoff] [checkpoint]`. `begun` counts the tasks started or taken over in this session, `recover` included, whether or not they went to the owner yet, so it is the size of the shift. The answer is `{"continue", "reason", "ask", "context", "threshold", "source"}`, `context` being the tokens it read and `source` where `threshold` came from (`config`, `env` or `default`):

- `reason: owner` when the owner asked for a handoff in the chat or in a bot note (you pass `ownerAskedHandoff`; the step reads no words).
- `reason: compaction` when this session was compacted. After a compaction first run `node scripts/autopilot/skill.mjs log compaction '{}'`; `continue` reads it from the event log, after the last `session_start`.
- `reason: bound` when `begun` reached the number in the arguments. `0`, `all` or no number leaves no bound; a compaction still ends the starting of tasks.
- `reason: context` when the context of your latest request is at or above `threshold`.
- `reason: size` only when the context could not be read: then `context` is null, `fallback` says why (`no session id`, `no transcript` or `no usage`), and the old count decides, stopping when `begun` plus `next` is above 5.
- `ok: false` when the project sets no `handoffTokens` and `AUTOPILOT_HANDOFF_TOKENS` holds anything but a whole number above 0; tell the owner and run the closing phase.
- otherwise `continue` is true, `reason` is `small`, and `ask` is true when `checkpoint` is set: ask the owner in one line in Russian and go on only on a yes; on a no run the closing phase.

When `continue` is false, or when nothing is left to start (no row to take; a row whose plan waits on its card is not one, see [next/plans.md](next/plans.md)), the session stops starting tasks and runs the closing phase. It does not end there: it ends when every task of the shift is Done, Cancelled, or Blocked with every blocker outside the shift, which `settled` says. A graceful stop (`/stop`, `.autopilot/STOP`) closes the same way; `stop now` stops at once, with the cards where they are, and the next `/autopilot` takes the tasks up with `recover`. A low plan limit ends nothing; a session cut by a plan limit it really hit goes on after the reset with the `recover` prompt.

## The closing phase

From the moment the end is reached:

1. Begin no task and no new round of a task nobody works on, with one exception: a task of the shift that needs another task. Either take that task into the shift (`begin` it; it counts in `begun`, joins the list and must settle too), or `status N blocked` with a comment on the issue naming the blocker, which stays outside the shift. A task never ends Blocked by a task of its own shift.
2. Carry every task of the shift on through the stages of One task (author, Lead review, Ready for test and the testers, `ready` or `ask`), and wait for the running agents: end the turn, a finishing agent wakes you. Do not run a foreground wait. A task in Ready for test is not waiting for the owner: start the tester of each group `next` names in `testersToStart`, at most one tester per group, and record each verdict with `test-done`.
3. When an agent returns, end its journal line with `| ended`, as `- agent: <id> | <role> | <model> | <last turn> | <tokens> | ended`. Then run `node scripts/autopilot/skill.mjs stalled`. It lists the agents of the journal not marked `ended` whose transcript has not changed for the limit (`AUTOPILOT_STALL_MINUTES`, which the host of the run sets, or 30 minutes; `stalled <minutes>` overrides it), with task, role and the time of the last line; `no transcript` means the agent left none. Agents whose activity the runtime cannot read are not in `stalled`: they are named in `unknown`, and you leave them running.
4. Stop each agent listed in `stalled`, never one in `unknown`, with `TaskStop`, write into the journal where it stopped (its task, stage and last change) with `log escalation` or in the task's section, and give the task to a fresh agent with a recovery brief (see Recovery).
5. When every agent is done and cards wait, a card in Waiting for owner holds the session: start the background `wait` and end the turn. It is not an end. Carry out what the owner does, as `next` reports it:
   - Merge settles the task: it is Done.
   - Send back, an answer to an `ask` and a refused Merge (`notMerged`) bring the task back in `reopened` or `todo` (on `conflict` or `head_moved`, `push N` and `ready` again, as [next/merged.md](next/merged.md) says): it goes through the stages again in this session, then `ready` again.
   - Skip releases the task from the shift: drop it from the list, it stays where it is for the next session.
   - A task is Cancelled only by the owner's answer, never by the Lead alone.
6. After each of these changes run `node scripts/autopilot/skill.mjs settled shift=<n,n,...>`. While `settled` is false, `open` names each task and the reason it is not ended: `waiting_owner` waits for the owner, `in_progress`, `in_review`, `ready_for_test`, `in_test`, `todo` and `backlog` need work, `blocked_by_shift` is to be fixed under step 1 and `blocked_without_blocker` needs what it waits for recorded with `depend`. Go back to step 2.
7. When `settled` is true, write the handoff: first put into `## Open items` what the next session does first, and into `## This session` every task of the shift with its end state (Done, Cancelled, or Blocked by N), the worktrees left, and the reason the session ended (the leftovers are not listed by hand: `log handoff` takes them from the leftovers ledger and writes one `- leftovers:` line at the end of `## This session`, and refused entries named in a hand-back are removed or told to the owner); before it, when nothing is left to start, run `node scripts/autopilot/skill.mjs promotions`, pick the entries that read as standing rules and, with a target file each, file one Backlog issue "Promote standing decisions" for the round and `ask` on it once (the numbered list in the question, the options "Move all proposed (recommended)", "Keep all" and "Choose per entry in the chat", with `--decisions-read`); its branch and pull request carry the edits of the target files, the waiting entries stay under Open items, and after the answer and the merge `promoted` moves them (`--drop` for the dropped ones); then run `node scripts/autopilot/skill.mjs log handoff '<json>'` (it refuses while the journal holds a line `- [ ] owner: <question>` that was not asked; see Questions for the owner in [quality.md](quality.md)), which rotates the journal (This session becomes Previous session, the older one goes to the history file).
8. Print the closing line bare, as the last line of the session and nothing after it, never inside a code block (the host accepts the line anywhere in the last message, but this is the rule for you). The line looks like this: `{"status":"batch_done","handedOver":2,"agentsRunning":0}`

`status` is `batch_done` when `continue` said to stop and the shift is settled, `nothing_left` when there is no row to take and the shift is settled, `stopped` when a stop ended it. `handedOver` is the number of tasks that went to the owner in this session; a question of `ask --new` is not one, and each plan sent with `plan <parent> --propose` is one. `agentsRunning` is 0: if an agent is still alive after step 4, say so with its count; the host then counts the session as cut.

The closing message holds what was done and, for each question in `openQuestions` of the handoff, the issue number and that the question waits in the bot. It holds no question of its own: a question goes through `ask` or `ask --new`.

## Recovery

A prompt that starts with `/autopilot recover` follows a session that was cut (a limit, a reboot, a stop now, a crash). Before anything else read the journal and the output of the `recover` step in the prompt: for each task in flight, its worktree's `git status --short` and `git diff --stat origin/main...HEAD`. Then, for each task in flight, start a fresh agent for its stage with a recovery brief (see Resume or fresh): why the last agent stopped, and what the worktree shows. The agent reads the task notes of the worktree first. Do not resume the old agent. A tester is the exception: give it no brief, since the first `next` of the session puts every card left in In test back in Ready for test (`requeued`) and the testers take them again with `test-take`. The verdicts already given stay in the journal and still count while the task's diff keeps its patch id, so only what is left is checked again, and a task whose `- tests:` line says `left none` goes to `ready` with no new Lead review. Then go on with the loop.

Every brief, a recovery brief included, names the lessons file `<main folder>/.git/autopilot/lessons.md` (the `autopilot/lessons.md` of the git common dir of the repository) and says the agent reads it, when it exists, before its first heavy run; the kinds of lessons are in [quality.md](quality.md).

## In the editor chat, after a batch

When the batch is done and the closing phase is over:

1. Stop the background tasks of this session first, so no file is in use.
2. Run `node scripts/autopilot/skill.mjs cleanup $CLAUDE_CODE_SESSION_ID`. It sends the batch report itself, the way the host of a run does, and only when the report was sent it removes this session's subagent transcripts, tool results and task outputs and the old logs of `logs/`; the transcript, the scratchpad, the journal, its events and the metrics stay. Do not run the analyzer first. Files still in use are skipped and listed as `busy`. When the report failed or the cleanup was refused, `ok` is false, nothing is removed, and you tell the owner why.
3. The closing phase wrote the handoff; add what `cleanup` said under `## Previous session`, where the handoff rotated this session's notes.
4. Tell the owner in Russian: the batch is done, what waits on them, and to send `/clear` and then `/autopilot` again; the next session continues from the journal. One Russian line is enough.

A hosted session (`AUTOPILOT_HOST` set) does none of this: it does not run `cleanup` and does not run the analyzer with `--send`, because the host sends the one report and clears the session after it ends (`cleanup` is for the editor chat only and refuses under `AUTOPILOT_HOST`, sending and deleting nothing), and it never tells the owner to send `/clear` or `/autopilot`. Its last message says in Russian that the host starts the next session itself, after the limit resets when it stopped on a limit and at the reset time when the limits it read carry one, otherwise "after the limit resets".

## The steps in full

### `continue begun=<n> [next=<n>] [bound=<n|all>] [ownerAskedHandoff] [checkpoint]`

Says whether this session goes on to the next task: `{"continue": true|false, "reason": "owner|compaction|bound|context|size|small", "ask": true|false, "context": <tokens>|null, "threshold": <tokens>}`, with `fallback` when `context` is null. Call it after each task handed to the owner, see Batches. It reads the compaction from the event log of this session and the context of your latest request from its transcript.

When `ask` is true, put one line in Russian to the owner in the chat (the tasks so far, the next one, whether to go on in this session) and go on only on a yes, otherwise run the closing phase.

### `settled shift=<n,n,...>`

Read-only: says whether every task of the shift (see Batches) has ended: `{"ok", "settled", "open": [{"issue", "status", "reason"}]}`. A task has ended in Done, in Cancelled, or in Blocked with every blocker outside the shift (an issue of another repository always is, whatever its number), or with no blocker and a `Blocked by:` or `Blocked until:` line in a body that is not held; `reason` is `in_progress`, `in_review`, `ready_for_test`, `in_test`, `waiting_owner`, `todo`, `backlog`, `no_status`, `blocked_by_shift` or `blocked_without_blocker`.

### `stalled [minutes]`

Lists the agents of the journal, those not marked `| ended` in their line, whose transcript has not changed for longer than the limit (`AUTOPILOT_STALL_MINUTES` or 30 minutes by default), with task, role and last change; `no transcript` when there is none. `unknown: [{agent, task, role}]`, present only when there are such agents, names those whose activity the runtime cannot read: they are left running.

### `recover`

For each task in flight in the journal, prints its worktree's `git status --short` and `git diff --stat origin/main...HEAD`.
