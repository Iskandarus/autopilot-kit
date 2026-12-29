# The checks, the push, the verdict and `ready`

Read this when `baseline`, `push`, `checks`, `verdict` or `ready` refuses, or answers a key its row in the skill does not explain. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `baseline`

Runs the checks once on `origin/main` in the main folder and records a green commit; the log is in `<git-common-dir>/autopilot/logs/`. With a `remote` section in the configuration it runs the form check and each `cheap` check locally first, then each heavy check where `checks.runOn` (`local`, `cloud` or `hybrid`) and its mark `local` send it: in the cloud on the commit of `origin/main` with no place on the processor, or here in a place, and answers `remote` unless the mode is `local` (see [references/remote-checks.md](../remote-checks.md)); without one its checks and order stay as they are and it takes no place.

On a commit recorded green, or one a passed `ready` gate covers, it answers `result: "skipped"` and runs no check, with `coveredBy` as in `start` for the second.

`stateNotKept` beside a result says the result holds and was not recorded (see A mark that was not kept).

On a red main, when the configuration on `origin/main` names `autoMerge` and a merge by the session is among the merges since the last green commit, the answer stays `result: "fail"` and adds `red: true` with one of these:

- `revert: {pr, url, branch, issue, reverts}`: that merge was the one since green and the session's own, so `baseline` pushed one commit that undoes it to `revert/<slug>` and opened pull request `pr`, which reverts pull request `reverts` of task `issue`. Run `merge <revert.issue> <revert.pr>` at once, with no `ready` (see `merge N <pr>`). With `issue: null` the issue the reverted pull request closes could not be read: run `baseline` again, which reuses the open pull request and reads it once more.
- `paused: true` with the `reason` (more merges since green, a revert that conflicts, a red main after a revert): merges by the session are paused and the owner is asked once on an issue of its own (`issue`, or `askFailed` with why not). Every `ready` then posts the card with the code `paused`: report it and wait for the owner, whose Resume in the bot lifts the pause (`mergesResumed` in `answered` of `next`). `automerge` shows the pause; `automerge resume` asks the owner again when the question is not open and never lifts it.
- `paused: false` with the `reason`: the pause could not be kept, or whether a merge by the session turned main red could not be told; report it.

With no merge by the session since green the answer is as before.

## `push N [--title "<title>" --body-file <file>]`

Sends the task for review in one call. Takes the branch and the worktree from the task's `begin` event and refuses, changing nothing, when there is no such event, the worktree is on another branch or has uncommitted changes, the branch has no open pull request and the call lacks `--title` or `--body-file`, or `origin/<branch>` holds commits the branch never held.

Otherwise fetches, rebases on `origin/main` when the branch is behind, pushes only the task's branch (`-u` until it tracks its own remote branch, `--force-with-lease` when what was pushed has been rewritten, never `main`), opens the pull request into `main` with the title and the file's text or reuses the open one and leaves its body alone, and moves the card to In review; prints `pr`, `url`, `rebased`, `pushed` and `created`.

`missingCases` names the `unit` and `integration` cases of the issue that no committed test carries by its ID, the ones `ready` would refuse. It is a warning, since partial work is pushed before a question to the owner too. When the work is done, run `round N fixer` and send the author back with those IDs before the review and the testers, so no verdict or test pass is given twice. `casesUnread` holds the error when the issue could not be read: the push stands, and `ready` looks at the cases again.

A rebase that conflicts is aborted, and the answer is `ok: false` with `conflict: true` and the `files`, the worktree and both branches as they were. Run again with nothing new it pushes and opens nothing.

## `checks N`

Runs the checks `ready` would run (the form check, `checks.always`, and the `checks.areas` whose paths changed against `origin/main`) in the task's worktree, taken from its `begin` event (or the main folder of a chat working alone), at lowered priority, and records the run with its tree, commit, each check's command, exit code, duration and log in `<git-common-dir>/autopilot/checks/N.json`; the log is `logs/checks-N-<sha>.log`. Refuses, running nothing and recording nothing, a worktree with uncommitted changes (ignored files, and files whose line ends alone changed, do not count).

It is the one command for a full run, `node scripts/autopilot/skill.mjs checks N`, called as it is with no `resources.mjs run` around it and in the background, since it may wait for its turn; it goes remote or local by the project's configuration. The form check and each `cheap` check run locally first.

With a `remote` section each heavy check then runs in the cloud on the commit of the worktree with no place on the processor, and the answer carries `remote` (see [references/remote-checks.md](../remote-checks.md)); without one or with `checks.runOn` `local`, for a check marked `local`, and from the first check the cloud gives no verdict on, each heavy check takes an exclusive `cpu` place of its own (a check marked `local` and `short`, or `short` alone in the mode `local`, a short one first, but not after the cloud fell back, see references/remote-checks.md), as in `ready` (`what` `checks N: <check>`).

With `checks.runOn` `cloud` a check with no verdict ends the run instead, with `ok: false`, no record and nothing heavy run here.

Started by `resources.mjs run cpu`, directly or through any shell or npm between, it runs its local checks in the place of that run and takes none; a place taken with `join` is no such place, so release it before the call, or `checks N` waits behind it.

Every check runs, also after one that failed; a failed check answers `ok: false` naming it, and the run is still recorded. A place the queue does not give, or a signal during the part that uses the cloud, answers `ok: false` and records nothing: call it again, after the fix when the reason also names checks that had failed by then.

## `verdict <pr> pass|fail <head> [--by lead]`

Posts the review verdict on the pull request as a fixed comment (`Review verdict`, `Head`, `Patch`, `By` lines) for the head the reviewer read, with the patch id of that head against `origin/main`, fetched first.

The newest verdict of the signed-in account counts, and only for the head it names or while the pull request's change has that patch id, so a plain rebase keeps it and any other change, one of whitespace alone too, needs a new review. The patch id is a hash the kit takes of every byte of the change, its paths and modes too; a verdict an older kit posted holds one of another kind, so it counts only for the head it names. A rebase on a main that changed one of the three lines beside the change needs a new review too. Known limits: the line numbers are not in the id, so the same edit moved to another place of the file with the same lines around it keeps the verdict; a text file that `.gitattributes` marks `-diff` counts by its whole content, so a main that changed other lines of it needs a new review. Of the signed-in account's comments the four exact lines, unedited, are a verdict; verdict lines only, or any own comment edited after posting and newer than the newest unedited verdict, are a verdict with no patch, which needs a new review; any other comment is not a verdict.

With `flow.review` on, `--by lead` marks the verdict of the Lead's own review, which counts for the card alone (see [review.md](review.md)); with it off the option is refused with the usage.

Any other result or head is refused with the usage, and a failed fetch is refused, each posting nothing.

With `--ux-report <file>` the reviewer's UX report goes in with the verdict (see The section `ux` and the UX report). A report that is refused stops the step, and nothing is posted or kept. When only the comment fails, the report is kept and the answer says so: call `verdict` again.

Known limit: a verdict comment that was deleted is not seen, so the older pass on the same patch counts again; the verdict is posted again with `verdict`.

## The section `ux` and the UX report

The optional section `ux` of `autopilot.config.json` turns the gate of the UX reports on; without it no step asks for a report, and `--ux-report` is refused.

| Field | Holds | Default |
|---|---|---|
| `paths` | the paths of the UI, in the form of the paths of an area | none, required |
| `profile` | the project's profile for the UX rules | `docs/ux/profile.md` |
| `rules` | the rules the project learned | `docs/ux/rules.md` |
| `platform` | the project's way to check a platform | `docs/ux/platform.md` |

The report is a text file with one line for each rule of `.claude/skills/ux-rules/SKILL.md` and of the file `rules`, both read at the commit the report is for and on `origin/main` together, so a branch cannot take away a rule it is judged by: `<ID>: pass`, `<ID>: fail` or `<ID>: not checked: <reason>`, with a note after `pass` or `fail` in the same form. In the file `rules` a rule is a heading or a list item that starts with its ID (`UX-P...`), with a colon or nothing after the ID. A heading or list item that starts with an ID in another form (bold, a checkbox, text with no colon, a numbered ID in lower or mixed case such as `ux-P02`) is refused by file and line, and text or fenced code that only mentions an ID is no rule.

The Lead passes it with `--ux-report <file>`: the lines of a tester to `test-done`, those of the reviewer to `verdict`; who writes them and when is in [ux.md](../ux.md). Every fault is named in one answer and nothing is recorded: a rule with no line, twice or unknown, an unknown state, `not checked` with no reason, another line, a `fail` with a passed verdict, or rules that cannot be read. A record of earlier reports that cannot be read is refused with its path, since a new report would write over what the others say. The answer holds `ux`, the number of `rules` and those `notChecked` with their reasons, and `noRulesFile` when the file `rules` is not in the commit.

It is kept by the patch id of the change, as a verdict is: a plain rebase keeps it, also when it brings a new learned rule, any other change needs a new one, and a newer report of the same group, or of the reviewer, takes the place of the older one. A report an older kit kept is not found by the new patch id: give it again.

Known limits: the code cannot see whether a report is true; a `fail` given after the gate was passed is not looked at again, also while the checks of `ready` still run; a chat alone with its branch in the main folder is judged by the `autopilot.config.json` of that branch, so it can turn its own gate off, as it can its `checks`; a card posted before the section was turned on stays; and the owner's own merge on GitHub asks for no report.

## `ready N <pr> "<summary in Russian>" [--ru-title "<title in Russian>"]`

Refuses first, with nothing read, run or forgotten, a summary over 3000 characters or a `--ru-title` over 300, the limits of the service, naming each with its length (counted without the spaces around it, an emoji as one). `--solo` takes neither text and sends no card, so none of the refusals of a card below is its own.

Then refuses at once, before any gate, a pull request whose head is not a 40-character lowercase commit: the card names that head, and the service merges only it. Then refuses (in this order) a pull request not open or conflicting, a worktree whose commit is not the head of the pull request, a head without the current `origin/main`, an unticked item in the pull request description, a unit or integration case with no test, a change of the paths of `ux` with no UX report or with a `fail` in one, with `flow.review` on a change with no pass verdict of whoever reviews it (see [review.md](review.md)), and failing checks (the form check, `checks.always`, and the `checks.areas` whose paths changed; a check the record of `checks N` shows green, run locally or in the cloud, for the same clean tree, which is also the pull request head's, under the same checks configuration, is not run again and is named in `reused` of the answer and the `ready` event).

While GitHub still shows another head than the one last pushed, it reads the pull request again up to 3 times, 5 s apart, before its gates.

For a change that touches a path of `ux.paths` it takes the reports on the current patch id: only the testers' in a team with `testers`, the reviewer's too in a team without them and with `--solo`. A `fail` in any report, whoever gave it, refuses. The answer then holds `ux`, and the card says how many rules were not checked, on a line of its own after the summary; a rule counts when any of the reports leaves it unchecked. A merge by the session posts no card, so there only the answer says it.

Every gate that needs no processor comes first: the pull request and its head, `origin/main`, the description, the cases, the UX report, the review verdict, the form check and each check marked `"cheap": true`, so such a refusal answers at once and takes no place in the queue.

With a `remote` section, a clean worktree whose tree is the pull request head's sends each heavy check left to the cloud instead, one after another or side by side as `checks.cloudAtOnce` allows (see references/remote-checks.md), with no place on the processor, and answers `remote` (see [references/remote-checks.md](../remote-checks.md)); a check marked `local`, and one the cloud gives no verdict on with every check after it, takes the place described next, as does every check with `checks.runOn` `local`, while with `cloud` a check with no verdict ends `ready` with `ok: false` and no card.

Only then each heavy check left takes an exclusive `cpu` place of its own (a check marked `short` a short one first) in the machine's queue (holder `AUTOPILOT_RESOURCES_HOLDER`, else the project name, `what` `ready N <pr>: <check>`), one after another in the order of the configuration, claimed for the minutes its passing runs give (see [references/quality.md](../quality.md)); it runs there into the same log, its place kept by a heartbeat however long it runs and released the moment it ends, so the queue moves between checks, and the first check that fails ends `ready` with no further place.

Never wrap `ready` in `resources run`: it then refuses at once, since its own place would wait behind its wrapper forever.

A queue that cannot give a place (its state file not JSON, its lock held too long) answers `ok: false` naming it and the check the place was for, with no further check run and no card.

Otherwise it reads the pull request once more: when the head GitHub shows, or `origin/<branch>` here, is no longer the commit the checks passed on, it answers `ok: false` naming both commits, posts and moves nothing, and the next `ready` checks the new head. With `flow.review` on it then reads the verdict once more too. Else it posts the ready card with Merge, Send back and Skip, naming as `head` the commit the checks passed on, so the owner's Merge merges that commit or is refused with `head_moved`, then the card to Waiting for owner (with `--solo` only the move, after the same read).

When every check passed but the pull request or, with `flow.review` on, its verdict could not be read again, the issue's URL and title could not be read, the service did not take the card for a reason that can pass (no answer, 408, 429 or a 5xx) or the state file could not be written before the post, it answers `retry: true`, and the next `ready` on the same pull request head runs every other gate again but no check and takes no place; a new head, checks run in a worktree that was not clean at that head, another checks configuration, a mark of the passed checks that was not kept, a completed hand-over or the owner's press on a card or question of the issue runs the checks again.

When the service refuses the card with a 422 that names its `head`, it answers `ok: false` with no `retry`, marks nothing sent and moves nothing: tell the owner, since a card without its head is never sent instead.

When the service refuses the card with any other 4xx but 408 and 429, or the summary passes 3000 characters only with the lines `ready` adds to it (the UX rules not checked, the rule of a merge by the session), it answers `ok: false` with no `retry` too, marks nothing sent and moves nothing: the same card is refused again, so fix what the `reason` names, shorten the summary for the second, and call `ready` again. The checks that passed are kept as after a `retry: true`, so that call runs none of them again on the same head. When it names the token or the address (401, 404), no text of the card helps: tell the owner in the chat, and call the same `ready` again once that is put right.

The summary and the title go only to the bot, which speaks Russian; GitHub keeps English.

## `merge N <pr>`

When the configuration on `origin/main` names `autoMerge`, `ready` (not `--solo`) checks the rules of a merge by the session once every gate passed. When all hold it posts no card, moves nothing, keeps the head it checked with the commit `git ls-remote` names for main, and answers `merge: "session"` with that `head`: run `merge N <pr>` next. When one fails it posts the usual card with the rule's line in Russian at the end of the summary and answers `sessionMerge: {code, reason}` (`unread` when a rule could not be read). Every `ready` of the pull request whose own words are not refused forgets the kept one first, whatever the head, and keeps it again only when it passes; one that cannot forget it, or without `--solo` cannot read it, answers `retry: true`. Without `autoMerge` on `origin/main` nothing of this happens.

The rules, in order, each refusing with its code: `off` (the setting is off on `origin/main`, or the local `origin/main` is not the commit `git ls-remote origin refs/heads/main` names or that cannot be read: fetch and call `ready` again), `paused` (merges by the session are paused after a red main, see `baseline`), `notOwnBranch` (a base other than `main`, a fork, or not the `<role>/<slug>` of the issue's Role and Slug lines), `notInPlan`, `planChanged`, `criteriaChanged` and `taskChanged` (as `plan --task N` answers, `noPlan` read as `notInPlan`), `ownerPath` (a changed path only the owner merges, unless it is one of `autoMerge.ownerPaths`, or with `autoMerge.agreedSecurityPaths` one of `securityPaths`, that the task's `ownerPaths` in the agreed plan cover, a security path only by an entry its `securityPaths` there name too, see `plan` in [owner.md](owner.md)), `outsideRole` (outside the folders of the role on `origin/main`), `tooLarge` (more added and deleted lines of code than `autoMerge.maxChangedLines`, 800 unless set, or a binary file anywhere; the files in `testCases.folders`, `form.docs.folder` and `autoMerge.generated` on `origin/main` do not count, every other file does), `openQuestion`, `rounds` (3 or more), `notReviewed` (no pass verdict of the reviewer on the patch of the head; one marked `By: lead` does not count, and the comment does not say which model reviewed) and `caseRemoved` (a case ID the tests of `origin/main` name and the head's do not, both read in the test case folders of the configuration on `origin/main`).

`merge` answers `merged: true, before: true` and sends no merge for a pull request already merged; when it was the session's own merge at the kept head whose answer was lost, it first adds what did not go yet, the label, the event and the notice, each once. A pull request merged while no merge by the session was asked is never labelled. Else it refuses with `retry: true` a head other than the kept one and a main that moved since it was kept: call `ready` again. Then it checks every rule again and refuses with its `code`, then refuses a head no `ready` kept. Only then it squash-merges pinned to that head (GitHub's 409 answers the head reason), labels the pull request `auto-merged`, logs `merged` with `auto: true`, tells the owner in the bot and answers `merged: true` with the `sha`; a pull request or a rule it cannot read answers `code: "unread"`, with `retry: true` for the pull request; `labelNotAdded` or `told: false` name what did not go. The next `next` ends the task as merged on GitHub. `gh pr merge` and `gh api` stay denied: `merge` is the one way.

A pull request from a `revert/` branch is the revert `baseline` opened, and `merge` takes it with no `ready`: after a fetch it refuses with `off`, with `paused` while merges by the session are paused, and with `notARevert` unless the pull request is one commit on `origin/main` whose tree is that commit's parent with a merge undone, the merge the session made of task N from its branch with the label `auto-merged`. Then it merges and tells the owner as above, logs `reverted` instead of `merged`, opens task N again in Todo with `reopened`, logs a round `revert`, comments once on N, and answers `reverted` (the pull request it reverted), `rebaseTold` (the open tasks whose branch holds the merge, told to rebase) and `blocked` (those whose `Blocked by` line names N, now blocked by it). `notDone` names each step that failed; `merge` of the same pull request again does what is left, each once.

Known limit: when the answer of the merge is lost and a `ready`, or the `next` that ends the task, runs before `merge` is called again, the label `auto-merged`, the event `merged` with `auto: true` and the notice are never made; the merge stands and the card goes to Done.

Known limit: after a merge whose request failed with no 4xx answer of GitHub, a merge the owner makes on GitHub at the same head before `merge` runs again is labelled and told as the session's.

Known limit: GitHub pins the head of the merge but not main, so a main that moves in the seconds between `git ls-remote` and the merge is merged unchecked.

Known limit: the pause of merges by the session after a red main lives in the run state, so a session that deletes that state by hand lifts it, which only the owner's Resume in the bot is meant to do.

## Step 5 of One task, in full

5. **The owner.** Done means: every case passes, every criterion has evidence, the checks are green on a head with the current `origin/main`, every finding is triaged, no deviation or question is open, the branch merges cleanly, and the description carries the cases table and the ticked "Done" list.

After a rebase, a conflict or a newly failing test is classified (a bug of this task, of earlier merged code, a brittle test, a contradiction) as in the reference; an agreed case is never edited or skipped without the owner.

Then, on the clean worktree after the last commit and after `push N` (whose rebase changes the tree when `origin/main` moved), `checks N`, and `ready N <pr> "<summary in Russian>"` right after it, so `ready` reuses the checks that passed instead of running them a second time; the author runs `node scripts/autopilot/skill.mjs checks N` as its one full run before its hand-back, which `ready` reuses while the tree stays the same. `ready` sends the summary only to the bot and puts the card in Waiting for owner.

If it prints `"ok":false`, back to step 1 with what it names (a card refused for its length or by the service needs no change of the branch: do what the `reason` says, and call `ready` again when it asks for that); a head of the pull request that moved while the checks ran goes there too, since nobody reviewed or checked that commit (a push from another clone is first brought into the worktree with the `git merge --ff-only` the next `ready` names).

With `"retry":true` the checks passed and only the pull request or its review verdict could not be read again, the service could not take the card now or the board did not move it to Waiting for owner (the answer names the card), so call `ready` again later: it runs no check again and posts the card only when none went out, so the owner gets no second Merge card. A review verdict that could not be read before the checks answers `retry` too, with nothing run yet (see [review.md](review.md)).

The owner presses Merge and the service merges; the next `next` tidies up after it. Send back puts the task in Todo with the `reopened` label.
