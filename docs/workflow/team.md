# The team

The team works when the owner asks for it, and when the autopilot runs (the `autopilot` skill in an editor chat, or a host of runs). Any other chat works alone, as `CLAUDE.md` says. How the autopilot runs the team is in [autopilot.md](autopilot.md); this file holds the rules of the team itself.

## The Lead

The main chat is the Manager and the Lead. It talks with the owner, takes the next rows of the roadmap, splits them, opens a worktree for each task, hands the work to the subagents in `.claude/agents/`, reviews it, pushes the branch and opens the pull request. It writes no change itself and never starts an agent that is not a role of `.claude/agents/`.

Only the main chat creates worktrees and branches. A subagent does not push, open a pull request or merge. The owner merges, squash only, by the press in the bot; or the session merges through the kit step `merge N <pr>` under a feature plan the owner agreed (rules in [auto-merge.md](../../kit/docs/workflow/autopilot/auto-merge.md)).

## The roles

- `core` writes `kit/` and is the only one who does: the kit's scripts and their tests, its skills, git hooks and seed files, and the manifest autopilot-kit.json. Why: the kit is one tree of Node scripts that change together, so it has one writer.
- `ops` writes `scripts/` and `.githooks/` and is the only one who does: the kit installed at the root for this repository's own autopilot, moved to each new tag after a release, and the release tag itself. Why: the autopilot of this repository runs from the kit installed at the root, which every release moves to the new tag.
- `docs` writes `docs/` and is the only one who does: README.md, the design notes and measurements under docs/ and the workflow docs. Why: the owner's rules keep reasoning, measurements and history in docs/, never in the code or in CLAUDE.md.
- `test-designer` proposes test cases before the work and reads only.
- `reviewer` reads the diff, runs the checks and the tampering scan, and reports.
- `fixer` applies the mechanical findings of a review round, on the small model.

## Choices not taken

- A tester on a throwaway project: the owner keeps the offline tests and the live checks as the proof of the kit for now.
- A formatter or a linter: the kit keeps no dependency, and either would bring a package manifest and its folder of packages.
- A role for .github/: its one workflow only runs the tests, and the owner does not rely on the checks that run on GitHub.
- A decisions file for the product's behaviour: the kit has no server and no app of its own, so common and lead hold its decisions.

## Worktrees and parallel work

Each task has its own worktree under `../wt/<role>-<slug>`, and the main folder stays on `main`. Every author of the task works in that worktree and `reviewer` checks it.

Several tasks run at once: at most three authors. A task starts beside the others only when it needs nothing that is still in flight and touches none of its files.

## Statuses

Statuses live on the GitHub Project board: Backlog, Todo, In progress, In review, Ready for test, In test, Waiting for owner, Blocked, Done, Cancelled. A task sent back is Todo with the `reopened` label. When no Todo task can start, the Lead takes the next unblocked Backlog task in the roadmap's order; an issue with `on-hold` or an open blocker is never taken. An issue whose author is outside the repository's people (its `author_association` is not `OWNER`, `MEMBER` or `COLLABORATOR`, and the author is not the signed-in account) is held and named to the owner, and becomes a row to take only when the owner sets the label `owner-released`; the Lead never sets that label. An edit of the body after the label, by anyone but the signed-in account, holds the issue again until the owner sets the label again, since GitHub names only the last editor of a body and the kit judges that editor alone. One issue goes the whole way; no issues are opened for review or testing.

## The order of a change

1. Test design: `test-designer` proposes the cases and the Lead writes them into the issue ([test-cases.md](test-cases.md)). In a small task the author writes them first into its notes, and the Lead checks them and writes them in before the author codes.
2. The author commits in the branch and the pull request opens.
3. The Lead review: `reviewer` posts its findings as a comment on the pull request; a round of mechanical findings only goes to `fixer`.
4. The owner presses Merge in the bot, or the session merges under an agreed feature plan ([auto-merge.md](../../kit/docs/workflow/autopilot/auto-merge.md)). This project has no testers: the cases are proven by the tests the checks run.

Findings go back to the author on the same branch, and the change goes through the Lead review again. A reopened task is taken before any new one.

## A failed step

An agent that cannot finish a step hands back one `Failure` block with a category the Lead acts on; the keys, the categories and the reasoning are in [failure-block.md](autopilot/failure-block.md).

## Questions for the owner

Questions go to the owner in the chat; under the autopilot they go to the Telegram bot. Each carries the options and a recommendation, and work goes on with whatever does not depend on the answer. They are written in Russian; the issue keeps English.
