# The testers and their steps

Read this when `testersToStart` names a group, when a tester returns, and when `test-take`, `test-done`, `test-on`, `qa-folder` or `reopen` refuses. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## The testers

The testers are the `agent` of each group of `testers` (the groups are `desktop` and `mobile`), one per group, and at most one of each group runs at a time; what they share is in `docs/workflow/autopilot/testers.md`. A project has one `deviceCheck`, and its kind serves one group of testers, so testers of two groups that each need a device at once is a known limit.

- **Starting one.** When `next` names a group in `testersToStart`, start that group's tester in the background with no card in the prompt: its first step is `test-take <group>`, which picks the card by a rule in code (half-checked cards first, then the order of arrival, only a card that still needs the group), brings the branch onto `origin/main` and pushes it, moves the card to In test and names the tester in Agent. With nothing to take, the tester ends. Both groups may take one card, and Agent names the agent for both groups.
- **A conflict.** A card whose branch conflicts on that rebase goes to Todo with the `reopened` label, the author's role in Agent and a `conflict` round, and the next card is handed out: `begin` it with its branch and start the author to rebase.
- **Finishing.** When a tester returns, triage its report (step 4 of One task) and run `test-done <group> N pass|fail`. A pass takes the group off `Test on`: with the other tester still on the card it stays In test and Agent names that tester; with a group left and nobody on it the card goes back to Ready for test; with nothing left it goes to In review with the author's role, for `ready`. A fail with the other tester on the card answers `waitFor`; once both are done, `reopen` once with both reports.
- **Which verdicts count.** A verdict counts after the task's latest `reopen` while the task's own diff, `origin/main...HEAD` by its patch id, a hash of every byte of the change, is the one it was given on, or while the head is the very commit it names. A rebase that keeps the diff keeps the verdicts; a change to the task's code clears them, one of whitespace alone too, and so does a rebase on a main that changed one of the three lines beside the change; the next `status N readytest` then sets `Test on` back to all the task needs. A verdict an older kit recorded holds a patch id of another kind, so it counts only for the commit it names. A fix is checked again by both groups. In a project with the section `ux`, a pass of a change that touches its paths covers its group only with that group's UX report of the change, so `status N readytest` queues a pass given before the section was on, or whose report was lost.
- **After a stop.** `next` puts a card in In test whose latest `test_take` is older than this session's start back in Ready for test with what is left (`requeued`), so no card stands in In test for good. The verdicts stay in the journal, and the task's `- tests:` line in State says what passed and what is left.

## Step 4 of One task, in full

4. **QA**, when the change touches a path of `testCases.desktopPaths` or the issue asks for a device check: after the Lead review passes, `status N readytest`, with `--test-on <Desktop|Mobile|Both>` when you decide it, otherwise the step takes it from the device levels of the cases; then start the testers as The testers says. A task that needs no group goes on to step 5.

Triage each tester's report as it comes, naming for each bug its part of the rule in Fix or known limit of [quality.md](../quality.md) (`rule 1`, `rule 2`, `rule 3` or `none`): a bug of a case or criterion is a fail; one outside the cases but inside the criteria gets a new case with the next number on the issue and a test first, and is a fail; one outside the task becomes a Backlog issue and does not fail the task; one against a case goes to the owner with `ask`.

Record the verdict with `test-done <group> N pass|fail`. When it answers `waitFor`, the other tester is still on the card: wait for its report and its `test-done`. When it answers `failed`, `reopen N "<both reports: bugs, steps, evidence, case IDs>"`, which puts the card in Todo with the `reopened` label and records the one `qa` round; the task goes back to step 1 when an author place is free, before any new row. When it answers `next: "ready"`, every need has a pass: the card is in In review with the author's role in Agent, and step 5 follows with no new Lead review. A change to a role with no testers to run alone skips QA.

## `qa-folder <group> <commit>`

Places the tester group's QA folder `qa-<group>` in the worktree folder (under `AUTOPILOT_WORKTREES_ROOT` when it is set) at the commit, detached, and prepares its builds; a folder there that git of this project does not register is refused with its path and nothing in it changes; prints `path`, `head` and `created`.

## `test-take <desktop|mobile>`

The tester's own first step (see The testers): hands out the next card the group can check and answers `{ok, issue, head}`, or `taken: null` when the group's place is taken or nothing waits for it; `conflicts` and `skipped` name the cards it passed over.

## `test-done <desktop|mobile> N <pass|fail>`

Records your triaged verdict of that group's tester as the `qa` event and moves the card on; refuses, changing nothing, a card not In test or a group not on it (see The testers).

With `--ux-report <file>` the tester's UX report goes in with the verdict. In a project with the section `ux`, a pass of a change that touches its paths is refused without one, as is a pass whose change the main folder cannot show; a fail needs none. Any other word after the verdict is refused with the usage. The lines of the report, its faults and the keys `ux` and `noRulesFile` of the answer are in The section `ux` and the UX report of [gates.md](gates.md).

## `test-on N [Desktop|Mobile|Both|none]`

Sets the card's field `Test on`, clears it with `none`, or with no value prints what it holds as `testOn` (`null` when empty).

## `reopen N "<bugs>"`

QA's bugs as a comment on the issue, the `reopened` label, the card to Todo with its Agent cleared. It refuses while a tester is still on the card (`waitFor`). After failures from `test-done` it also sets `Test on` back to all the task needs and records the `qa` round itself, one for both groups.

## The rounds two steps record

Run `round N <kind>` before you start that agent, every time, except the two rounds steps record themselves: `reopen` records the `qa` round after `test-done` failures, and `test-take` the `conflict` round of a card whose rebase conflicts (its answer names it in `conflicts`, with `capped: true` at the cap).
