# The run journal

Every autopilot run leaves a journal the Lead works from, an event log, and, once the run is analyzed, a report of what it used. All of them live in `<git-common-dir>/autopilot/`, beside the logs, so they are shared by every worktree and never committed.

| File | What it is |
| --- | --- |
| `run-<YYYY-MM-DD-HHMM>.md` | The journal; the time in the name is local time |
| `run-<...>.events.jsonl` | The events, one JSON object per line |
| `run-<...>.history.md` | What left the journal at each handoff; never read back during a run |
| `decisions/` | The owner's lasting decisions, one file per name in `decisionFiles` of `autopilot.config.json` |
| `checks/` | The record of the last `checks <issue>` run of each task, one `<issue>.json` per task |
| `logs/` | The copies of the sessions of a run's host and the logs of the checks of `ready`, `checks` and `baseline`, including `checks-<issue>-<sha>.log`, the log of a `checks` run |

The record in `checks/` names the log of its run by path and by SHA-256, and `ready` reads both to skip the checks that already passed on the same tree, so a check the task has run green is not run again when the tree is unchanged. The cleanup of the logs folder removes a task's record and its `checks-<issue>-<sha>.log` and `ready-<issue>-*.log` logs once the task is no longer in the journal's `## State`.

## The journal

`start` creates the journal or continues the newest one not marked finished, and prints its path as `journal`. When the journal holds a question to the owner that was not asked yet, `start` also answers `unasked: [...]` with those questions, so the session asks them first. The Lead edits it after every change of state and re-reads it after a compaction. Its sections, in this order:

- `## Open items`: what the next session must do first, one `- [ ] ` line per item; a finished item is ticked `- [x] ` and leaves at the next handoff. Open items hold work only, never a question to the owner in another form; such a question has the form below.
- `## State`: the tasks in flight, one block per task, `### <issue> <title>`, with the lines `- branch:` and `- worktree:` (written by `begin`), `- rounds:` (written by `round`), the triage and the owner's decisions, and one line per agent: `- agent: <id> | <role> | <model> | <last turn, ISO 8601> | <context tokens>[ | ended]`. The Lead ends the agent line with `| ended` when the agent returns, and a note without another `|` may follow `| ended`. A block may also belong to a task whose `test-designer` works before `begin`. With `flow.launch` on, `launch` writes and ends the agent lines of the agents it launches, with the time of the start as the time and `-` for the tokens, and `- launch: <role> | <model> | <time>` is a launch whose agent is not started yet; `stalled` and `next` count it as no agent. The lines of the testers stay by hand.
- `## Previous session`: the notes of the session before this one.
- `## This session`: the notes of the running session.

A question to the owner that was not asked yet stands in the journal as one line `- [ ] owner: <the question in one line>`, under any heading; the match ignores capitals. It is ticked, `- [x] owner:`, once it was asked with `ask` or decided by the team. The handoff and the end of a run refuse while such a line is unticked (see The handoff).

An edit of the journal never takes a request of its own: it is chained onto the command of the next step with `&&`, or sent in the same message as the next tool call.

## The handoff

`node scripts/autopilot/skill.mjs log handoff '<json>'` rotates the journal: `Previous session` goes to the history file, the ticked open items and the blocks of merged tasks go with it, and `This session` becomes `Previous session`. Nothing is deleted.

The handoff reads the whole journal, not only Open items, since the rotation moves everything else into the history file. An unticked `owner:` line is never taken into the history file: the rotation moves each such line that would leave the journal (from Previous session, from the State block of a merged task, from under a ticked open item, or from an old session when a journal of the older layout is split) to the end of `## Open items`, once, where it stays until it is ticked. While an unticked `owner:` line is anywhere in the journal, the handoff refuses with `ok: false` and `unasked: [...]` naming each question, and changes nothing: the journal, the history file, the event log and the ledger stay as they were. The way out is to ask each question with `ask <issue>` or `ask --new` (or the team decides it) and tick its line. When the question cannot be asked now, for instance because the service does not answer, the same call goes on with `"unasked": "<why they cannot be asked now>"` in its data: it writes that reason into the `handoff` event and answers `unasked`, and the lines stay in the journal, so the next `start` names them. A late handoff for another session (`"rotatedLate": true` in the data) is never refused; its answer carries `unasked` when such lines are there.

The answer of a handoff carries `openQuestions: [{issue, title}]`, the questions that wait for the owner, taken from the memory of open questions without a call to GitHub; the closing message names them and holds no question of its own. When the state file cannot be read, the answer carries `openQuestionsNotRead` with the reason in place of `openQuestions`, the handoff goes on, and the closing message says that the list could not be read.

`node scripts/autopilot/skill.mjs log run_finished '<json>'` refuses in the same way while an unticked `owner:` line is in the journal, and it has no `unasked` way out: the run stays open, since the next run starts a new journal and the lines would be lost with the old one; a session that cannot ask now ends with `log handoff` and its `"unasked"`.

## The decisions files

The files of `decisions/` are `common.md` and `lead.md`. Every agent reads `common.md` and its own files as its first step; the Lead reads `common.md` and `lead.md` after `start` and before every question. `node scripts/autopilot/skill.mjs decide '<text>' --for <files>` adds an entry; each file holds at most 40 entries and 4096 bytes.

When a new entry does not fit, `decide` makes room by itself: it moves the fewest oldest entries, the ones at the top of the file, to `decisions/archive/<role>.md` and then adds the new one. The archive is append only; each move appends a `## Moved YYYY-MM-DD` line and the moved entries as they were. Nothing is deleted, and the owner is not told when entries move; the Lead notes the move in the journal's This session.

An entry leaves an active file only into the archive, either by `decide` making room as above or by `promoted`, which moves an entry that has become a standing rule once its pull request is merged. The archive then holds `## Moved`, `## Promoted YYYY-MM-DD to <file>` (the file that now carries the rule) and `## Dropped YYYY-MM-DD` blocks; the last two come only from the Lead's question to the owner in the closing phase, and nothing moves before the owner's answer.

Archives are not read at start, so the active files stay short. `ask` searches the archives like the active files. An agent in doubt about an earlier decision greps the archive of its role, `decisions/archive/<role>.md`, as well as its active files.

## The events and the report

The Lead writes its judgments with `node scripts/autopilot/skill.mjs log <event> '<json>'`, chained onto a command it runs anyway; the steps write the events they know themselves. With `flow.launch` on, `launch` writes `launch` (`issue`, `role`, `tier`, `model`, `branch`, `head`), `launch_started` (`issue`, `role`, `agent`) and `launch_ended` (`issue`, `role`, `agent`, `outcome`: `done`, `cases` or `cut`, `began`: a time or null). `push` writes `push` (`issue`, `pr`, `head`, `branch`) once the branch is pushed and its pull request is open, and `push_conflict` (`issue`, `files`) when the rebase on origin/main conflicts, in which case nothing is pushed. These two do not depend on a switch. When the log cannot be written, the push goes on with one warning. When a run is over, `/analyze-autopilot` reads the sessions of the run or of a period from the service (`GET /api/sessions`) and judges them.
