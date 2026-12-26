# The autopilot

The autopilot is the team of [team.md](team.md) run by the kit's steps (`node scripts/autopilot/skill.mjs <step>`) with the owner away. The `autopilot` skill describes the loop the Lead follows; this file holds what is this project's own: the stages a change goes through, the models, and why.

The owner answers through the Telegram bot of the autopilot service ([docs/ops/service.md](../ops/service.md)), presses Merge there (or agrees a feature plan there, under which the session merges through the kit step `merge N <pr>`: [auto-merge.md](../../kit/docs/workflow/autopilot/auto-merge.md)), and reads the roadmap with `/roadmap`.

## The stages

| Task | Test cases | Review | Testers |
| --- | --- | --- | --- |
| A docs change: `docs/`, `README.md` | `test-designer`, or the author when small | the Lead, on the light path | none |
| A small change to scripts or configuration | `test-designer`, or the author when small | the Lead, on the light path | none |
| A change to `kit/` | `test-designer`, or the author when small | `reviewer` | none |
| A change to `scripts/` and `.githooks/` | `test-designer`, or the author when small | `reviewer` | none |
| A change to `docs/` | `test-designer`, or the author when small | `reviewer` | none |
| A change to a security path | `test-designer` on opus | `reviewer` on opus | none |

A task is small when its issue's Suggested model is Haiku or its Files / modules name at most two files. Why: a test designer for a two-file change costs more than it finds, and the Lead checks the cases a small task's author writes before the work starts.

## The light path

A change of at most 60 added plus removed lines, with nothing on the security paths, gets no reviewer: the Lead reads the diff and runs the tampering scan of `.claude/agents/reviewer.md` itself. Any other change gets the reviewer. With `flow.review` on, `reviewer <issue>` answers who reviews the committed change by the same rule; with it off, the Lead applies the rule itself. Why: a reviewer on a ten-line docs fix costs a whole agent and finds nothing the Lead would miss.

## Security paths

- the service client of the kit
- the push of branches and the opening of pull requests
- the install and update of the kit into a project
- the removal of worktrees and builds
- the git hooks the kit ships

A change to any of these gets the `reviewer` and the `test-designer` on opus, whatever its size.

## Models

| Agent | Model | Effort |
| --- | --- | --- |
| An author or `test-designer`, issue's Suggested model Haiku | `haiku` | `low` |
| An author or `test-designer`, Sonnet, or no Suggested model | `sonnet` | `medium` |
| An author or `test-designer`, Opus | `opus` | `high` |
| `fixer` | `haiku` | `low` |
| `reviewer` | `sonnet` | `medium` |
| `reviewer` on a security path | `opus` | `high` |

An author of a task that names a security path runs on opus whatever its Suggested model.

Why: the Lead's choice of model is most of the cost of a run, and the strongest model pays off only where a mistake is costly.

## Rounds

A round is any pass of a task back to an agent after its author's first hand-back: after a review, a fixer pass, the owner's send-back or a conflict. After the third round the Lead asks the owner whether to split the task or change the approach. Why: a task that keeps coming back is a task that was cut wrong, and more rounds only cost more.

With `flow.launch` on, `launch <issue> <role>` records the round itself, named with `--round <kind>` when the work was handed back, or uses the round that waits for its agent; after the third round it gives no brief until the owner acts. With it off, the Lead records a round with `round <issue> <kind>` before it starts the agent. With `flow.launch` on, the outcome of an agent is the Lead's word, recorded with `launch <issue> --ended <agent id> <done|cases|cut>`, and an agent started without `launch` is not seen.

## The next action

With `flow.next` on, `next` names the action of every row it lists, those of the tasks in flight included, with the action's name, the role that does it and the reason. The names and their order are in [the action of each row](../../kit/.claude/skills/autopilot/references/next/actions.md), which this file does not repeat. A row in flight gets `author`, `push`, `review`, `test`, `reopen`, `ready`, `merge`, `wait` or `ask`; one whose state cannot be read or was never recorded gets `lead`, with what is missing in the reason, so `flow.review` and `flow.launch` have to be on for the stages they record. With `flow.next` off no row carries an action, and the Lead decides the next step of every task itself by the rules of the skill.

## Done

A task goes to the owner only when every case passes, every criterion has evidence, the checks are green on a head with the current `origin/main`, every finding is triaged, no deviation or question is open and the pull request description carries the cases table and the ticked Done list. The `ready` step refuses it otherwise.

## The run journal and the host of a run

The Lead's memory across sessions is the run journal ([autopilot/run-journal.md](autopilot/run-journal.md)). Long runs go through a host of runs, which starts one session after another; what it does is in [the host document of the kit](../../kit/docs/workflow/autopilot/host.md). This repository's long runs are hosted by Agent Office, a program that is not part of the kit, or run in the editor chat; `/stop` and `/stopnow` of the bot stop them. A session of a host loads only the servers of this repository's `.mcp.json`, so the machine's own servers do not weigh on every request; the measurement is in [relay-mcp-servers.md](../measurements/relay-mcp-servers.md). The testers' shared rules are in [autopilot/testers.md](autopilot/testers.md). How the kit starts a command on Windows, and what cmd cannot keep intact, is in [autopilot/windows-start.md](autopilot/windows-start.md).
