# The UX report and the learned rules

Read this for a task that changes what a person sees or does in a user interface, and when an inconvenience is found. The rules and the part of each role are in the skill [ux-rules](../../ux-rules/SKILL.md). The gate and its refusals are in The section `ux` and the UX report of [steps/gates.md](steps/gates.md).

## When it applies

The gate is on when `autopilot.config.json` has a section `ux`. A task needs a UX report when its change touches a path of `ux.paths`: before the work judge by the Files / modules of the issue, after it by `git diff --name-only origin/main...HEAD` in the worktree. Without the section no step asks for a report and `--ux-report` is refused, but the skill `ux-rules` and the learning of rules below still hold for a UI change.

The project's own files are `ux.profile`, `ux.rules` and `ux.platform`, by default `docs/ux/profile.md`, `docs/ux/rules.md` and `docs/ux/platform.md`.

## Briefs

The brief of the test designer, of the author, of the reviewer and of a tester names the skill `ux-rules`, its part of it and those three files. An author who writes the cases of a small task takes the test designer's part too. A tester starts with no card, so its brief says that all this holds for a card whose change touches `ux.paths`.

The brief of whoever writes the report asks for one line for each rule, both the general ones of the skill and the learned ones of the file `ux.rules`, on the branch and on `origin/main` together.

## Who tests and who reviews

- In a team with `testers`, a change that touches `ux.paths` goes to the testers with `status N readytest --test-on <Desktop|Mobile|Both>` (or another value the step takes, never `none`), whatever the `review` of its role.
- In a team without `testers`, it always gets the `reviewer`, on the light path too. With `flow.review` on, `reviewer N` names it too (see [review.md](steps/review.md)). The reviewer takes the part of `qa` as well. The Lead writes no report.

## The report

One line for each rule, in one of these forms:

```
UX-01: pass
UX-03: pass: the list jumped before this task too, see the Backlog issue
UX-05: fail: the save error says only "failed"
UX-06: not checked: nothing in this change removes data
```

A note after `pass` or `fail` follows a colon. `not checked` always has its reason.

`fail` is for what the task changes or makes worse. An older inconvenience becomes a Backlog issue, named in the note of the line.

## Passing it

Put the lines you got into a file, one file for each tester group or for the reviewer, such as `<worktree path>/.scratch/ux-desktop.txt`, and give the step its absolute path, since the step runs from the main folder.

- **With testers.** Each tester writes the lines of its group in its report. Once you have triaged it, pass them with `test-done <group> N pass|fail --ux-report <file>`. A pass is refused without them. Only the testers' reports count here: the reviewer's findings are ordinary findings, with no report file.
- **Without testers.** The reviewer returns the lines with its findings. Pass them with `verdict <pr> pass|fail <head> --ux-report <file>`, at the Lead review.

You never edit the state of a line: `fail` stays `fail` and `not checked` stays `not checked`. You may add the number of the Backlog issue to a note. When a step refuses the report because a line is missing or has no reason, do not fill it in yourself: start a fresh agent of the same kind with the card, the head and the rules that are missing (tell a tester not to run `test-take`), and add its lines to the file. A refusal has no code, only a `reason`: do what it says.

## A fail

A `fail` sends the task back to its author as a bug of the task, and rule 3 of Fix or known limit in [quality.md](quality.md) does not apply to it, since the gate refuses it. With testers, record `test-done <group> N fail --ux-report <file>` and `reopen N "<bugs>"`, as for any bug. Without testers, record `verdict <pr> fail <head> --ux-report <file>`, then `round N review` and the author. The fixed change needs a new report.

When you find a `fail` wrong, or older than the task, do not change it and do not pass the report: start a fresh agent of the same kind with the card, the head, that line and your reason (tell a tester not to run `test-take`), and have it judge that rule again. Its line takes the place of the old one in the file.

When the report was already recorded, the way depends on the step. Without testers, pass the corrected file with `verdict` again. With testers a second `test-done` of the group is refused, so the group tests again: when nothing else failed, do not `reopen` the task, wait until every tester on the card has its `test-done`, and run `status N readytest --test-on <Desktop|Mobile|Both|Browser>`. Name every group the task needs, not only this one: the flag replaces what the task needs, and a group whose pass still counts is skipped by itself. Then start the group's tester as usual, `test-take` included, with the line and your reason in its brief. Either way the newer report replaces the older one.

## Rules not checked

A `not checked` rule never counts as passed. Each goes to the owner with its reason. The answers of `test-done`, `verdict` and `ready` hold them in `ux.notChecked`. The owner's card shows only their count, so put the IDs and the reasons into the summary of `ready`; when `ready` posts no card (`merge: "session"`), say them in the chat.

A report holds for the change it was given on: a plain rebase keeps it, any other change to the branch needs new reports.

## A found inconvenience becomes a rule

An inconvenience may come from the owner, a tester, the reviewer or yourself. Decide whether it holds only for this project or for any project.

**For this project.** The rule goes into the file `ux.rules` of the project (by default `docs/ux/rules.md`), in the pull request of a task, never into the skill. The author of the task writes it, so name it in the brief. A rule is a heading or a list item that starts with `UX-P<number>:`, with the colon and the next free number, then why it holds, a bad example and how to check it:

```
## UX-P<number>: <the rule in one line>

Why: <what goes wrong for the person>

Bad: <an example of the inconvenience>

Check: <what to do and what must be seen>
```

Commit it before the final report, since any later commit asks for new reports. From that commit on, the report has a line for the new rule too. When the task is already past its report and is not coming back, put the rule into the pull request of the task that fixes the inconvenience.

**For any project.** Ask the owner with `ask --new "<title>" "<question>" "<option>"... --ru-question "<question in Russian>" --ru-option "<option in Russian>" ...`, which does not hold the task. Until the answer the rule stays in the project's file, written as above. After a yes, send it to the live session of the kit (find it with `ListAgents`, write with `SendMessage`). With none, file it as an issue in the repository `autopilot-kit.lock.json` names as `source`, with an `## Origin` section: the project, your role, what was seen, the issue or pull request it arose from and the date. That text may be public: no path, name or account of the owner's machine in it.
