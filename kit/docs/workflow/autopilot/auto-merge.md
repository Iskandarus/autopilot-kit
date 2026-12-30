# Merges without the owner's press

A project may let the session merge the pull requests of a feature plan the owner agreed, instead of the owner pressing Merge on a card. The press in the bot stays a supported way: every pull request a rule refuses goes to the owner on the usual card. The steps are in [SKILL.md](../../../.claude/skills/autopilot/SKILL.md); the answers of `ready`, `merge` and `baseline` are in [gates.md](../../../.claude/skills/autopilot/references/steps/gates.md), and the answers of `plan` in [owner.md](../../../.claude/skills/autopilot/references/steps/owner.md).

## The setting

The section `autoMerge` of `autopilot.config.json` has `enabled` (default `false`), `maxChangedLines` (default 800 changed lines of code, see [the size limit](#the-size-limit)), `ownerPaths` (a list of paths or `folder/` entries, none by default), `generated` (a list of path patterns of generated files, none by default) and `agreedSecurityPaths` (default `false`, whether a plan may agree [security paths](#agreed-security-paths)). Only the configuration committed on `origin/main` counts, never the one a branch carries. A project with no `autoMerge` section merges as before, and one whose section has `enabled: false` merges as before too, with the owner's card naming the `off` rule.

## A feature plan

The plan of a feature is agreed with the owner before any of its work is merged without the owner's press. The parent issue holds a `## Plan` section with four sub-headings, each with text under it: `### Implementation`, `### Limits`, `### Decisions` and `### Trade-offs`. The tasks are the sub-issues of the parent; each has a `Role:` line (a role name), a `Slug:` line (lowercase words joined by hyphens) and one `## Done when` section that is not empty.

A task's branch is `<role>/<slug>` from its two lines. The agreement hashes the Plan section of the parent and, for each task, its Done when section and its Role and Slug, so an edit after the agreement takes that part out of the plan, but for a Done when [made more exact](#a-task-made-more-exact) before the work.

A task may also have one `Owner paths:` line, `Owner paths: kit/.claude/skills/, kit/docs/workflow/test-cases.md`: the files and whole folders of `autoMerge.ownerPaths` it will change. The owner sees them with the plan and agrees them before the work, so the session may merge changes to them; a task without the line names none. An entry is never wider than an entry of `autoMerge.ownerPaths`, and a path of the floor cannot be agreed. A path of `securityPaths` cannot either, unless [`autoMerge.agreedSecurityPaths`](#agreed-security-paths) is `true`.

### Before the work begins

With merges by the session on, a plan is agreed before the work begins, not only before the merge. `begin` refuses a task that is not in the newest agreed version of a plan: it answers `unplanned` with one of the codes `noPlan`, `notInPlan`, `planChanged`, `criteriaChanged` and `taskChanged` and a reason that names the way on, and makes, moves and logs nothing. A feature goes by its own plan, and single tasks stand under a parent made for their batch; `next` lists in `toPlan` the tasks to send, and the session gathers them as [plans.md](../../../.claude/skills/autopilot/references/next/plans.md) says.

These begin without a plan: work begun before (its branch `<role>/<slug>` stands here or on origin as last fetched, or the issue has the label `reopened`), the revert of a red main, `begin --here`, and every task of a project whose merges by the session are off. The refusal keeps the order of the work; what protects `main` stays the check of `merge`.

## The agreement

Both ways post the same record on the parent, `Plan agreed: version <n>`, with who agreed, when, the hash of the plan and one line per task. Only an unedited comment of the signed-in account in exactly that form counts. A task joins the plan only through a new agreement, which is a new version, or [split out](#a-task-made-more-exact) of an agreed one. The line of a task with owner paths ends with them, and a change of that `Owner paths:` line takes the task out of the plan too. When the owner was shown some of them as [security paths](#agreed-security-paths), the record ends with one more line that names those, `Security paths: kit/svc/`.

- In the chat: `plan <parent> --agreed-in-chat --ru-file <file> --judged <file>`, run only on the owner's own words in the session's chat that agree that plan. A hosted session is refused ([why](#why-a-hosted-session-is-refused)). The step then sends the plan in Russian to the bot, as the same page as `--propose` and with no card, so every agreement is seen outside the session. When a task names owner paths, the page goes to the bot first, and the agreement is recorded only after the bot took it.
- In the bot: `plan <parent> --propose --ru-file <file> --judged <file>` sends the plan in Russian as one page and then a card with each task's role, slug and title. The page has short texts and the paths that merge without a press at the top, the details folded under them and the whole text of the plan and of each Done when at the bottom. The file of `--ru-file` holds the translation, the short texts and the hashes of the English texts it was made from; the file of `--judged` is the word of a separate reviewer that the short texts leave out and change nothing the owner decides on, and without it nothing is sent. A service that takes no files gets the whole text in notices instead. The owner's Agree posts the record over the English texts, and `next` lists it in `plansAgreed`. Not yet comes back in `plansDeclined`.

`plan --task N` says whether task N is in the newest agreed version. The details of the steps, their refusals and their known limits are in [owner.md](../../../.claude/skills/autopilot/references/steps/owner.md).

### A task made more exact

The test design comes after the plan is sent and before the work, and it often makes a vague criterion exact: "refuses a bad input" becomes "refuses an empty input with the code badInput". `plan <parent> --refined --judged <file> --ru-file <file>` keeps such a task in the plan with no new press, and a task split out of it before the work joins the same way. In place of the bare hash the owner is guarded by this:

- a fresh reviewer, who wrote neither the wording nor the work, found the new text the same as the agreed one, and in doubt says it is not. The comparison is always with the agreed text, never with an earlier rewording;
- the code refuses it when the work on the task or on a part split out of it that the judgement leaves out has begun, a closed or unlinked part too, when the Plan, the Role, the Slug or the Owner paths changed, and when there are fewer criteria than agreed, those of the tasks split out counted;
- the bot gets the old text, the new text and the reason in Russian first, and only then the record `Plan refined: version <n>, change <n>` is posted on the parent, trusted by the same rule as an agreement.

A dropped criterion, new behaviour, a new task and any change after the work began go to the owner as before. A refinement lifts no path the agreement does not lift for that task, and a task split out has the role of its source and no owner path beyond the source's. A task with no agreed source does not join, as there is no agreed text to compare it with. When the owner objects to one, the session puts the agreed text back and the agreement holds as it was; a new agreement ends every refinement before it. It works in a hosted session too, since it takes no word of the owner from the chat.

The reviewer can be wrong, and then the owner sees it in the bot instead of being asked. That is the price of one agreement for a whole feature.

### Why a hosted session is refused

The owner can write into the chat of a hosted session, but nothing a step can read there proves that the words are the owner's:

- Claude Code records the prompt a host gives on the command line like one typed in the window, with `origin.kind: human` in the transcript, as measured on 2.1.310. The entries of agents and tool results can be told apart by their origin, the host's prompt cannot.
- The transcript is a plain file of the same user, and no entry of the kit's deny list keeps the session from writing it.
- The host contract has no message that carries the owner's words, and what a host puts into the environment of a session is there for the session to read and copy.

So `plan <parent> --agreed-in-chat` under `AUTOPILOT_HOST` always refuses, before it reads the plan, the file or anything of the chat, and names the way that works: `plan <parent> --propose --ru-file <file> --judged <file>` sends the whole plan to the bot, the owner presses Agree there, the service keeps the press, and `next` records it. Words of agreement in such a chat are a reason to send the plan to the bot, never an agreement.

Known limit: the refusal holds a session that keeps the rules, it is not a wall. `AUTOPILOT_HOST` is a variable of the session's own environment, and a step run with it empty counts as the editor chat's.

## The rules of `merge`

`ready` checks these rules once every gate passed, and `merge N <pr>` checks them again before it merges. The first one broken refuses with its `code`, and `ready` then posts the usual card with the rule's line for the owner.

| Code | The rule |
| --- | --- |
| `off` | `autoMerge.enabled` is true on `origin/main`, and the local `origin/main` is the commit `git ls-remote origin refs/heads/main` names |
| `paused` | merges by the session are not paused after a red main |
| `notOwnBranch` | the pull request targets `main` of this repository, from the branch `<role>/<slug>` of the task, not from a fork |
| `notInPlan` | the task is in the newest agreed version of a plan, or split out of a task of it by a refinement |
| `planChanged` | the Plan section of the parent is as it was agreed |
| `criteriaChanged` | the Done when of the task is as it was agreed, or as its newest refinement holds it |
| `taskChanged` | the Role, Slug and Owner paths lines of the task are as they were agreed |
| `ownerPath` | no changed path is an owner path (below), but for the paths of `autoMerge.ownerPaths`, and with `autoMerge.agreedSecurityPaths` those of `securityPaths` the owner was shown as such, agreed for this task with its plan |
| `outsideRole` | every changed path is inside the folders of the task's role in the configuration on `origin/main` |
| `tooLarge` | the added and deleted lines of code are at most `autoMerge.maxChangedLines` ([the size limit](#the-size-limit)), and no file is binary |
| `openQuestion` | no question of the task is open |
| `rounds` | the task has had fewer than 3 rounds |
| `notReviewed` | the head has a pass verdict of the reviewer on its patch; one of the Lead (`By: lead`, with `flow.review` on) counts for the owner's card alone |
| `caseRemoved` | every case ID the tests of `origin/main` name, in the test case folders of the configuration, is named at the head too |

A rule that cannot be read answers `unread` (with `retry: true` for the pull request itself), and the revert of a merge has the shorter rules below.

## The size limit

`autoMerge.maxChangedLines` limits the added and deleted lines of code, 800 when the project sets no number. A number a project sets limits lines of code only too. A moved file counts under both its paths.

These files do not count, by the configuration on `origin/main`, never the one a branch carries:

- **tests**: a path that matches `testCases.folders`. A pattern that is a whole folder leaves out everything in it, code included, so a project that keeps both in one folder names its tests by their suffix (`<folder>/**/*<suffix>`);
- **documents**: a path inside `form.docs.folder`. With no `form` section nothing is a document;
- **generated files**: a path that matches `autoMerge.generated`, for example `"generated": ["app/lib/gen/", "app/lib/**/*.g.dart"]`.

Every other file counts, a test helper outside those patterns and a `.md` file outside the documents folder included, since a skill or a prompt is behaviour. A binary file is refused wherever it is, because its lines cannot be counted.

So a change of only tests, documents or generated files has no size limit. Every other rule still holds for it: the agreed plan, the owner paths, the folders of the role, the review and the cases of `origin/main`. The refusal and the owner's card name the changed lines of code, the limit and the lines that do not count. For a binary file both name its path, and the refusal the limit too.

The default comes from the sizes of merged tasks that change code, measured on two projects that use the kit, the kit itself and a Flutter app:

| Sample | Code lines, p50 / p75 / p90 | All lines, p50 / p75 / p90 | At most 200 lines in all | At most 500 / 800 / 1000 lines of code |
| --- | --- | --- | --- | --- |
| the kit, 157 tasks | 109 / 295 / 578 | 366 / 670 / 1127 | 32% | 89% / 96% / 97% |
| the kit, the newest 60 | 171 / 404 / 798 | 432 / 899 / 1828 | 33% | 78% / 90% / 93% |
| the app, 169 tasks | 187 / 701 / 1865 | 919 / 2431 / 5908 | 9% | 71% / 78% / 81% |
| the app, the newest 60 | 373 / 1176 / 2399 | 1768 / 4868 / 7784 | 0% | 60% / 65% / 70% |

- Most lines of a well tested task are tests, so a limit over all lines refuses it and lets a poorly tested one through.
- 800 is the 90th percentile of the newest tasks of the kit and about twice the median of the newest ones of the app.
- 1000 would let only 1 to 5 points more through, and the largest tasks go to the owner's card either way.

## The floor of owner paths

A path only the owner merges is any of these, on `origin/main`'s configuration and kit lock; a rename counts by both names, and a path git does not print in its plain form counts as one:

- the floor of the kit, which no configuration lowers: `autopilot.config.json`, `autopilot-kit.lock.json`, every file the lock lists, `CLAUDE.md`, `.claude/`, `.github/`, `.mcp.json`, `.gitignore` and the hooks folder;
- every path of the `securityPaths` of the configuration;
- every entry of `autoMerge.ownerPaths`.

An agreement lifts the last kind, and with [`autoMerge.agreedSecurityPaths`](#agreed-security-paths) the second too, only for the task it names: an agreed folder covers every file inside it, an agreed file only itself, in exactly the letter case agreed. The lists of `origin/main` at the merge decide, so a path that joined the floor after the agreement waits for the owner's press, and so does one that joined `securityPaths` and that the owner was not shown as a security path.

## Agreed security paths

`securityPaths` picks the strong test design and review of a change, and it keeps the change for the owner's press. With `"agreedSecurityPaths": true` in `autoMerge` on `origin/main` a project keeps the first and lets the owner agree the second with a plan. Without the key, or with `false`, a security path always waits for the press.

- A task names its security paths in the same `Owner paths:` line. An entry may be one of `securityPaths` or lie inside one, and it needs no entry of `autoMerge.ownerPaths`.
- An entry that only holds a security path is refused at the plan. When several entries of `securityPaths` name a file, each of them has to hold the agreed entry: `kit/svc/` does not lift `kit/svc/a.pem` while `**/*.pem` is a security path too.
- The floor is never lifted, also when `securityPaths` lists a path of it.
- The page names the tasks with security paths in a marked block near its top, and the paths inside each task; its caption names those tasks too. The card, and the notices where they go out, start the title of such a task with a mark, and a line of its own under the title names the security paths the session will merge without a press.
- The record names in its line `Security paths:` the paths the owner was shown so, on the page and on the card, and the merge lifts a security path only by an entry of that line. A path agreed as an ordinary owner path that joins `securityPaths` later, or that `origin/main` listed there before this computer fetched it, waits for the press: agree the plan again, which writes a new version with the line. A new plan the owner has not agreed, or has declined, changes nothing.
- The review stays the strong one: `securityPaths` itself does not change, so `reviewer N` and the tiers of the author and the test designer are as without the key, and a verdict of the Lead does not count for a merge by the session.

Known limits:

- The verdict comment does not say which model reviewed, so `merge` proves a pass of the reviewer, not that the reviewer was the strong one.
- A kit older than the key refuses a configuration that holds it, so a project updates the kit first and sets the key after.
- A record edited or deleted on GitHub no longer counts, and the version before it counts again, with the security paths it named. To withdraw a security path, take it out of the `Owner paths:` line of the task.

## The step `merge N <pr>`

`merge N <pr>` squash-merges the pull request pinned to the head `ready` approved (`merge: "session"` in its answer, with no card), labels it `auto-merged`, logs `merged` with `auto: true`, tells the owner in the bot and answers `merged: true`. A head or a `main` that moved since `ready` refuses with `retry: true`: call `ready` again. It never merges twice.

The one permission a project gives it is the entry `Bash(node scripts/autopilot/skill.mjs merge *)` in the `allow` list of its settings, naming the step. The kit adds no `allow`, and `gh pr merge` and `gh api` stay denied to sessions, so the step is the one way a session merges. The full answer is under `merge N <pr>` in [gates.md](../../../.claude/skills/autopilot/references/steps/gates.md).

## A red main, the pause and the revert

When `baseline` finds `main` red and a merge by the session is among the merges since the last green commit, it acts by what it finds:

- the one merge since green is the session's own: `baseline` opens a pull request that reverts it from a `revert/` branch, and the session merges that pull request with `merge <issue> <pr>` at once, with no `ready`. It checks only `off`, `paused` and `notARevert` (the pull request is one commit that is the exact inverse of the session's own merge of that task). Owner paths agreed with the plan are put back this way too, with no press. The task opens again in Todo with `reopened`;
- more merges since green, a revert that conflicts, or a red main after a revert: merges by the session are paused and the owner is asked once, in the bot, on an issue of its own. While paused every `ready` posts the card with the code `paused`.

`automerge` shows the pause. `automerge resume` asks the owner again when the question is not open and never lifts the pause: only the owner's answer Resume in the bot does, and the next `next` then lists `mergesResumed: true`. The pause lives in the run state, which nobody edits by hand. See `baseline` in [gates.md](../../../.claude/skills/autopilot/references/steps/gates.md) and `mergesResumed` in [answers.md](../../../.claude/skills/autopilot/references/next/answers.md).
