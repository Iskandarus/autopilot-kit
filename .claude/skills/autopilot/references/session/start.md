# What `start` does and answers

Read this when the answer of `start` carries a key its row in the skill does not explain, `kitUpdate`, `limitsLow` or a warning about a turn cap. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `start`

- Refuses first, taking no lock, while the main folder is on any branch but `main` (a chat working alone there; the reason names the branch and its issue).
- In the editor chat takes the lock `.autopilot/lock.json` first and refuses while a host of a run holds it; in a hosted session (`AUTOPILOT_HOST` set) it takes no lock, drops no stop requests and words its notice for the host.
- Checks the machine, the plan limits (a low one adds a warning and `limitsLow: [{window, left, resetsAt, threshold}]` and stops nothing; see Stopping) and the service, adds the missing statuses, the Agent field with any missing option and, when the configuration names testers, the field `Test on` to the project board (a cut leaves `valuesLeft`, see The board), drops the stop requests made before this run, sends the owner a notice, looks up the newest kit release of the lock's source (a failed lookup changes nothing) and, when the project is on an older tag, prints `kitUpdate: {current, latest, task}` and adds both tags to the notice (`task` is the number of the open issue "Move the installed autopilot kit to <latest>" or `null`), and opens the run journal (or continues the newest one not marked finished);
- prints `handoffMissing` (session ids that ended without a handoff, `[]` when none; rotate their notes first, see the batches reference),
- prints its path as `journal`,
- `unasked: [question, ...]` when the journal holds unticked `- [ ] owner:` lines (ask each first, see Questions for the owner in [references/quality.md](../quality.md)),
- the event log as `events`,
- `parentsDone: [{number, title, column, parts}]` with the open issues of the repository whose sub-issues are all closed, read from one REST list of the open issues and the board (`column` is `""` for an issue not on the board, and `parentsDone` is `[]` when there is none; a failed read leaves the key out and prints `parentsDoneNotRead` with the first line of the error, which is no warning and does not change `ok`),
- `blockedWithoutBlocker: [{number, title}]` with the open issues of the repository on a Blocked card that no open issue blocks (read from the board and one REST read of `blocked_by` per Blocked card; none listed, or all closed), printed only when there are any; such a card tells the owner nothing. For each, decide what it waits for: the owner's own action (trust a folder, sign in, a code, a token) -> `ask N` with an option that says it is done, see A question of a task in [references/steps/owner.md](../steps/owner.md); an issue of this repository -> name it with `depend`; another project, or nothing -> leave it, the list repeats at every start. The kit moves no card by itself. `blockedNotRead` names the issues whose blockers a read refused, or the first line of the error: no warning, does not change `ok`,
- `openQuestions: [{issue, title, question, options, at, session, status}]` with the questions the owner has not answered yet, whichever session or run asked them, oldest first (printed only when there are any; `question` is cut at 200 characters, `status` is the board column, empty with no card on the board and `null` when it could not be read; the notice to the owner names the ones in Waiting for owner; do not ask them again, `next` brings their answers, and `answered` takes one given in the chat; one with `asked: false` was cut before the owner got it: its `question` is whole and the notice does not name it, so call `ask --new` again with its `title`, `question` and `options`, or close its issue when the question was asked in other words since or is no longer needed; a state file that cannot be read prints `openQuestionsNotRead` with the reason instead),
- and the paths of the files the Lead reads as `decisions` (`common.md` and `lead.md` of the `decisions/` folder; a note in `decisionsNote` says when an old `decisions.md` was moved into `common.md` or left as it is);
- a journal from before the Previous/This session layout is split once;
- reads how the session before it ended from the journal and the events: after one that ended with its handoff it runs `clean --yes` and answers `cleaned: {removed, freedBytes}` when it removed something, after one that was cut (named in `handoffMissing`, or a `session_start` with no `handoff`) it removes nothing and answers `cleanPending: {listed, bytes}`, and a first start with no earlier session answers neither (a clean that cannot run answers `cleanFailed`);
- after either kind it removes no path of the leftovers ledger and names the ones `clean` lists in `ledgerPending: {listed: [paths], bytes}`; only an explicit `clean --yes` removes them;
- it also marks the `in use` entries of the leftovers ledger of every session named in `handoffMissing` `left` with the reason `session cut` (never the current session's) and answers `ledger: {ok, marked}`; with ok: false and a reason the ledger is as it was: note it under Open items of the journal and go on (see [references/leftovers.md](../leftovers.md));
- and answers `sha`, the commit of `origin/main`, with `baselineNeeded`: `false` when that commit has a green baseline, or, with `coveredBy: {gate: "ready", issue, pr, head}`, when a passed `ready` gate covers its tree; `start` then fast-forwards the main folder to it, with `pulled: false` when it could not (see The baseline in [references/quality.md](../quality.md)), else `true`;
- names an open milestone whose issues are all closed in `releaseReady: [{number, title, url, issues, ask, way}]`, once for each count of its closed issues, or `releaseReadyNotRead` when the list is not read (see [references/releases.md](../releases.md)).

## The service and the limit of tasks at once

The steps reach the service with the address and token variables named in `service` of `autopilot.config.json` (here `AUTOPILOT_API_URL` and `AUTOPILOT_API_TOKEN`), read from the environment. `start` also prints `tasksAtOnce: {atOnce, source}`, the number of tasks that may be at work at once.

## A kit update

When it prints `kitUpdate` with `task: null`, file the task "Move the installed autopilot kit to <latest>" through the usual task flow; when `kitUpdate` holds `neededBy`, paste that line into the task body, so the session that takes it can skip a release that does not concern the project (it leaves the task open in Backlog with the comment "not needed here"); with a `task` number, file nothing, and never run the kit update yourself.

## A low plan limit in the editor chat

When `start` returns `limitsLow` in the editor chat, the start is the owner's explicit one: before taking any task ask the owner in the chat, in Russian, with the figures of each window, the reset times and the threshold of each low window, three choices - start now, wait for the reset and then start, or exit (the default) - and act on the answer (wait: run `wait` until the reset, then `start` again; exit: end the session).

## The turn-cap warning

- Known limit: the turn-cap warning of `start` reads a `maxTurns` with a trailing `#` comment, or a block list of `disallowedTools` with a blank line inside, as not set, and an agent file it cannot read stops `start`; remove the comment or the blank line, or make the file readable.
