# Quality gates of the autopilot

Read this when you design the tests of an issue, write the short texts of a plan, triage a finding or a QA bug, decide whether a task is done, classify a conflict or a failing test after a rebase, write a question for the owner, or hand over research or long work. The format of the cases is in [docs/workflow/test-cases.md](../../../../docs/workflow/test-cases.md).

## The baseline

`start` prints `baselineNeeded: true` when `origin/main` has not been found green yet, by a baseline or by a gate of `ready` on the same tree. Run `node scripts/autopilot/skill.mjs baseline` in the background and hand out no task until it answers. It checks the main folder is clean and on `main`, pulls, and either skips a commit recorded green (`baselineGreen` in `.autopilot/service.json`) or runs the checks of `autopilot.config.json` (the form check, `checks.always` and the commands of `checks.areas`), with the output in `<git-common-dir>/autopilot/logs/baseline-<sha>.log`. `result: "pass"` or `"skipped"`: go on. `result: "fail"`: stop and report in the chat; the step has already told the owner, unless the answer carries `stateNotKept` (see A mark that was not kept). Failures that are known are accepted only by the owner's word.

A passed gate of `ready` (with the bot or with `--solo`) counts as the baseline of every commit of `origin/main` with the tree it checked, as a squash merge of a branch rebased on `main` makes when nothing was merged in between. `start` then answers `baselineNeeded: false` with `coveredBy: {gate: "ready", issue, pr, head}`, and fast-forwards the main folder to that commit, so hand out tasks at once; `pulled: false` beside it says the folder stayed where it was (it has uncommitted changes, or git refused `git pull --ff-only`): the rest of the answer holds, so clear the cause and pull it by hand. `baseline` on such a commit only pulls the main folder and answers `skipped` with the same `coveredBy`. `coveredBy` is absent when the commit itself has a green baseline. The gate is recorded under `gates` in `.autopilot/service.json` by its tree (the last 20 are kept), and only when every check passed, here, in the cloud or reused from `checks N`, the worktree was clean with the tree of the pull request's head from the first check to the last, and the head's own `autopilot.config.json`, when it has one, holds the checks configuration the gate ran. A gate that skipped an area of the baseline counts only when the commit of `origin/main` its head contains is green itself, by a baseline or by such a gate under the same checks configuration, and every path changed since belongs to an area the gate ran: a change of a skipped area, or of a file no area names (a root lock file), leaves the gate out, while a gate that ran every area counts whatever it changed. Another tree, another checks configuration, a commit whose own baseline was red and a damaged record all leave `baselineNeeded: true`.

A `fail` answer also carries `since`, which says where to look: `{green, merges}` where `green` is the newest commit before the red one that is recorded green (`baselineGreen` under the current checks configuration, or covered by a gate of `ready`; a commit is green here only under the current checks configuration, so a green run of other checks does not end the list) and `merges` are the commits after it, newest first, the red commit itself first. Within the 50 newest commits of the first-parent history with none known green it answers `green: null` with those 50, and `more: true` when the history goes on. When `git log` is refused it answers `{green: null, merges: [], unread}` with the first line of the error, and the result stays `fail`. A `pass`, a `skipped` and a `refused` answer carry no `since`.

Each check runs to its own time limit: `timeoutMinutes` on an entry of `checks.always` or of an area's `checks` names it in minutes, any number above 0 (`"timeoutMinutes": 60` for a suite that takes half an hour on a quiet machine), and a check that names none has 30 minutes. `"cheap": true` on such an entry marks a check that needs no processor (a formatter, a quick lint): `ready` runs it with the form check, which is always cheap and takes no `cheap` key, in the order of the configuration and before it queues for the processor, so its failure answers at once; any other value than `true` or `false` is refused by the loader, and a check that says nothing is heavy. A check that runs out of time is ended with its whole process tree (by `taskkill /T /F` on its pid, or by its process group on a POSIX system) before the next check starts, and its log line gives the time it ran and its limit: `=> unit tests timed out after 30 min (limit 30 min)`. `taskkill /T` finds the tree by parent pids, so a process whose parent exited before the limit, while the check itself ran on, is not reached. A check that exits by itself after its limit passed and before its tree is ended is still answered as timed out, and where checks are ended by `taskkill`, what it left is ended before the answer: the processes born under it and those the process list named before its exit, with their trees, found again by id and creation time and named in the same line of the log, `the tree of the check was ended on its time limit: ...`. One that is still running 10 s later, or that the first list named and that cannot be ended because the second one cannot be read, is named in the log with its pid instead and is ended by hand. When the list never comes (it is refused, or does not come within 20 s), the check is still answered as timed out, with no exit code. One still running is ended with its tree, which needs no list. What one that had exited by itself left is not ended and runs on until it is ended by hand, and the log says so once with no pid: `the processes of the tree could not be listed before it was ended: spawnSync powershell ETIMEDOUT`. Not reached there is a process whose own parent had exited before the list was read. On a POSIX system the process group is ended whether the check still runs or not, and a process that made a session of its own is not reached. A check that exits while a process it started still holds its output open is not left with that process behind it: 2 s after the exit the holders are ended and the log says so (`the tree of pid 5120, which held the output open, was ended`), and the exit code still decides, so 0 stays a pass and any other code a failure. Its root has exited by then, so `taskkill /T` on it no longer reaches them: where checks are ended by `taskkill`, the holders are the live processes whose parent is that root and that were born after it, with their trees, found and ended by id and creation time; on a POSIX system they are the root's process group. When one is still running 10 s later, cannot be ended (the process list cannot be read, so it is not ended by a pid alone that may belong to another process by then) or none can be found (a holder whose own parent exited too), the check fails with a line naming the held-open output and the pid, so a leftover test process still turns the gate red. The `fail` answer names such a check in `failures` and also in `timedOut` (`[]` when none timed out), so a slow or loaded machine reads apart from a red check: say which it was when you report.

The second end of a timed-out check is made by its supervisor, the process that started the check and holds it: 2 s after the first end, when the check has not exited (the first `taskkill` was refused or did not run, or its process group could not be signalled), it ends the tree again the same way and only then answers. The pid cannot belong to another program meanwhile, since the supervisor has not seen the check exit. The runner that started the supervisor ends nothing after a timeout: it waits up to 10 s for the pid of the check to go, then answers, and names the pid in the log when it is still running then. When the supervisor is cut before it answers (killed, or past its own margin), the runner ends what the check left from the pid file the supervisor wrote, which says when the check was launched and started. Where checks are ended by `taskkill`, it reads the process list once, within 20 s, and ends by id and creation time the process with that pid created no later than the check started, with its tree, and the processes born under the check before a later owner of its pid was created, with theirs; a later owner of the pid and what it started are left alone. It then waits up to 10 s for what it ended to go. On a POSIX system it ends the process group of the check, whose number is not given to another group while the group has a member. Either way the answer is a timeout. The first end at the limit is also recorded beside the pid file the moment it returns: how long the check ran, the processes it ended or why they could not be listed, and what the check left when it had exited by itself. A supervisor cut after that, on a badly loaded computer for example, is answered from the record as a timeout with the same lines in the log, and what the check left is ended by id and creation time as above; the output of the check is lost.

Known limit: after a cut supervisor whose process list cannot be read nothing is ended, so the tree of the check runs on until it is ended by hand; the log names it, `the tree of the check with pid 4242 could not be ended: the processes could not be listed: ...`.

Known limit: the wait of the runner asks by the pid alone, so a pid of the check that the system gave to another program within those seconds costs up to 10 s and one wrong line that the check was still running; nothing is ended and the verdict is the same.

A run on this computer has a second limit beside it, the project's limit of a run here (`checks.localLimitMinutes`, 5 minutes unless it names another): past it `resources run` ends the run and does it in the cloud, and the gates name a check marked local that passed past it. The rule is in The limit of a run here in [resources.md](resources.md).

The limit follows the history. Each run of a check is written in the machine's history of the queue, as the lines of a run that [resources.md](resources.md) describes, under the main folder of its repository, so every worktree shares it, with its result and its duration. The limit reads the `finished` lines of the same repository, check name and command that ran on this computer, from the two newest months, the last 20 per check that passed, failed or timed out; the older `<git-common-dir>/autopilot/heavy/history.json` is written no more and read only while the history holds no run of that check that passed, failed or timed out. A run that a signal stopped (`stopped`), one that the 3 minutes of a short place cut (`overLimit`) and a run in the cloud stand in the history, marked so, and count in no limit. The limit of a check is the largest of three figures, never above 3 x its configured limit: the configured `timeoutMinutes`, 1.25 x the longest of its last 5 passing runs rounded up to whole minutes, and the floor its timeout lessons set. With no history it is the configured limit. A run that timed out is recorded but is not a pass, so only its lesson raises the limit: the floor becomes ceil(1.5 x the limit that was cut) in whole minutes, under the same 3 x cap. When the limit that was cut is already at the cap, the lesson sets no floor and advises to raise `timeoutMinutes` by hand or to split the suite.

The place `ready` or `checks N` takes for a heavy check claims what its history says the check takes: ceil(1.25 x the longest of its last 5 passing runs) in whole minutes, at least 1 and never above the limit the run gets; with no passing run it claims that limit. A check the gate chose itself to run here in hybrid claims no more than the limit of a run here until it runs on past it (see The limit of a run here in [resources.md](resources.md)). The claim is the place's expected end in the queue, never the run's limit: a check that runs past it keeps its place by a heartbeat, and the place goes the moment the check ends.

Only the local checks run below normal priority: the supervisor of a check lowers itself before it starts the check, so the check and every process it starts inherit the priority, while the step, its `gh` and `git` calls and the removal of a check's temp folder stay at normal priority. A check that runs in the cloud is not lowered. The host of the run may lower its own process before its first session, so the sessions with their agents leave the machine usable, and every step except `qa-folder` sets its own process back to normal when it finds itself lower (silently when the system refuses, as Linux and macOS do without a privilege); `qa-folder` keeps its priority, so the builds of a project it runs stay as low as the session. `checks.priority` is `"belowNormal"` (the default) or `"normal"`, which keeps the checks and the sessions at normal priority; any other value is refused. When the system refuses to lower a check or the host, one line naming the error code goes to stderr, once per process, and the run goes on.

Where the system has the `powercfg` command, its power throttling can keep a process at below-normal priority mostly on the slow cores of a hybrid processor (one with fast and slow cores), so a local check can run slower than the processor allows. `powercfg /powerthrottling disable /path "<full path of the program>"` switches that off for one program by its path, for every process of it, and the priority stays as it is; `powercfg /powerthrottling reset /path "<full path of the program>"` undoes it and `powercfg /powerthrottling list` shows what is set. It needed no administrator rights where it was tried. The setting is per program: a project whose checks run other programs needs it for each of them, for example the compiler and the test runner of its language beside `node.exe`; only `node.exe` was tried. The kit does not run the command, since it changes a setting of the machine: it is the owner's choice, and the Lead never sets it without the owner's word. What was measured: one busy below-normal `node` process beside a running test suite got a whole core with the setting and under a tenth of one without it, while the runs of the tests themselves showed no gain from it. So it is something to try and measure on the machine, not a promised speed-up.

## Lessons of heavy runs

A run of a heavy check that fails by its method, not by its tests, is recorded as a lesson in `<git-common-dir>/autopilot/lessons.json`, and `lessons.md` beside it is rewritten on every record. A lesson is kept once per kind and check, with its count, its first and last time, the advice and what the kit did about it. A passing run records a lesson only when a leftover of an earlier run met it, and a run stopped by its owner records none. The kinds are:

- `timeout`: the run outlived its limit and was ended with its whole process tree; the next limit of the check is raised (see the limit above).
- `killed`: something other than the check ended its process, with no stop by the owner.
- `wrong-folder`: a run named from the catalogue was asked for in the main folder without `--main`, and was refused (see [resources.md](resources.md)).
- `missing-tool`: the tool the check starts is not installed or not on the path.
- `leftover`: an earlier run left a lock or a file that this run met.
- `broken-argument`: the command was given an option its tool does not know.
- `requeued-red`: a full run was queued again while test files of the check's last red run were known red, whatever its own result. The rule: after a red run, rerun only the failed test files, one at a time and not exclusive, and queue the full run again only once they pass alone (with `checks N`, see [resources.md](resources.md)). The known red files are the `not ok N - <file>.test.mjs` lines of node:test and the matching failure lines of a second runner in the output of the last red run, kept in `red.json` beside `lessons.json` until the file passes alone or a full run passes; a runner that prints no such line records no red files and no lesson. A full run is one whose arguments name no literal test file: a glob such as `**/*.test.mjs` is a full run. A failed full run whose output names no file keeps the list as it is. The list is written through a temp file and a rename, and two runs ending together may lose one update, which the advisory list accepts.

The classifier reads the output of the failed run, the last 64 KB of its stdout and of its stderr, which `resources run` keeps (see [resources.md](resources.md)). A lesson sends no message to the owner and writes no journal event. `node scripts/autopilot/heavy/lessons/lessons.mjs [--counts] [--json]` prints the lessons of the repository, and `node scripts/autopilot/heavy/catalogue/runs.mjs [--json]` prints the heavy runs with their folder, limit, priority and log.

## What goes to a subagent

You coordinate. Your context is sent again on every turn, so research and work that may take much time or context (many files, a long log, the history, the web) goes to a subagent, whether the run, the owner or a subagent raised the question. You keep the conclusion, not what was read to reach it.

- **Research that changes nothing** (code, docs, the web, logs, the history) goes to `Explore`, on the research row of Model and effort in the skill; a plain search keeps its search row.
- **A change to files** goes to the role of `.claude/agents/` whose folders hold them, as step 1 of One task says.
- **What stays with you:** triage, the review of the light path, the steps of `skill.mjs`, decisions, the texts to the owner, and a lookup of a few calls whose place is known.

A subagent starts no agent. One that needs research beyond its task hands the question back to you; you start the `Explore` agent and give its conclusion to the author with `SendMessage` or in the next brief, by Resume or fresh in the skill. Every brief tells the agent to hand such a question back.

The brief of a research holds the question, what is already known, and the form and the length of the conclusion, and asks for each source as `file:line` or a link.

## What a brief names

Beside what A failed step of the skill says, every brief holds what follows, and "it" is the brief. With `flow.launch` on, `launch` answers a brief that holds all of it, and you add the findings and the decisions with `--add-file` (see [launch.md](session/launch.md)).

It names one command for the author's full run, `node scripts/autopilot/skill.mjs checks N` with the number of the issue, run in the background on the clean worktree after the last commit and never inside `resources.mjs run`: it goes remote or local by the project's configuration, so the brief says nothing of either; and for a red run the rule under After a red run in [resources.md](resources.md), which is the same for both. To an author, a fixer, a reviewer and a tester it says which place their own runs take in the machine's queue: a few named test files that end within 3 minutes take `run cpu --short`, which starts beside a heavy run instead of waiting for it; a whole suite, an analyze of a project, a build, a virtual device and a full check never do; and a run whose timings are the point takes `--alone` (see Which kind of place in [resources.md](resources.md)). When `autopilot.config.json` has a `remote` section and `checks.runOn` is not `local`, it adds that a run of their own that would hold this computer long goes to the cloud with `run cloud` and the same words, which sends the worktree as it stands, uncommitted work included and no ignored file or file an entry of `secretFiles` names or matches as a pattern, staged or committed, and that a run which makes a file the task commits names it with `--out <path>`, which writes it into the worktree when the command exits 0 (see A run in the cloud in [resources.md](resources.md)). It also names `resources.mjs kinds`, which prints where the last runs of each kind ran and how long they took, and says that a `run cpu` the record sends to the cloud, or a `run cloud` of a kind recorded as here only, exits 2 until the agent gives `--why "<reason>"` or runs it where the record says (see The record of kinds in [resources.md](resources.md)).

## Test design before `begin`

An issue without a `## Test cases` section or a `Slug:` line is not started. A small task (The stages of the skill) is the exception: its author writes the cases first and you weigh them as below. Send any other to `test-designer`, several issues in one prompt when they are close, with the issue numbers and the main folder to read from. Use `sonnet`; use `opus` for a task that changes a path of `securityPaths` in the `project` block `start` prints (the list is in `autopilot.config.json`).

Then you weigh the output:

1. Read each case against the issue and the code. Drop a case that tests implementation, add one that a criterion needs, make the values concrete.
2. Write the slug, the cases, Files / modules, Suggested tier and dependencies into the issue body with `node scripts/autopilot/skill.mjs edit-body N --body-file <file>`, in the sections of `.github/ISSUE_TEMPLATE/task.md`.
3. Set the dependencies as GitHub issue dependencies with `node scripts/autopilot/skill.mjs depend <issue> <blocking issue>`, never with `gh api` (the deny list of a session refuses it), and name them in the Dependencies section. A wait for an issue of another repository or for a moment is recorded by the same step, with the address or with `--until` ([steps/github.md](steps/github.md)).
4. Take the product questions of the output to the owner with `ask` before the task starts; the task waits, others go on.
5. The branch is `<role>/<slug>`. The author is started with the model of the task's tier (Model and effort in the skill).

An issue that already has cases and a slug goes straight to `begin`.

With merges by the session on, a task goes into a plan first ([next/plans.md](next/plans.md)), and its test design comes after the proposal, while the plan waits. Its `Role:`, `Slug:` and `Owner paths:` lines and its Done when are written before the proposal and stay as proposed: a more exact Done when is a comment until the owner agrees. After the agreement and before `begin` that comment goes into the issue and is recorded with `--refined` (see Refining an agreed task below).

### Refining an agreed task

A task of an agreed feature plan whose Done when the design made more exact, or split into a second sub-issue, is out of the plan until the refinement is recorded. Do it before `begin`, for all such tasks of the parent at once; after `begin` only the owner agrees another wording, so the author of a small task writes cases and leaves the Done when as it is.

1. Keep the agreed text before you edit the issue, and call `plan <parent> --refined` with no file: its `source` names the tasks and the hashes.
2. Start a fresh `reviewer` on `opus` at `high` that wrote neither the wording nor any of the work, with no `launch`, since it reviews no change. Give it for each task the agreed text word for word, the new text, that of every task split out of it, their hashes `to`, and the Plan of the parent. It answers whether the new text, with what was split out, asks for the same behaviour, no more and no less, made exact. In doubt, with a criterion dropped, with new behaviour or with one criterion standing in two of the new texts in other words it answers `"same": false`. It returns the content of the file of `--judged` ([steps/owner.md](steps/owner.md)), and you save it as it is, never a word of yours in it.
3. On `"same": false` put the agreed text back, or take the change to the owner with `plan <parent> --propose`. Never ask a second reviewer for a better answer to the same text.
4. Write the Russian texts and run `plan <parent> --refined --judged <file> --ru-file <file>`. `plan --task N` then answers `inPlan: true` with the `change`.

## The short texts of a plan

The owner decides by the short texts of the page, `short` in the file of `--ru-file` ([steps/owner.md](steps/owner.md)), so a separate reviewer compares them with the full ones before either `plan <parent> --propose` or `plan <parent> --agreed-in-chat` sends anything.

The texts say in plain words what changes for the owner. `lead` is one to three sentences on what the plan gives; each `sentence` and `outcome` is one sentence, and what does not fit goes into `points`. Together they hold every trade-off, every limit and every decision of the plan the owner would want to weigh, what each task brings and what it leaves out, and for each path of `ownerPaths` what of it the session changes without the owner's press, in plain words, as the step writes the exact path beside them. They hold nothing the full text does not say.

1. Write the full Russian texts first, then the short ones, and call the step with that file and no `--judged`: `texts` in the `source` of its refusal is the hash of what is judged.
2. Start a fresh `reviewer` on `opus` at `high` that wrote none of the texts, full or short, with no `launch`, since it reviews no change. Give it the Russian file and that hash. It compares the short texts with the full ones and the `ownerPaths` of the same file. A trade-off, a limit, a decision or a path merged without the owner's press that is missing, softened or changed in the short texts means `"same": false`; in doubt it is `false` too. It returns the content of the file of `--judged`, and you save it as it is, never a word of yours in it.
3. On `"same": false` put the texts right as its `why` says and have the new ones judged, which are other texts with another hash. Never ask a second reviewer for a better answer over the same texts.

## Triage of review findings and QA bugs

Read the code at each finding or bug yourself; do not forward a claim you have not looked at. Decide one of:

- **Fix:** it goes back to the author.
- **Reject:** a one-line reason.
- **Follow-up:** a new issue in Backlog, for something real but outside this task.
- **Ask the owner:** a product decision, or a finding that contradicts a case.

A finding that stays by rule 3 of the next section is written as a known limit in the same pull request, by the author or the fixer of that round.

Post the findings and your decision on each as one pull request comment.

QA bugs, from each tester's report; the verdict goes in with `test-done <group> N pass|fail`, and `reopen` waits until no tester is on the card:

- A bug of a case or of an acceptance criterion: a fail, then `reopen N "<bugs>"` naming the case IDs, with both groups' reports when both failed.
- A bug outside the cases but inside the criteria: add a new case with the next number to the issue body, a regression test first; a fail, then `reopen`.
- A bug outside the task: a Backlog issue, and it does not hold this task, so alone it is a pass.
- A bug that contradicts an agreed case, or a behaviour nothing defines: `ask`.

## Fix or known limit

One rule says which found faults are fixed and which stay. Each finding and each bug in the pull request comment names its part: `rule 1`, `rule 2`, `rule 3`, or `none` when it is no fault. The Lead asks the reviewer and the test-designer to name the part for each finding or gap.

1. User data lost or damaged: always fixed, however rare. User data is a project's file, a branch with unpushed commits, the owner's words (an answer, a send back, a question) and a state the owner cannot rebuild. A fault on it is never a known limit.
2. The data is whole, but the fault is visible or in the way: fixed when it comes in 1 use in 100 of the feature or more. A use is one run of the command or step.
3. Rarer than 1 use in 100: not fixed, but written as one line starting `Known limit:` in the document of the area, or in `docs/known-limits.md` of the project, one line per limit with its area, where the area has none. This holds only when the user can put it right in a few steps: one command run again, one value of the project's configuration, or a restart. A fault the user can put right only by a change of a kit file is fixed.

Where the share cannot be counted, the conditions decide: one ordinary event is enough (no network, a closed session, a change from another place) and the fault is not rare; it takes a hit within a fraction of a second or two faults at once and it is rare.

## Rounds

A round is any pass of a task back to an agent after its author's first hand-back of the work, whatever sent it back:

| Kind | The pass |
| --- | --- |
| `review` | The author after a Lead review with a finding that needs understanding |
| `fixer` | The `fixer` with mechanical findings, or the author with the `missingCases` of `push` |
| `qa` | The author after `reopen`; `reopen` records it itself after `test-done` failures, one round for both groups |
| `owner` | The author after the owner's send back or answer |
| `conflict` | An agent after a rebase that conflicts or breaks a test; `test-take` records it itself for a card whose rebase conflicts |

Record each with `node scripts/autopilot/skill.mjs round N <kind>` before the agent starts, except the two a step records; with `flow.launch` on, `launch` records it (see No round counted twice in [launch.md](session/launch.md)). It writes a `round` event and the task's `rounds` line in the journal and prints the count; the analyzer counts the same events, so its report and the cap agree. The first author pass, the resume of a small task's author after it handed back its cases, a recovery brief for an agent that stopped before its hand-back, the reviewer and the testers are not rounds.

After the third round the step refuses with `capped: true`. Then commit what is done, send it with `push N` and `ask`: what keeps coming back (the findings or bugs that return, and why the rounds did not settle them), and two kinds of option, splitting the task into parts you name or going on with a named change of approach, the one you recommend first. Only the owner's answer or send back after the latest round allows the next one, so every round after the third needs the owner again.

## Done, before `ready`

- Every case passes: the unit and integration tests by ID, the device cases in the testers' reports, each group's verdict recorded with `test-done`.
- Every acceptance criterion has evidence.
- The checks are green on a head that contains the current `origin/main`.
- Every finding and bug is triaged.
- No deviation or question is open.
- The branch merges cleanly.
- A change that touches a path of `ux.paths` has its UX report on its current change with no `fail`, and each rule `not checked` goes to the owner with its reason (see [ux.md](ux.md)).
- The pull request description carries the cases table and the "Done" list with every item ticked by you.

`node scripts/autopilot/skill.mjs checks N` on the task's clean worktree, after the last commit and the push, goes remote or local by the project's configuration and takes its own places, so it is never wrapped in `resources.mjs run`. It records a run of the same checks that `ready` reuses: `ready` skips a check whose record is green, whichever way it ran, for the same issue and worktree, the same tree (`git rev-parse HEAD^{tree}`), which must also be the tree of the pull request head, and the same command under an unchanged checks configuration (`checks.priority` and `checks.runOn` aside), and names it in `reused`. It runs a check again after a new commit or a rebase (another tree), when the worktree has uncommitted changes (ignored files, and files whose line ends alone changed, do not count), the record is red for it, belongs to another task, does not parse or disagrees with its log, or the checks configuration changed. A message-only amend keeps the tree and so the record, but it is a new commit: push it, or `ready` refuses. Records do not expire; `cleanup` and `run_finished` drop those of the tasks no longer in State.

`ready` refuses, in this order, after "not open" and "conflicts": a worktree whose commit is not the head of the pull request, a head without the current `origin/main`, an unticked `- [ ]` item in the description, a unit or integration case with no test named by its ID, and failing checks. The refusal for failing checks marks a check that ran out of its time limit with `(timed out)` and carries `timedOut`, the names of those checks (`[]` when every failed check ended by itself); the limits are those of the baseline above.

The head of the pull request is what is merged, by the owner's press or by `merge`, so `ready` takes only a worktree whose commit (`git rev-parse HEAD`) is that head, on the first call, on a repeat that reuses the checks of an earlier call, with `--solo` and in the main folder of a chat alone. Only a card already posted for that very head, whose move on the board failed, is moved with no gate. The refusal names both commits, which of them is ahead and what to do: run `push N` (a chat alone in the main folder pushes the branch itself), bring the worktree forward with `git merge --ff-only`, or look at two commits of which neither is ahead of the other (an amend or a rebase that was not pushed, or a head rewritten elsewhere). After a push GitHub can show the old head for a few seconds: when it shows another head than `origin/<branch>` holds here, `ready` fetches, reads the pull request again up to 3 times, 5 s apart, and then refuses with the advice to call it again in a minute. Uncommitted changes are no such refusal: they keep the checks on this computer and no check is reused.

## After a rebase

A conflict or a newly failing test is classified before anything is changed:

- **A bug of this task:** back to its author.
- **A bug in code merged earlier:** a small fix in this round, said in the pull request; or a bug issue in Backlog and the task to Blocked.
- **A brittle test:** the author fixes the test and keeps every expectation.
- **A contradiction between requirements:** stop and ask the owner.

An agreed case is never edited or skipped without the owner.

## A failed step

An agent's `Failure` block says what it could not do; read its `category`, not its prose, and look at `partial` and `state` yourself before acting:

- `transient`: retry the step, at most twice with a short wait; when the agent died or keeps failing, start a fresh agent with a recovery brief built from `partial`, `state` and the Status of its task notes.
- `validation`: the brief, a case or an input is wrong; fix the brief and send it back. A case changes only with the owner's word.
- `permission` and `business`: never retried; `ask` the owner with the `alternatives` of the block, recommended first, or put the task in Blocked (Waiting for owner when the owner has to act).

An empty result from a source the agent could not read is a failure and is never taken as "nothing found": a decisions folder with none of its files is a `permission` failure, and the brief's folder is the one to fix. Record the category in the `escalation` event, `log escalation '{"issue":N,"category":"permission"}'`; `retryable` follows from it and is not recorded.

## A mark that was not kept

The steps keep what they must remember in `.autopilot/service.json`, written under the lock `service.json.lock`, which a step waits for up to 75 s, and one `next` up to 4 minutes in all, the lock of the leftovers ledger included. A step that could not write its mark finishes its work and answers `stateNotKept` with the reason, which names the file. Say it in the chat; what it means depends on the step:

| Step | What is missing | What you do |
| --- | --- | --- |
| `ready`, `ask` with `ok: true` | The mark of the post (for `ask N` also the question in the list of `start`), of the column the card left or of the passed gate; the owner has the card or the question and the board is right | Go on, and do not call the step again: the owner would get a second one |
| `ready`, `ask` with `ok: false` and `retry: true` | When the reason says the owner has the card or the question: the clearing of the mark of the post, and maybe the column the card left (a task from Blocked then comes back to Todo if its issue stays open after the merge), and the board is right. Otherwise the mark of the passed checks, and nothing was posted | Call the step again with the same words, also when the card was moved by hand since, but not once `next` has brought the owner's press or `answered` has recorded the answer. While the mark is there the repeat posts nothing: it moves the card, clears the mark and answers `ok: true` |
| `ready`, `ask` with `ok: false` and no `retry` | When the reason says nothing went to the owner: the mark of the passed checks or of the passed gate. Otherwise: the mark of the post (for `ask N` also the question in the list of `start`), and the card did not move to Waiting for owner | When the reason says nothing went to the owner: do what it says, which is to fix what it names and call the step again, or to tell the owner. Otherwise: do not call the step again and start nothing on the task; the owner's press or answer comes with `next` from any column. Move the card of `ask --new` to Waiting for owner by hand once the board answers: until then `start` lists its question with `asked: false`, and a repeat would ask it twice |
| `answered` with `ok: false` and `retry: true` | That the question is over; its comment may be on the issue and its card in Todo already | Call it again with the same words; it goes on where it stopped |
| `ready --solo` | The passed gate; or the mark of the passed checks, not written (the next call after a refused move of the card runs the checks again) or not cleared (the next `--solo` on the same head runs no check) | Go on; `start` asks for a baseline after the merge |
| `start` | That the question of a closed issue is over | Nothing: the next `start` forgets it |
| `next` | The last event seen, which events were carried out and reported, that an answered question is over, or the warning of low limits, which was then not sent; or the file could not be read, and the events are in `notReached` | Act on the whole answer; the next `next` writes what is missing. An item of it can come once more without `again`: do not act on it twice. An event in `failed` with `carriedOut: true` can be carried out once more, so check its card after the next `next`. A step that was killed leaves three gaps: an event it was still carrying out starts again whole; killed right before it printed its answer, or after the acknowledgement of an event it could not record, it loses that report. When the service has begun to count its events from 1 again, a new event with the id of one whose report a killed step still owed takes the place of that record, and a second killed step then loses that report |
| `baseline` with `pass` | The green commit | Hand out tasks; the next `start` asks for a baseline of the same commit once more |
| `baseline` with `fail` | The red commit, and the owner was not told | Stop and report as for any red baseline, and call `baseline` again, which tells the owner once it can record it |
| `begin --here` | Which issue the main folder is on | Call the same `begin N <branch> --here` again before `checks N`, which finds the task by this mark |
| `done-here` | That the main folder is free of the task | Nothing: the branch is gone, and the next `begin --here` writes over the mark |

A step that could not use the file before it did anything answers `ok: false` with a `reason` that names the file, and `ready` and `ask` add `retry: true`: this call sent nothing to the owner, so call the step again. `start` with such a reason has started the session all the same when its answer carries `journal`: do not call it again, run `baseline`. When the file stays unusable over several calls, look at who holds it (the lock names the `pid`), tell the owner in the chat and hand out no new task.

## Questions for the owner

An `ask` must make sense to someone who has not followed the run:

- Ask nothing that the decisions files already answer (the archives in `decisions/archive/<role>.md` are not read at start, only searched by `ask` and grepped when in doubt): read the Lead files first, and when `ask` refuses with entries in `decisions` (an active file or an archive), act on the one that answers the question; add `--decisions-read` only when none does.
- A question that belongs to no task goes through `ask --new "<title>"`, never only into the last message of the chat or a line of the journal, where it is lost with the session. Its English title and text go on an issue of a repository that may be public: no path, name or account of the owner's machine in them.
- Until a question is asked, the journal holds it as the line `- [ ] owner: <the question in one line>`; tick it once it was asked with `ask N` or `ask --new`, or decided by the team. `## Open items` holds work, never a question in another form. `log handoff` refuses while such a line is unticked, and `start` names every such line in `unasked`.
- Not asked at all: what the decisions files leave to the team. The Lead decides it and writes it down in a comment or a Backlog issue, for example filing a Backlog issue, closing an issue whose criteria are met, a file no role owns, a limit to document. What stays with the owner: a release, money and accounts, the owner's own files and machine, removing what has no other copy, a change of an agreed case, and what the product does.
- The only questions of the chat are about the running session itself with the owner present: `checkpoint`, and low limits at an explicit start.
- Write the question as if the owner had forgotten the task completely. It holds four parts, in this order, in the English text on the issue and in the Russian text of the bot: the background (what the task is and why it was made, in plain words); the source of the conflict (which earlier decision, test, rule or limit meets which part of the work, in plain words); the essence (what exactly has to be decided); and the options (each with what it changes and the result of choosing it, the recommended one first).
- Name nothing internal without saying what it is. A test case ID, a rule, a file, an issue or pull request number or a decision entry comes with its meaning in the same sentence: not "TC-x-03 forbids it" but "the agreed check that a rename keeps the file count forbids it". A bare name is never enough, and the Russian text is held to this as much as the English.
- The question is as long as the four parts need; the only cap is the service's, on the text the bot gets, and `ask` names it when the text is over it.
- The recommended option goes first and ends with `(recommended)`; the step refuses the question otherwise and posts nothing.
- Each button is under 60 characters; `ask` refuses an option longer than the service takes and names the limit.
- The Russian text of the bot is passed at run time and never committed.
