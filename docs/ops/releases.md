# Releases

A release is a tag of the kit; every project installed from the kit moves to it with `kit.mjs update`. Tags are named `v<major>`, `v<major>.<minor>` and `v<major>.<minor>.<patch>`, and the rules for the numbers are in [CLAUDE.md](../../CLAUDE.md). There are two kinds of release: the planned one, cut on `main`, and the urgent one, cut on a branch of the last release. The owner decides only the number and the time of a tag; everything else here is decided by the team.

## How a release is planned

The next release is planned right after the last one is out, so that a fault or an idea that turns up later has a place to wait.

- **The plan.** The Lead proposes to the owner the theme, the list of tasks, the number and about when. The owner agrees, and the agreement stands as a comment on the plan.
- **The plan is a parent issue** "Release v13: <theme>" on the board. Its body holds the theme, the number, about when and the part of the time left free. Its list is its sub-issues, linked with `node scripts/autopilot/skill.mjs subissue <plan> <task>`. Its one Done-when bullet is that its sub-issues are closed, so that `start` names it in `parentsDone` when the list is done, which is the moment to ask the owner for the tag. The last sub-issue is "Release the kit as v13", the task of `ops`.
- **The milestone marks the list on the board.** When the plan is proposed, the Lead makes the milestone `v13` with the theme as its description and the date as its due date: `node scripts/autopilot/skill.mjs milestone --create v13 --description "<theme>" --due 2026-12-31`. It answers `{ok, number, title, url}`, or `already: true` when a milestone with that title exists, closed ones too; the due date is stored as `2026-12-31T00:00:00Z`. Each task of the list gets it, as it is linked to the plan: `node scripts/autopilot/skill.mjs milestone <task> v13`. A title with no milestone is refused, since nothing is made implicitly, and `milestone <task> --clear` takes the milestone off. The owner sees the tasks of a release on board 16 through its Milestone field and a saved view filtered by the milestone; the owner turns the field and the view on once, by hand, as the team cannot make a view. No step closes a milestone yet.
- **The list is closed.** A new task enters it only when one of about the same size leaves for the release after. The move is `subissue` for each of the two and one comment on the plan that names what replaced what. The milestone follows the swap: the task that leaves goes to the milestone of the next release with `milestone <leaving task> <next milestone>`, or is cleared with `milestone <leaving task> --clear`, and then `milestone <entering task> <milestone>` gives the milestone to the one that enters.
- **A patch release has its own milestone.** An urgent fix is planned as `v12.1.1` with a milestone of that name, made and set the same way, so the tasks of the release it delays keep theirs.
- **Room for faults.** About a fifth of the time of a release is left free. An ordinary fault that does not fit waits for the next release.
- **The date moves, the list does not.** An urgent fix (below) delays the date of the plan and takes nothing out of it.

## What is urgent

A fault is urgent when it is one of three things:

- the owner's data, questions or answers get lost;
- a team cannot work and there is no way round;
- a secret leaks, or money is spent for nothing.

Everything else is an ordinary fault and waits for its release. When in doubt, the Lead asks the owner and says in plain words what is lost or spent.

## A planned release

Done by `ops` in a worktree on a branch of its own, `ops/<slug>`, from the task "Release the kit as v13", after the owner's yes to the number and the time.

1. Check that `main` holds every fix of the branch of the release before. The command is `git cherry -v origin/main origin/release/v12.1 v12.1`, with the number of the last release in the place of `v12.1`; with no such branch there is nothing to check. A line that starts with `-` is in `main` by its content. For a line that starts with `+` (a pick that had a conflict), the commit named by its `cherry picked from` line must be in `main`; `git log -1 --format=%B <the commit of the line>` shows the message, whose last line names that commit: `git merge-base --is-ancestor <that commit> origin/main` answers with exit code 0, or the pull request of the pick says why `main` does not need it.
2. Check the commit that gets the tag as a merge is checked, no more and no less: the form check and the tests that run on this computer only (the check `node --test (this computer only)`) run here, and the full suite runs in the cloud on that commit; `node scripts/autopilot/skill.mjs checks <task>` runs all three. A passed gate counts in place of a new run when the tree of the commit equals the tree of the gate's head. No full suite runs on this computer for a release. This leaves one thing uncaught: a test that runs on both systems but fails only on Windows is not caught before a tag, as it is not before a merge.
3. Run the form check by hand when step 2 was covered by a gate: `node kit/scripts/check-repo-form.mjs`.
4. Cut the annotated tag on `main`, after the owner's yes: `git tag -a v13 -m "Kit release v13"`. The first line of its text says what the release is; a released tag is never moved.
5. The main chat pushes the tag: `git push origin v13`.
6. Move the install of this repository to the new tag, on a branch of its own through a pull request: `node scripts/autopilot/kit/kit.mjs update --ref v13`. It rewrites the kit files at the root and `autopilot-kit.lock.json`, and is never done by hand; the commit holds the files it changed and the lock.
7. Propose the plan of the next release, as above.

## An urgent release

An urgent fix goes ahead of the queue and out as a patch release of its own, cut from the last release with nothing of the next one in it. It goes to `main` too, or the fault comes back with the next release. The branch for the urgent fixes of a release is `release/v12.1`, made from the tag `v12.1`; it is the only one for that release, and every fix goes on top of the one before, so that each patch holds all the patches before it (`v12.1.2` has the fix of `v12.1.1`) and none gets lost. Never make a second branch from the release tag.

1. **The fix to `main` first.** It is a usual task ahead of the queue: `begin`, the review, `ready`, and the owner merges it into `main`. The gates know only `main`, so nothing of them changes.
2. **The branch.** `ops` makes it at the first urgent fix of a release, or takes the one that stands, in a worktree of its own: `git worktree add -b release/v12.1 ../wt/release-v12.1 v12.1`, and for a later fix `git worktree add ../wt/release-v12.1 release/v12.1`. The branch is pushed as it grows and never forced.
3. **The pick.** `git cherry-pick -x <the squashed commit of the fix on main>`; `-x` writes the line `cherry picked from commit ...` that the check before a planned release reads.
   - A pick with no conflict is the change the owner has merged already and needs no second pull request.
   - A pick that conflicts, or a fault that `main` no longer has, goes through a pull request into `release/v12.1`, which the owner merges on GitHub; its text says why.
4. **The checks.** On the head of the branch, the very commit that gets the tag: the checks of steps 2 and 3 of a planned release.
5. **The tag**, after the owner's yes to the number and the time: `git tag -a v12.1.1 -m "<what was repaired>" -m "Needed by: <who the fault harms>. Others may wait for the next planned release."`. The first line says what was repaired, and one line says whom it is for. The main chat pushes the branch and the tag.
6. **The second urgent fix** goes the same way onto the same branch, on top of the first, and gets `v12.1.2`.
7. **Who updates.** Only the projects the fault harms move to the patch release; the others go straight to the next planned one. `start` of a project names every newer tag, and the team files the task to move to it. Nothing of the kit reads the text of a tag yet, so the first step of that task is to read it: `git fetch --no-tags <source> refs/tags/v12.1.1`, where `<source>` is the `source` of the project's `autopilot-kit.lock.json`, and then `git cat-file -p FETCH_HEAD`, which prints the text and leaves no tag in the project (`git ls-remote` gives no text). When the fault does not harm the project, the Lead closes the task. This repository moves its own install the same way as in step 6 of a planned release, when the fault harms it.

The branch ends when the next planned release is out: nothing more is picked onto it. It stays on GitHub, as the tags do.
