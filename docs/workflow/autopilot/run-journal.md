# The run journal

Every autopilot run leaves a journal the Lead works from, an event log, and, once the run is analyzed, a report of what it used. All of them live in `<git-common-dir>/autopilot/`, beside the logs, so they are shared by every worktree and never committed.

| File | What it is |
| --- | --- |
| `run-<YYYY-MM-DD-HHMM>.md` | The journal; the time in the name is local time |
| `run-<...>.events.jsonl` | The events, one JSON object per line |
| `run-<...>.history.md` | What left the journal at each handoff; never read back during a run |
| `decisions/` | The owner's lasting decisions, one file per name in `decisionFiles` of `autopilot.config.json` |
| `checks/` | The record of the last `checks <issue>` run of each task, one `<issue>.json` per task |
| `logs/` | The copies of the relay's sessions and the logs of the checks of `ready`, `checks` and `baseline`, including `checks-<issue>-<sha>.log`, the log of a `checks` run |

The record in `checks/` names the log of its run by path and by SHA-256, and `ready` reads both to skip the checks that already passed on the same tree, so a check the task has run green is not run again when the tree is unchanged. The cleanup of the logs folder removes a task's record and its `checks-<issue>-<sha>.log` and `ready-<issue>-*.log` logs once the task is no longer in the journal's `## State`.

## The journal

`start` creates the journal or continues the newest one not marked finished, and prints its path as `journal`. The Lead edits it after every change of state and re-reads it after a compaction. Its sections, in this order:

- `## Open items`: what the next session must do first, one `- [ ] ` line per item; a finished item is ticked `- [x] ` and leaves at the next handoff.
- `## State`: the tasks in flight, one block per task, `### <issue> <title>`, with the lines `- branch:` and `- worktree:` (written by `begin`), `- rounds:` (written by `round`), the triage and the owner's decisions, and one line per agent: `- agent: <id> | <role> | <model> | <last turn, ISO 8601> | <context tokens>[ | ended]`. The Lead ends the agent line with `| ended` when the agent returns.
- `## Previous session`: the notes of the session before this one.
- `## This session`: the notes of the running session.

An edit of the journal never takes a request of its own: it is chained onto the command of the next step with `&&`, or sent in the same message as the next tool call.

## The handoff

`node scripts/autopilot/skill.mjs log handoff '<json>'` rotates the journal: `Previous session` goes to the history file, the ticked open items and the blocks of merged tasks go with it, and `This session` becomes `Previous session`. Nothing is deleted.

## The decisions files

The files of `decisions/` are `common.md` and `lead.md`. Every agent reads `common.md` and its own files as its first step; the Lead reads `common.md` and `lead.md` after `start` and before every question. `node scripts/autopilot/skill.mjs decide '<text>' --for <files>` adds an entry; each file holds at most 40 entries and 4096 bytes.

When a new entry does not fit, `decide` makes room by itself: it moves the fewest oldest entries, the ones at the top of the file, to `decisions/archive/<role>.md` and then adds the new one. The archive is append only; each move appends a `## Moved YYYY-MM-DD` line and the moved entries as they were. Nothing is deleted, and the owner is not told when entries move; the Lead notes the move in the journal's This session.

An entry leaves an active file only into the archive, either by `decide` making room as above or by `promoted`, which moves an entry that has become a standing rule once its pull request is merged. The archive then holds `## Moved`, `## Promoted YYYY-MM-DD to <file>` (the file that now carries the rule) and `## Dropped YYYY-MM-DD` blocks; the last two come only from the Lead's question to the owner in the closing phase, and nothing moves before the owner's answer.

Archives are not read at start, so the active files stay short. `ask` searches the archives like the active files. An agent in doubt about an earlier decision greps the archive of its role, `decisions/archive/<role>.md`, as well as its active files.

## The events and the report

The Lead writes its judgments with `node scripts/autopilot/skill.mjs log <event> '<json>'`, chained onto a command it runs anyway; the steps write the events they know themselves. When a run is over, `/analyze-autopilot` reads the sessions of the run or of a period from the service (`GET /api/sessions`) and judges them.
