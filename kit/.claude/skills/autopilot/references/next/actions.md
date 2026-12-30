# The action of each row

Read this when a row of `next` carries `action`. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## The setting `flow.next`

`next` in the section `flow` of `autopilot.config.json` is `true` or `false`, `false` when it is not set. With it on every row of `reopened`, `todo`, `backlog`, `blocked` and `inFlight` carries `action: {name, by, reason}`: what is to be done with the task now, who does it and why. With it off no row has the key, and you decide by The loop and Whether a task can run beside the others yourself. The rows to take depend on their plan (`unplanned`, see [rows.md](rows.md)) and not on `flow.review` or `flow.launch`; a row in flight goes by what both record, so with one of them off the stages it records are `lead`.

`by` is a role, `lead`, `reviewer`, `test-designer`, `owner`, a tester group (`desktop, mobile` for both), another agent the run journal names, as `fixer`, or null when nobody acts.

A `stop` in the answer beats every action: do what Stopping says and begin nothing. The owner's lists (`notes`, `answered`, `sentBack`, `merged` and the others) come before the actions, and the rows of `waiting`, `held`, `noCard` and `removed` have none.

Carry the actions out in the order of the rows: `reopened`, `todo`, `backlog`, `blocked`, `inFlight`. They hold for this answer only: after a `begin`, a `design` that came back or a card you moved, the next `next` names them anew.

## The names

- `wait`: do nothing with the row. The reason names what it waits for: the owner, an agent, a task it shares files with, an open blocker, an issue of another repository, a moment or a free place.
- `block`: run `status N blocked` and comment on the issue the blockers, or the waits outside the repository, the reason names.
- `unblock`: run `status N todo`; the next `next` lists it with the rows to take.
- `ask`: the rounds of the task are spent. Start no agent on it: `ask N` the owner with what keeps coming back, as Rounds says.
- `plan`: the task waits for a plan the owner has not been sent; the reason says why. Gather it with the others of `toPlan` into one plan and send that with `plan <parent> --propose`, once for all the rows that say `plan`, as The rows that wait for a plan in [rows.md](rows.md) says. A row that `toPlan` leaves out because its only criterion names its sub-issues, as the reason then says, is itself the parent: send its plan, or take the row off the list when its plan is agreed.
- `design`: start the `test-designer` for the cases, the `Slug:` line or both, as step 1 of One task says, and write its line under `### N` in State, adding that heading when the task has none (`launch` does both with `flow.launch` on): only there `next` sees that it works and names `wait` in place of a second `design`. The row is begun by a later answer.
- `begin`: run `begin N <by>/<slug>` and start that role; for a reopened task name its existing branch, whatever its role or slug say now. For a task the owner sent back or answered after its author's first hand-back, run `round N owner` first, or with `flow.launch` on give `--round owner` to `launch`. When the reason says so, write the `Slug:` line first, or have the author write the cases first.
- `author`: start the role `by` on the work in the worktree of the task, with `launch N <role>`; when the reason says its work was handed back before, name the round with `--round <kind>`.
- `push`: run `push N`.
- `review`: review the change yourself or start the `reviewer`, as `by` says; the reason holds the tier and why, as `reviewer N` answers them.
- `test`: start the tester of each group in `by`. For a row in In review run `status N readytest` first, and start the testers its answer and the next `next` name.
- `reopen`: run `reopen N` with the bugs of every report.
- `ready`: run `checks N`, then `ready N <pr>`.
- `merge`: run `merge N <pr>`.
- `lead`: decide yourself, by the rules of the skill. The reason says what could not be read, does not fit or needs judgment.

`author`, `push`, `review`, `test`, `reopen`, `ready` and `merge` are given to the rows in flight alone, and `begin`, `block`, `unblock`, `plan` and `design` never to them.

## A row to take

The first line that holds decides:

1. the label `on-hold`: `wait`, owner
2. its blockers cannot be read, one of this repository is neither open nor closed, or there are 30 or more, a full first page: `lead`
3. a wait outside the repository, of its lines or its recorded blockers, `cancelled` or `unknown` (see The waits outside the repository in [rows.md](rows.md)): `lead`, naming the link; while a question is open on the task, what line 5 says
4. an open blocker, or a wait outside the repository still `open`: `block`
5. a question the owner has not answered: `wait`, owner; one that was not asked yet: `lead`
6. an agent of the task whose `- agent:` line in State does not end in `| ended`, a note without `|` after it aside: `wait`, that agent. When no such agent runs any more, end its line and run `next` again. A role that no configuration names there, or a run journal that is empty or has no `## State`: `lead`
7. a line on an agent of the task, or a heading of State that holds its number, in another form than `- agent: <id> | <role> | ...` and `### N <title>`, or an ended line that names two agents: `lead`, for every task of a heading that names several (`### 12 and 13`). Write the line in that form, one heading for each task, and run `next` again
8. `unplanned` with the state `open`: `plan`; with `declined`, or the code `unread`: `lead`, naming the plan the owner declined. Ask what to change, and propose it again
9. no Files / modules, or no file named in them: `lead`
10. files shared with a task in flight: `wait`
11. files shared with a row given `begin` above it: `wait`
12. the only criterion is its sub-issues: `lead`
13. lines of the event log that cannot be read, and a round or a `begin` of the task in the others: `lead`, since its rounds are not known. Go by its `- rounds:` line in State
14. three or more rounds, no act of the owner since the last, and that round used: `ask`. A `review` or `fixer` round and a `conflict` round you recorded after `push` are worked in place, so they are used once recorded. A `qa` round, an `owner` round, the round of a revert and a `conflict` round of `test-take` (its event has `"by": "test-take"`, written with `flow.next` on) are used once a `begin`, `test_queue`, `test_take`, `qa`, `reopen`, `review` or `ready` event follows, all but the `qa` round also once `checks` does. So a round `reopen` or `test-take` has just recorded is still to be used, and the row is begun. Known limit: a third `qa` round worked in place with no `begin`, only `checks` after it, counts as still to be used, so the row is begun once more in place of `ask`. With `flow.launch` on and a launch of an author or the fixer recorded for the task, a round of any kind is used by its agent instead, as No round counted twice in [launch.md](../session/launch.md) says; with none recorded, an agent ended `done` with `launch N --ended` uses it too, unless it began before the round
15. no free place, those of the rows given `begin` above it counted: `wait`
16. a task in flight that names no file that can be read: `lead`, naming it
17. a `Slug:` line in another form than `Slug: <slug>`: `lead`
18. no cases or no `Slug:` line, and not small: `design`. Small is what The stages say, but never with a folder, a glob or a path whose last name has no dot; by the count of files a name such as `Makefile` is not small either, since it may be a folder
19. no role fits: `lead`. The role is the one of the `Role: <role>` line, else the one whose folders hold every file; a line that names the role in another form is `lead`
20. `unplanned` with the state `proposed`: `wait`, owner, naming the plan whose card waits. So its cases are written while the owner reads
21. else `begin`

The action counts a file at the root of the project (`pubspec.yaml`, `Makefile`) as any other, a folder with or without its last slash as all it holds, and a glob or a `...` as all under the folder before it, so one at the root (`*.json`) as the whole project. A line number after a file (`lib/pause.js:12`) is left out. A code span longer than 300 characters is matched against no pattern: with no slash in it, it names no file. The marks `overlaps` count only paths with a slash, so an action can name an overlap the marks do not. The reason names the row's own paths, never the text of the other task.

A `design` takes no place, and its files hold no other row back. `backlog` is filled when a place is free and no row of `reopened` or `todo` got `begin` or `design`, the `design` of a row with `unplanned` aside.

## A row in Blocked

The first line that holds decides:

1. the label `on-hold`: `wait`, owner; its blockers are not read
2. its blockers cannot be read, as in line 2 above: `lead`
3. a wait outside the repository, of its lines or its recorded blockers, `cancelled` or `unknown`: `lead`, naming the link; while a question is open on the task, what line 5 says
4. an open blocker, or a wait outside the repository still `open`: `wait`
5. a question the owner has not answered: `wait`, owner; one that was not asked yet: `lead`
6. its lines name a wait and a recorded blocker of this repository is closed as not planned or duplicate: `lead`
7. no blocker is recorded and no line names a wait: `lead`, never `unblock`, since nothing says its wait is over. Record one with `depend`, or go by the comments of the issue
8. every recorded blocker is closed and every wait of its lines is done: `unblock`. With such lines `next` frees the task itself, so this is left only for a card it could not move

An issue that cannot be read is `lead` in both.

## A row in flight

What cannot be read or was never recorded is `lead` with what is missing, and holds no other row. The first line that holds decides, in every column after these, which come first:

1. the board or the issue cannot be read: `lead`
2. in In progress only, no `begin` event, or its worktree gone or on another branch: `lead`
3. the run journal cannot be read or no run is open: `lead`
4. an agent of the task not ended, by its line in State or, with `flow.launch` on, by its `launch_started` event: `wait`, that agent. When it no longer runs, record its end with `launch N --ended <id> cut` or, when no event holds its start, end its line, and run `next` again
5. an agent whose line is ended and whose end `launch` has not recorded, or a line of State in another form: `lead`
6. the label `on-hold` or a question the owner has not answered: `wait`, owner; one that was not asked yet: `lead`
7. a `launch` that waits for its agent since the last push: `lead`. Record the start, or launch again when no such agent runs

Next, a line of the open run's event log, or of an older log with events of the task, that cannot be read: `lead`; in In test a tester on the card is named before it.

### In progress

1. `flow.launch` off: `lead`, since no agent is recorded
2. an agent ended by hand that no event knows: `lead`. Run `launch N --ended <id> <outcome>`
3. the last `push` since the last `begin` or round stopped at a conflict: `lead`, with its files. Record the round `conflict`
4. a `reopen` or a send back by the owner since then, so the card was moved by hand: `lead`. Go by `begin` in The names
5. the last agent since then ended `cut`, `cases` or with no outcome, or nothing shows that it began since then: `lead`
6. a push since then with no agent recorded: `lead`
7. no agent since then: `ask` when three rounds are used and the owner has not acted since, as in line 14 of A row to take; `lead` when no role fits; else `author`
8. the last agent ended `done`: `push`; `lead` when the worktree holds uncommitted changes

### In review

1. a worktree that is gone, on another branch or with uncommitted changes, or a last push that stopped at a conflict: `lead`
2. a round, a reopen, a send back, a `begin`, or a launch or start of an agent that writes, after the last push: `lead`
3. no open pull request of the branch, several, one of a fork or into another branch than `main`, or a read that failed: `lead`. The pull request is the one the last `push` logged, read by its number; with none logged the branch is searched
4. the worktree at another commit than the pull request: `lead`
5. an approval for `merge` kept at this head: `merge`; `lead` with the reason of `merge` when it would refuse the approval now
6. origin not fetched, the newest verdict a fail, or a review that cannot be read: `lead`. A fail with a `push` of another change after it is no such line: the lines below decide, and never with `ready`
7. no pass that covers the change with `flow.review` off, here and on origin/main: `lead`
8. no pass that covers the change and a `reviewer`, by the first word of its role, that ended `done` since the last push or `test-take`, or, with no verdict at all on the pull request, an ended line in State of a `reviewer`, or of an agent with no role, that no event knows: `lead`. Triage its findings and post the `verdict`
9. an empty change, or one that cannot be read: `lead`
10. no pass that covers the change: `review`. A plain rebase keeps a pass
11. the fields of the card cannot be read, `Test on` names no group, or the cases name both a browser and a device: `lead`
12. a counting fail of a tester, or a group still needed with no tester in the project: `lead`
13. a group still needed: `test`. Before the first `status N readytest` the groups are worked out from the cases and the changed paths, as that step does; a project with no `testers` needs none. A need recorded as empty (`--test-on none`) counts for the change it was recorded for: after a push of another one the groups are worked out again
14. else `ready`

### Ready for test

A worktree that is not fit, and work after the last push, are `lead` as in In review, and so is a card whose fields cannot be read. Then: `Test on` empty, or a group with no tester in the project: `lead`; a group with a free place: `test`, that group; every place taken: `wait`, those groups. A place is taken by a card in In test, by a tester's line in State not ended, under any task, and by a row above given `test`.

### In test

A tester in `Agent` of the card: `wait`, that group. Another agent there: `lead`. A counting fail: `reopen`. Else `lead`.

## What the actions do not see

- A dependency nobody recorded, neither as a blocker nor by a shared file: a task that needs what one in flight still builds. Before a `begin` this one rule of Whether a task can run beside the others still holds: `status N blocked` and a comment naming that task.
- An agent whose line stands outside State, or under no `### N`. Agent lines under a heading in another form (`### Task 12`) count for the task above them, which waits.
- A second task named in the title of a heading (`### 12 Pause, 13 Resume`): only a list of numbers after `###` names several.
- In Files / modules a root folder written as a bare word (`docs`), another root file with no dot in lower case (`gradlew`) than `makefile` and `dockerfile`, and a path outside backticks when another path beside it can be read.
- A torn line of the event log that held the only round or `begin` of a task.
- An agent on a task in flight started with no line and no `launch`: its row is given `author` or `review` beside it.
- A finished author resumed with SendMessage for a recorded round: its second `done` is not recorded, so its row is given `author` again, past the third round too.
- A second review, by a reviewer resumed with SendMessage or started and ended by hand, once the pull request has an older verdict: its end is not seen, so `review` is named again. Triage its report and post the `verdict` first.
- The gates: `ready` is named again while `checks N` runs.
