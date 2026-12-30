# The launch of an agent

Read this before you start an agent with `flow.launch` on, and when `launch` refuses. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## The setting `flow.launch`

`launch` in the section `flow` of `autopilot.config.json` is `true` or `false`, `false` when it is not set. With it on, `launch` records the round of an agent, writes its line into the journal and puts its brief together; you start the agent with what it answers. With it off the step refuses, and you do all three by Rounds, The run journal and Tokens. It does not depend on `flow.review` or `flow.next`.

## The three calls

1. `launch N <role> [--round <kind>] [--add-file <file>]` right before the agent. The roles are those of `roles`, `fixer`, `reviewer` and `test-designer`. The file is what you add to the brief: the findings with your decisions, or for an agent cut before its hand-back why it stopped and what `git status`, `git diff --stat` and the last commit show.
2. Start the agent with the Agent tool: the role as `subagent_type`, `brief` as the prompt as it is, `model` and `effort`. Then run `launch N <role> --started <agent id>`.
3. When it returns, `launch N --ended <agent id> <done|cases|cut>`: `done` when it handed its work back, `cases` when the author of a small task handed back its cases, `cut` when it stopped before its hand-back.

What stands around an agent stays: `untouched save` and `check` for one that only reads, `agent N <role>` for the card, `begin` before an author.

An agent is started once for each `launch`. One you resume with `SendMessage` gets no new one: take `| ended` off its line while it works, and run `--ended` again with its new outcome when it returns. `done` replaces `cases` or `cut`; nothing replaces `done`.

A tester gets no `launch`, because `test-take` picks its card, nor does `Explore`, which works on no task: their lines are yours.

## What it answers

`{issue, role, round, tier, model, effort, brief}`. `round` is null for a pass that is no round, else `{kind, rounds, left, recorded}`, with `recorded: false` when it used a round that was there already.

- The tier of an author is that of Model and effort: the files of the issue, what it suggests, the role. The `fixer` is always `light`. The `reviewer` has the tier of `reviewer N`, and `main` for a change you could review yourself. The `test-designer` is `main`, and `strong` when a file of the issue is on `securityPaths`.
- The brief names the branch and the worktree (before `begin` the main folder), the decisions files with the archive of the role, the lessons file, how the agent runs its checks and takes places, the leftovers ledger, the task notes for a role that writes, and your file. It holds no text of the issue: the agent reads it with `issue N`.

## No round counted twice

A launch of an author or the `fixer` is a round when the work was handed back before it: an agent ended `done`, or the testers or the owner got the work.

- **A round that waits is used.** A round is unused while no author and no `fixer` was started after it, whoever recorded it: you with `round`, `reopen`, `test-take`, a revert or an earlier `launch`. The launch uses it and records none; `--round` may be left out, and another kind is refused with the kind that waits.
- **With none waiting** a launch after a hand-back needs `--round <kind>`, except the `fixer`, which takes the kind `fixer` by itself. The first pass, and a pass after `cut` or `cases`, needs none.
- **An agent that began before the round was recorded** does not use it with its `done`: that is the hand-back the round answers. For an agent you started by hand the time in its line tells, a whole one with seconds and zone (`2026-12-24T09:00:07Z`) before that of the round; without it the round counts as used. One typed to the minute (`2026-12-24T09:00:00Z`) counts as the end of that minute (`09:00:59.999`).
- **After the third round** the answer is that of `round`, `capped: true`, with no brief: do what Rounds says. Only the owner's answer or send back allows the next.
- The `reviewer` and the `test-designer` neither use nor record a round.

**A launch whose agent never started** leaves its round, its event and a line `- launch: <role> | <model> | <time>`, which `stalled` and the report of the run do not read as an agent. Call `launch` again: it uses the same round and replaces the line. First make sure no agent of that launch is running: one that has committed nothing is not seen. This holds only while the branch is at the commit it was at; once it moved, by a commit or by a rebase, the launch counts as a pass and its round as used.

## When it refuses

A refused launch records nothing, neither a round nor a line.

- An agent is not ended: another author or `fixer` is at work, or its end was not recorded. Run `--ended` for the id it names. A line you ended by hand needs `--ended` too, since only that gives the outcome.
- The run journal has no section State: put its heading back.
- No `begin`, the worktree gone or on another branch: `begin` first. For the `reviewer` also uncommitted changes.
- `held: true`: the text of the issue is held (see `held` in What `next` returns). Start no agent on it.
- The file of `--add-file` is missing, empty, one of `secretFiles`, or holds the value of a variable of `secretVariables`: take the secret out.
- `retry: true`: the issue could not be read. Call it again.

## Known limits

- The outcome at `--ended` is your word: `cut` in place of `done` avoids a round, though the event log shows it.
- An agent started without `launch` is not seen, and the round it worked on counts as unused, until the testers or the owner get the work. For a task with no launch recorded at all the cap goes by the line on three or more rounds of A row to take in [actions.md](../next/actions.md): a third `qa` or `owner` round is used by the `begin` after it, a `review`, `fixer` or `conflict` round you recorded by hand at once, and `launch` answers `capped: true`. Turn the setting on between tasks, or start the agent of such a round by hand.
- An agent you resume by hand for a round you recorded by hand, one that ended `cut` too, began before that round, so the round counts as unused until the testers or the owner get the work.
- An agent never told as started that commits nothing leaves its round unused.
- The first pass of another role on the same task (a task split by roles) comes after a `done` too, so it counts as a round.
- The rounds are those of the open run journal, as for `round`; of an older run only the hand-back is known.
