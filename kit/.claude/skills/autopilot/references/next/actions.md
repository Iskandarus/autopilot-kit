# The action of each row

Read this when a row of `next` carries `action`. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## The setting `flow.next`

`next` in the section `flow` of `autopilot.config.json` is `true` or `false`, `false` when it is not set. With it on every row of `reopened`, `todo`, `backlog`, `blocked` and `inFlight` carries `action: {name, by, reason}`: what is to be done with the task now, who does it and why. With it off no row has the key, and you decide by The loop and Whether a task can run beside the others yourself. It does not depend on `flow.review`.

`by` is a role, `lead`, `reviewer`, `test-designer`, `owner`, a tester group (`desktop, mobile` for both), another agent the run journal names, as `fixer`, or null when nobody acts.

A `stop` in the answer beats every action: do what Stopping says and begin nothing. The owner's lists (`notes`, `answered`, `sentBack`, `merged` and the others) come before the actions, and the rows of `waiting`, `held`, `noCard` and `removed` have none.

Carry the actions out in the order of the rows: `reopened`, `todo`, `backlog`, `blocked`, `inFlight`. They hold for this answer only: after a `begin`, a `design` that came back or a card you moved, the next `next` names them anew.

## The names

- `wait`: do nothing with the row. The reason names what it waits for: the owner, an agent, a task it shares files with, an open blocker or a free place.
- `block`: run `status N blocked` and comment on the issue the blockers the reason names.
- `unblock`: run `status N todo`; the next `next` lists it with the rows to take.
- `ask`: the rounds of the task are spent. Start no agent on it: `ask N` the owner with what keeps coming back, as Rounds says.
- `design`: start the `test-designer` for the cases, the `Slug:` line or both, as step 1 of One task says, and write its line under `### N` in State, adding that heading when the task has none (`launch` does both with `flow.launch` on): only there `next` sees that it works and names `wait` in place of a second `design`. The row is begun by a later answer.
- `begin`: run `begin N <by>/<slug>` and start that role; for a reopened task name its existing branch, whatever its role or slug say now. For a task the owner sent back or answered after its author's first hand-back, run `round N owner` first, or with `flow.launch` on give `--round owner` to `launch`. When the reason says so, write the `Slug:` line first, or have the author write the cases first.
- `author`: start the role `by` on the work in the worktree of the task.
- `push`: run `push N`.
- `review`: review the change yourself or start the `reviewer`, as `by` says.
- `test`: start the tester of each group in `by`.
- `reopen`: run `reopen N` with the bugs of every report.
- `ready`: run `checks N`, then `ready N <pr>`.
- `merge`: run `merge N <pr>`.
- `lead`: decide yourself, by the rules of the skill. The reason says what could not be read, does not fit or needs judgment.

`author`, `push`, `review`, `test`, `reopen`, `ready` and `merge` belong to the rows in flight and are not given yet: every row of `inFlight` has `lead` with `continue it at its stage`, as step 2 of The loop says.

## A row to take

The first line that holds decides:

1. the label `on-hold`: `wait`, owner
2. its blockers cannot be read, one is neither open nor closed, or there are 30 or more, a full first page: `lead`
3. an open blocker: `block`
4. a question the owner has not answered: `wait`, owner; one that was not asked yet: `lead`
5. an agent of the task whose `- agent:` line in State does not end in `| ended`, a note without `|` after it aside: `wait`, that agent. When no such agent runs any more, end its line and run `next` again. A role that no configuration names there, or a run journal that is empty or has no `## State`: `lead`
6. a line on an agent of the task, or a heading of State that holds its number, in another form than `- agent: <id> | <role> | ...` and `### N <title>`, or an ended line that names two agents: `lead`, for every task of a heading that names several (`### 12 and 13`). Write the line in that form, one heading for each task, and run `next` again
7. no Files / modules, or no file named in them: `lead`
8. files shared with a task in flight: `wait`
9. files shared with a row given `begin` above it: `wait`
10. the only criterion is its sub-issues: `lead`
11. lines of the event log that cannot be read, and a round or a `begin` of the task in the others: `lead`, since its rounds are not known. Go by its `- rounds:` line in State
12. three or more rounds, no act of the owner since the last, and that round used: `ask`. A `review` or `fixer` round and a `conflict` round you recorded after `push` are worked in place, so they are used once recorded. A `qa` round, an `owner` round, the round of a revert and a `conflict` round of `test-take` (its event has `"by": "test-take"`, written with `flow.next` on) are used once a `begin`, `test_queue`, `test_take`, `qa`, `reopen`, `review` or `ready` event follows, all but the `qa` round also once `checks` does. So a round `reopen` or `test-take` has just recorded is still to be used, and the row is begun. Known limit: a third `qa` round worked in place with no `begin`, only `checks` after it, counts as still to be used, so the row is begun once more in place of `ask`. With `flow.launch` on and a launch of an author or the fixer recorded for the task, a round of any kind is used by its agent instead, as No round counted twice in [launch.md](../session/launch.md) says; with none recorded, an agent ended `done` with `launch N --ended` uses it too, unless it began before the round
13. no free place, those of the rows given `begin` above it counted: `wait`
14. a task in flight that names no file that can be read: `lead`, naming it
15. a `Slug:` line in another form than `Slug: <slug>`: `lead`
16. no cases or no `Slug:` line, and not small: `design`. Small is what The stages say, but never with a folder, a glob or a path whose last name has no dot; by the count of files a name such as `Makefile` is not small either, since it may be a folder
17. no role fits: `lead`. The role is the one of the `Role: <role>` line, else the one whose folders hold every file; a line that names the role in another form is `lead`
18. else `begin`

The action counts a file at the root of the project (`pubspec.yaml`, `Makefile`) as any other, a folder with or without its last slash as all it holds, and a glob or a `...` as all under the folder before it, so one at the root (`*.json`) as the whole project. A line number after a file (`lib/pause.js:12`) is left out. A code span longer than 300 characters is matched against no pattern: with no slash in it, it names no file. The marks `overlaps` count only paths with a slash, so an action can name an overlap the marks do not. The reason names the row's own paths, never the text of the other task.

A `design` takes no place, and its files hold no other row back. `backlog` is filled when a place is free and no row of `reopened` or `todo` got `begin` or `design`.

## A row in Blocked

The first line that holds decides:

1. the label `on-hold`: `wait`, owner; its blockers are not read
2. its blockers cannot be read, as in line 2 above: `lead`
3. an open blocker: `wait`
4. a question the owner has not answered: `wait`, owner; one that was not asked yet: `lead`
5. no blocker is recorded: `lead`, never `unblock`, since nothing says its wait is over. Record one with `depend`, or go by the comments of the issue
6. every recorded blocker is closed: `unblock`

An issue that cannot be read is `lead` in both.

## What the actions do not see

- A dependency nobody recorded, neither as a blocker nor by a shared file: a task that needs what one in flight still builds. Before a `begin` this one rule of Whether a task can run beside the others still holds: `status N blocked` and a comment naming that task.
- An agent whose line stands outside State, or under no `### N`. Agent lines under a heading in another form (`### Task 12`) count for the task above them, which waits.
- A second task named in the title of a heading (`### 12 Pause, 13 Resume`): only a list of numbers after `###` names several.
- In Files / modules a root folder written as a bare word (`docs`), another root file with no dot in lower case (`gradlew`) than `makefile` and `dockerfile`, and a path outside backticks when another path beside it can be read.
- A torn line of the event log that held the only round or `begin` of a task.
