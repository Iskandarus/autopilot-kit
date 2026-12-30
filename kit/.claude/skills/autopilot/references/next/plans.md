# The plans before the work

Read this when an answer of `next` holds `toPlan`, `plansAgreed` or `plansDeclined`, when a row has the action `plan`, and when a task has to be worked on at once but is in no plan. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

With merges by the session on (`autoMerge.enabled` true in the configuration on `origin/main`) new work begins only under a plan the owner agreed, so the tasks are gathered into plans and sent before they are begun. With merges off `next` gives no `toPlan` and no `unplanned`, `begin` asks for no plan and the work starts as The loop says: a feature plan can still be agreed, but no task waits for one. Work begun before and the revert of a red main need no plan.

## Making a batch

Take the tasks from `toPlan` of `next` ([rows.md](rows.md) says what it lists).

- A feature goes by its own plan: the tasks under its parent are sent with that parent. Write the parent's Plan section when it has none.
- Single tasks go under one parent of the batch, made for it.
- A plan holds at most 20 tasks, closed sub-issues counted, since the card takes no more. More tasks are several plans.
- Never add to an agreed batch, nor to one whose card waits, and never move an agreed task. A task `toPlan` names under such a parent, and that neither the agreement nor the waiting card held, goes into a new batch: `subissue <new parent> <task> --replace`. The one exception is a task split out of an agreed one before the work on it begins: it is linked under the same parent and joins its plan by `--refined` (see While it waits).
- A task the waiting card held stands in `toPlan` again when its text or the parent's Plan was edited since. It is not moved: put the text back, or propose the same parent again.
- A task whose text changed since its agreement is not moved: its `code` says what changed, and [begin.md](../steps/begin.md) what to do.

Before a plan is sent, each of its tasks has a `Role:` line, a `Slug:` line, one `## Done when` section and, when it will change files of `autoMerge.ownerPaths`, or of `securityPaths` with `autoMerge.agreedSecurityPaths` on, an `Owner paths:` line that names them ([owner.md](../steps/owner.md)). Write what is missing with `edit-body` after you read the issue, the slug of a small task too.

The parent of a batch is an issue with two sections and nothing the owner did not ask for:

- `## Plan` with exactly four parts, each with text: `### Implementation` (what each task does), `### Limits` (what the batch leaves out, and the tasks that come on a card anyway), `### Decisions` (what you decided and the owner should weigh) and `### Trade-offs` (what is given up).
- `## Done when` with the one line `- [ ] All sub-issues are closed.`, so `unplaced` gives the parent no row and `start` lists it in `parentsDone` once its tasks are closed.

Make it with `gh issue create --title "<English title>" --body-file <file>`, link each task with `subissue <parent> <task>`, and put its card on the board with `status <parent> backlog` (`row: false` is expected there). It gets a card and no roadmap row, so never `place` it, and no milestone.

In Limits name the tasks that will come as a card all the same, though they are in the plan: a task that changes a file the kit always leaves to the owner (`autopilot.config.json`, the kit lock and the files it lists, `CLAUDE.md`, `.claude/`, `.github/`, `.mcp.json`, `.gitignore`, the hooks folder), a path of `securityPaths` while `autoMerge.agreedSecurityPaths` is off, or a file of `autoMerge.ownerPaths` or `securityPaths` that no `Owner paths:` line of it names, and a task you expect another rule of `merge` to stop, as one over the size limit or one that changes files outside the folders of its role.

## When it is sent

Send the plans at the first `next` with `toPlan`, before any `begin` of that answer. Send each with `plan <parent> --propose --ru-file <file> --judged <file>`: the Russian file and the judgement of its short texts are those of [owner.md](../steps/owner.md) and The short texts of a plan in [quality.md](../quality.md). In the editor chat `--agreed-in-chat` takes its place only on the owner's own words.

One card goes after another while the answer has `toPlanLeft`: run `next` again and send what `toPlan` lists then, so that every task that can be taken is sent before the work begins. Send again when a later `next` has `toPlan`. A task in an agreed plan begins as soon as the cards are sent, whatever other plans wait for.

A task the owner wants at once, or one found in the middle of the work, gets a plan of its own: a new parent with that one task, made as above, sent at once and agreed by one press. It is never added to a batch that was sent.

## While it waits

Use the wait for the design of the tests: `test-designer` for the tasks of the sent plan, as Test design before `begin` in [quality.md](../quality.md) says. A small task still gets its cases from its author after `begin`.

Leave the Done when, the `Role:`, `Slug:` and `Owner paths:` lines and the parent's Plan as proposed: after an edit the row is `open` again, and an Agree on the card sent does not cover what was edited. Cases, Files / modules, Suggested tier and dependencies go into the body as usual. A more exact Done when, or a split, goes on the issue as a comment (`comment N --body-file <file>`); after the agreement and before `begin` put it into the issue and record it with `plan <parent> --refined` (Refining an agreed task in [quality.md](../quality.md)).

The owner's Agree comes in `plansAgreed` of `next`, which records it; an entry with `recorded: false` is put right by proposing again. Until then:

- in the editor chat, once nothing else can move, start the background `wait` and end the turn;
- a hosted session with nothing it can begin, no agent running and no task of its shift open ends with the closing line `nothing_left` and starts no `wait`: the press wakes the host, and the session it starts records the agreement. Each plan sent counts in `handedOver` ([batches.md](../batches.md)).

## A decline

Not yet comes in `plansDeclined` as `{plan}`, and the rows of the plan are `declined`. An entry `{plan, recorded: false, reason}` is a press on an older card: the newer card still waits, and there is nothing to ask or change.

A declined plan is not sent again as it stands. Ask what to change with `ask --new "<title>" "<question>" "<option>"...`, naming the plan and its tasks. When the answer comes, change the Plan or the tasks as it says, propose the plan again and close the issue of the question. The other plans and their tasks go on.
