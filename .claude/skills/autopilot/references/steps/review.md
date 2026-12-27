# Who reviews a change, and the verdict `ready` requires

Read this at step 3 of One task, and when `reviewer`, `verdict` or `ready` refuses over the review. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## The light path

A change of at most 60 added plus removed lines in `git diff --stat origin/main...HEAD`, with no changed path under a role whose `review` is `reviewer`, and none on `securityPaths`, gets no reviewer, whether it is docs, configuration or a script. You read the diff and run the tampering scan of `reviewer.md` yourself. Any other change gets the reviewer. In a team without `testers` a change that touches `ux.paths` gets the reviewer all the same (see [ux.md](../ux.md)).

With `flow.review` off you decide by this rule yourself, and `ready` asks for no verdict. With it on the code decides, by `reviewer N`.

## The setting `flow.review`

The section `flow` of `autopilot.config.json` holds the switches of what the code decides in the flow of a task. `review` is `true` or `false`, `false` when it is not set. It is on when it is true in the configuration of the main folder or in the one on `origin/main`, so a chat alone cannot turn its gate off on its own branch.

With it on, the order of step 3 is:

1. After `push N` run `reviewer N`, and review as it says: `by: "lead"` is you, `by: "reviewer"` is the agent `reviewer`.
2. Triage and post the findings as step 3 says.
3. Post `verdict <pr> pass <head>` for the head that was read, with `--by lead` when you reviewed it, before QA. A round goes back to the author with `verdict <pr> fail <head>`, and the fixed change starts at 1 again.

A rebase, or QA without a change of the code, keeps the verdict (see the patch id under `verdict` in [gates.md](gates.md)).

## `reviewer N`

Takes the branch and the worktree of the task, fetches `origin`, reads the diff `origin/main...HEAD` and answers `{issue, head, by, tier, reason}`. The roles, the `securityPaths`, `ux.paths` and the `testers` are those of the configuration on `origin/main`, never those of the branch. The first rule that holds decides:

| The change | `by` | `tier` |
| --- | --- | --- |
| The configuration on `origin/main`, or the change itself, cannot be read | `reviewer` | `strong` |
| A path of `securityPaths`, in any letter case, or a path git does not print in its plain form | `reviewer` | `strong` |
| A path whose role, the one with the longest folder that holds it in any letter case, has `review` `reviewer` | `reviewer` | `main` |
| A path of `ux.paths`, in any letter case, in a team without `testers` | `reviewer` | `main` |
| A binary file | `reviewer` | `main` |
| Over 60 added plus deleted lines | `reviewer` | `main` |
| Anything else | `lead` | `null` |

A moved file counts by both its names. The tier `main` is the row `reviewer` of Model and effort, `strong` its row for a path of `securityPaths`; `null` is your own review, on your own model.

It refuses with `flow.review` off, when `origin` cannot be fetched, and for a task that was not begun or whose worktree has uncommitted changes.

## `verdict <pr> pass|fail <head> --by lead`

Marks the verdict as yours (`By: lead`), where without the option it is the reviewer's. A pass of the reviewer also satisfies a change you may review; yours never satisfies one the reviewer must review, and never opens a merge by the session, which answers `notReviewed`. The newest verdict counts, whoever gave it, so a `fail` of yours stops an older pass of the reviewer. The option is refused with `flow.review` off, and beside `--ux-report`, since that report is the reviewer's.

## What `ready` requires

With `flow.review` on, `ready`, with `--solo` and on a repeat too, refuses before the checks when no pass verdict covers the current change, by whoever `reviewer N` names or by the reviewer. The refusal names what is missing, who reviews, why, and the `verdict` to post after the review. Never post that verdict without the review. Who must review is worked out anew each time, so a rule that came with `main` can make a pass of yours too little.

The verdict is read once more right before the card is posted, or the board card moved with `--solo`: a `fail` posted while the checks ran keeps the card back.

`retry: true` at either read means only that the verdict could not be read: the signed-in account, the comments, `origin`, the patch or the lines of the change, or, with `flow.review` off in the main folder, whether the configuration on `origin/main` has it on. The reason names which, no card goes out and no new verdict is asked for: call `ready` again, and post nothing. After the checks passed, that call runs none of them again. With `flow.review` on in the main folder a configuration on `origin/main` that cannot be read is no such case: it makes the change one for the reviewer on `strong`, so a pass of yours is refused as too little.

Known limits:

- The code cannot tell that a reviewer agent ran, nor on which tier: any agent of the same account can post a verdict.
- A card already posted for a head runs no gate again; `ready` only finishes its move on the board.
- A small change that turns `flow.review` off is on the light path itself; its card still goes to the owner.
- An account GitHub refuses for good answers `retry: true` too, as does, with `flow.review` off in the main folder, a configuration on `origin/main` that is not JSON: the same reason twice in a row goes to the owner with `ask`.
- Folders of roles that differ in letter case alone count as one: at the same depth the role whose `review` is `reviewer` holds for both, else the deeper one, so on a system that tells the cases apart a deeper role you review can take a path of the other folder.
- With `flow.review` on, a configuration on `origin/main` that git fails to show for a moment makes a pass of yours read as too little, with no `retry`, though the change is yours to review: run `ready` again before you ask for a new review.
