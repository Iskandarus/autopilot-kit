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
- `design`: start the `test-designer` for the cases, the `Slug:` line or both, as step 1 of One task says; the row is begun by a later answer.
- `begin`: run `begin N <by>/<slug>` and start that role. When the reason says so, write the `Slug:` line first, or have the author write the cases first.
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

1. its dependencies cannot be read: `lead`
2. an open blocker: `block`
3. a question the owner has not answered: `wait`, owner; one that was not asked yet: `lead`
4. an agent of the task whose `- agent:` line in State has no `| ended`: `wait`, that agent. When no such agent runs any more, end its line and run `next` again
5. no Files / modules, or no path of a folder in them: `lead`
6. files shared with a task in flight: `wait`
7. files shared with a row given `begin` above it: `wait`
8. the only criterion is its sub-issues: `lead`
9. three or more rounds, no act of the owner since the last, and that round used: `ask`. A round `reopen` or `test-take` recorded is still to be used until a `begin` or a `test_queue` event follows it, so such a row is begun
10. no free place, those of the rows given `begin` above it counted: `wait`
11. no cases or no `Slug:` line, and not small: `design`. Small is what The stages say; a folder in Files / modules is never small
12. no role fits: `lead`. The role is the one of the `Role:` line, else the one whose folders hold every file
13. else `begin`

A `design` takes no place, and its files hold no other row back.

## A row in Blocked

The first line that holds decides:

1. the label `on-hold`: `wait`, owner
2. its blockers cannot be read: `lead`
3. an open blocker: `wait`
4. a question the owner has not answered: `wait`, owner; one that was not asked yet: `lead`
5. no blocker is recorded: `lead`, never `unblock`, since nothing says its wait is over. Record one with `depend`, or go by the comments of the issue
6. every recorded blocker is closed: `unblock`

An issue that cannot be read is `lead` in both.

## What the actions do not see

- A task in flight with no Files / modules: `warning` names it, and what overlaps it is not known. Look at that task before you carry out a `begin`.
- The label `on-hold` on a row of Todo, which `todo` lists as before.
- A task a row needs that is recorded neither as a blocker nor by a shared file: Whether a task can run beside the others still holds.
