# Begin, move and finish a task

Read this when `begin`, `status` or `finish` refuses, or answers a key its row in the skill does not explain. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## The worktree folder

The worktree folder is `worktrees.folder` of `autopilot.config.json`, beside the main folder; on a machine that sets `AUTOPILOT_WORKTREES_ROOT` it is `<root>/<last segment of worktrees.folder>` instead (`<root>/example-wt` for `../example-wt`), and the host of the run passes the variable to every session.

Two projects on one machine need different last segments of `worktrees.folder`, since one project's `clean` would otherwise list the other's files and leftovers.

The value must be an absolute path, `""` counts as unset, and a value that is not absolute, a `worktrees.folder` that ends in `.` or `..`, or a folder that is, holds or sits inside the main folder makes `begin`, `qa-folder`, `ready`, `clean` and the close of a merged task refuse with a reason naming the variable, making and removing nothing.

## `begin N <role>/<slug>`

Opens or reopens the task's worktree in the worktree folder, under `AUTOPILOT_WORKTREES_ROOT` when it is set (never `--here`, which is a chat working alone's);

a branch git already has in a worktree elsewhere, as one made before the variable was set, is reopened there and removed there by its merge, and a folder at the path that git of this project does not register is refused with its path and left as it is;

a record git keeps of the branch whose folder is gone is removed, that record alone, and the worktree made in the worktree folder, while a locked one, one whose path holds something that is not a folder, or another branch's or a detached record at the path, is refused with its path and left as it is;

a branch that stands only on origin, at the very commit its newest pull request was merged with, is refused with `Branch <branch> was merged with pull request #<pr>: begin the task on a new branch, such as <branch>-2.` and nothing is made: begin the task on that new branch, which starts at `origin/main` (when GitHub does not answer, the branch opens from origin as before);

writes the task's `### N` block in State with its `- branch:` and `- worktree:` lines, and sets the card to In progress and its Agent to the role of the branch prefix when that is an option of the field; prints its `path` and, when it set the Agent, `agent`.

With merges by the session on (`autoMerge.enabled` true in the configuration on `origin/main`), new work begins only under a plan the owner agreed. The tasks are gathered into plans before the work, as [plans.md](../next/plans.md) says. A task outside the newest agreed version of its plan is refused before the places are counted: `ok: false`, `unplanned: {code, plan, version}` (`plan` and `version` only when a version was agreed) and a `reason` that says what to do, with nothing made, moved or logged. The codes are those of `plan --task N`:

- `noPlan`: the task has no parent of this repository with an agreed plan. Put it under a parent with a Plan section and send that with `plan <parent> --propose`.
- `notInPlan`: it was linked, or unlinked, after the newest version was agreed. Propose the plan again, or put the task into another plan.
- `planChanged`: the Plan of the parent changed since. Put the agreed text back, or propose again.
- `criteriaChanged`: the Done when of the task changed since. Record a more exact wording with `plan <parent> --refined`, put the agreed text back, or propose again.
- `taskChanged`: its Role, Slug or Owner paths line changed since. Put the agreed line back, or propose again.

Work begun before goes on without a plan: the branch given to `begin` stands here or on origin as last fetched, or the issue has the label `reopened`. When GitHub does not say whether the task is in a plan, the answer is `ok: false` with `retry: true` and nothing changed: call `begin` again. `begin --here`, and a project whose configuration on `origin/main` has no such setting or cannot be read, ask for no plan.

Before it makes anything it counts the tasks whose rows stand in the four columns that hold a place (see The board), from the roadmap rows, which `next` brings in step with the cards: past the limit of tasks at once it answers `ok: false`, `full: true`, `atOnce` and `holding: [{issue, title, status}]` (the tasks that hold the places) and changes nothing, also with `--here`; begin it when one of them leaves those columns. A task whose own row already stands in one of them goes on.

A `full` answer after `next` named a free place means a row is not yet in step with its card: run `next` again, which brings the rows in step, and then `begin`. A set number that cannot be read leaves the configured one and adds `warning` to the `full` answer.

A roadmap that cannot be read answers `ok: false` with `retry: true`: call `begin` again. With no service set up (a project or a chat that has none) nothing is counted, `begin` goes on and its answer carries a `warning` saying so. Call `begin` one at a time.

## The task notes

The working memory of a task is `<worktree>/.scratch/task-notes.md`, defined in the author agents. Every fresh author is pointed at it. You read only its Status, and only when an agent died without a usable report. `reviewer` and the testers do not read it. It is never committed and it goes with the worktree when the task merges; when the worktree cannot be removed, the merge deletes the file itself.

## `status N <backlog|todo|progress|review|readytest|test|blocked|cancelled> [--test-on <Desktop|Mobile|Both|none>]`

Moves the card to that column; Ready for test and Cancelled also clear the Agent, and a failed clear shows as `agent: {ok: false, reason}` in the result.

`--test-on` also sets the field `Test on`, and a failed set shows as `testOn: {ok: false, reason}` while the card still moves.

`readytest` puts the task in the testers' queue: it logs what the task needs (the flag, or without it the device levels of the issue's cases and the changed paths) and sets `Test on` to what no counting pass covers; when passes cover all of it the card goes on to In review with `status: "review"` and `next: "ready"`;

`cancelled` also marks the `in use` entries of the ledger of this project with that `task` `left` and answers `ledger: {ok, marked}`; with ok: false and a reason the ledger is as it was: note it under Open items of the journal and go on.

## `finish N --evidence-file <file>`

Ends a finished task whose pull request did not close its issue (`stillOpen`, or a parent of `parentsDone`), once its criteria are proved: posts the file as the evidence on issue N, closes the issue, moves the card to Done with its Agent cleared (an archived card is not written: `card` names the column it stays in, beside `cardArchived: true`), removes the row, clears the handed-over mark and marks the ledger, and answers `{ok, issue, commented, closed, card, agent, row, ledger}`.

It refuses, changing nothing, a card waiting for the owner; on the branch of the `begin`, an open pull request, a newest one closed without a merge, or no pull request while the branch holds a commit beyond `origin/main` (a begun task whose branch has no pull request and no such commit, such as a release task whose work is a tag, is finished, and a branch gone everywhere holds none; a task with no `begin` skips this, but a card of the work columns with no `begin` is refused as at work, unless it is a parent whose parts are all closed); a worktree still there, which `git worktree remove <path>` with no force takes when it holds only ignored files such as `.scratch/`; and a criterion of the Done-when still `- [ ]` (a lone bullet on sub-issues counts as ticked when they are all closed): tick it with `edit-body` and call again.

Known limit: the commits are counted on the local branch when it exists, so commits pushed to `origin/<branch>` from another clone, with no pull request, are not seen and the task is finished; reopen the issue to take it back.

A write that failed answers `retry: true` with `done`: call it again, nothing is posted twice.

A repeat on a finished task answers `already: true` and does only what a cut call left undone (the journal event, the Agent clear, the row, the ledger). A missing number or file, or an empty file, is refused first.
