# What the kit needs of a program that runs agents

The autopilot kit is a set of scripts and instructions that works through a project's tasks while its owner is away. It starts no AI agent itself: another program does that and follows the agent. Today that program is Claude Code. This document says what the kit needs from such a program, so that a contract between the two can be written without knowing the kit, and without tying the contract to one program.

Each need is told three ways: the need in plain words, how it is met today (with the script or instruction that does it) and what the contract has to give. Only the "Today" paragraphs use the words of Claude Code.

## Words used here

- **Program**: what starts agents, keeps them running and reports on them.
- **Agent**: one running AI worker with its own context, the text it has read and written so far.
- **Lead**: the agent that coordinates a run. It picks tasks, starts other agents, checks their work and asks the owner.
- **Worker**: an agent the Lead starts for one job, such as writing a change, reviewing it or testing it. A worker starts no agents.
- **Session**: one life of the Lead, from its start to its end. **Run**: the whole piece of work, which can take many sessions one after another.
- **Host**: a program of the project's own that starts the sessions of a run one by one without the owner. The kit holds none; [host.md](../../kit/docs/workflow/autopilot/host.md) says what one does.
- **Owner**: the person the work is done for. The kit reaches the owner through the autopilot service, a separate project, and its Telegram bot.

A Lead and a worker follow one contract; a worker uses a smaller part of it. The last column of the table says which part.

| No. | Need | In plain words | Does a worker use it |
|---|---|---|---|
| 1 | [Launch](#1-launch) | start an agent with a job | it is started; it starts nothing |
| 2 | [Continuation](#2-continuation) | say more to an agent | yes, it receives the message |
| 3 | [Outcome](#3-outcome) | learn how an agent ended | yes, it gives one |
| 4 | [Waking the Lead](#4-waking-the-lead) | learn that something happened | only for its own commands |
| 5 | [Context of the Lead](#5-context-of-the-lead) | know how full an agent's context is | it is measured; it does not ask |
| 6 | [Questions to the owner](#6-questions-to-the-owner) | know that the run waits for a person | no, it asks the Lead |
| 7 | [Stop](#7-stop) | end agents | yes, it is stopped |
| 8 | [Bans](#8-bans) | keep an agent from forbidden actions | yes, they hold on it |
| 9 | [Usage](#9-usage) | count tokens and money | yes, it is counted |
| 10 | [Who is alive](#10-who-is-alive) | list the agents and see which are stuck | yes, it is listed |
| 11 | [Identity](#11-identity) | tell runs, sessions and agents apart | yes, it reads its own |
| 12 | [Capabilities](#12-capabilities) | know what the program can do | no |

## Three rules of the contract

1. **The death of a Lead does not kill the work.** Workers finish what they do and their results are kept. A new Lead gets the list of agents by the id of the run. Today this does not hold: a worker is a subagent inside the Lead's session and dies with it. What survives is what the worker put on disk: commits, uncommitted files and its task notes. The next session starts fresh agents from those ([recover.mjs](../../kit/scripts/autopilot/run/in-flight/recover.mjs) shows what each worktree holds) and does not resume the old ones.
2. **A cut differs from an end.** An agent that finished and an agent that was broken off must be told apart by an explicit outcome, not by a line in a text. Today a session is cut when it ends with no closing line (one line of JSON with the status), when it exits with a code other than 0, or when that line says agents still run.
3. **A question has one answer.** When a question is shown in two places, the first answer closes it in both, whether it came from the bot or from another screen. Today only the bot and the editor chat exist, and the rule is not met: a chat answer leaves the buttons in the bot, a later press is still posted on the issue, and the Lead is told both words and follows the newer one or asks again ([answer.mjs](../../kit/scripts/autopilot/owner/questions/answer.mjs)).

## 1. Launch

**Need.** Start an agent with a role and a job, and get a handle on it. Starting the same job twice by mistake must not give two agents writing in one folder. The Lead itself is started the same way as a worker, by a host or by a person.

**Today.** The skill ([SKILL.md](../../kit/.claude/skills/autopilot/SKILL.md)) has the Lead call the Agent tool with `subagent_type` (the role), a prompt, `model`, `effort` and `run_in_background`. The working folder and the branch stand only in the prompt. The tool list and the turn cap (`maxTurns`) stand in the role file of the project, and [agent-caps.mjs](../../kit/scripts/autopilot/entry/agent-caps.mjs) only warns when a cap is missing. No limit of money exists. The task number stands in the prompt and the run journal. With `flow.launch` off, the Lead writes the returned id into the journal, and nothing keys a launch, so a second one is prevented only by the Lead reading its journal. With `flow.launch` on, the step `launch` puts the prompt together, names the model and the effort, refuses a second author while one is not ended, and writes the agent's line once the Lead gives its id with `launch <issue> <role> --started <id>`; the Lead still starts the agent. A Lead is started by a host, with what [step.mjs](../../kit/scripts/autopilot/host/step.mjs) answers (name, settings file, file of external tool servers) and a session id the host makes; a [lock](../../kit/scripts/autopilot/service/lock.mjs) keeps a host and an editor chat from running at once.

**The contract has to give.** A launch that takes the role, the job, a tier of model and effort, the working folder, the rights, a limit of steps and of money, the task number and the parent agent. An id comes back at once. A repeat with the same key starts no second agent.

## 2. Continuation

**Need.** Send a message to an agent that is working, and go on with one that stopped, so that what it has already read is not paid for again.

**Today.** The Lead sends `SendMessage`. The rule for resuming is an instruction, not code: an interrupted agent is resumed only when its context is under 200000 tokens or its last turn was under 5 minutes ago, both read from its report or its transcript. A finished agent is not resumed at all, with one exception: the author of a small task that handed back its test cases. Otherwise the Lead starts a fresh agent with a brief made from `git status`, `git diff --stat` and the task notes. A session of the Lead is never resumed: the next one reads the run journal ([batches.md](../../kit/.claude/skills/autopilot/references/batches.md)).

**The contract has to give.** A message to a working agent and the resuming of a stopped one. When an agent cannot be resumed, an explicit answer says so, and the kit starts a fresh agent with a description of the state.

## 3. Outcome

**Need.** Know whether an agent did its job, and if not, why, without reading its prose to guess.

**Today.** The outcome is the last text of the agent. The instructions ask for a block named `Failure` with a category (`transient`, `validation`, `permission`, `business`) when a step could not be done, but it is still text the Lead reads. An agent that reached its turn cap hands back no report at all. A verdict that must be kept is recorded by the Lead with a step: a tester's by `test-done` ([done.mjs](../../kit/scripts/autopilot/parallel/testing/done.mjs)), a reviewer's by `verdict` ([verdict.mjs](../../kit/scripts/autopilot/owner/merge/verdict.mjs)). Commits are read from git. With `flow.launch` on, the Lead records the outcome with `launch <issue> --ended <agent id> <done|cases|cut>`. A session's end is its closing line, which a host reads.

**The contract has to give.** One of: done, failed, limit, stopped, right refused, service fault. With it the report, the commits and the usage.

## 4. Waking the Lead

**Need.** The Lead must sleep while it waits, because each of its turns costs money, and be woken when anything it waits for happens.

**Today.** Claude Code wakes the Lead when an agent or a background command ends. The owner's actions reach it through a background `wait` command ([wait.mjs](../../kit/scripts/autopilot/owner/wait.mjs)), which polls the kit's service and ends on a new event, or when its window runs out (8 minutes by default), so the Lead is also woken with nothing new. Those events are numbered by the service and stay until the step `next` acknowledges them ([events.mjs](../../kit/scripts/autopilot/service/events.mjs)). The ends of agents and commands are not numbered and are lost with the session. `wait` also ends on an immediate stop, not on the file of a graceful one. A headless session must be told to wait for its agents: by default `claude -p` stops background tasks some minutes after the Lead's last turn, so a host switches that ceiling off.

**The contract has to give.** Waiting for any event from number N on: an agent ended, a command ended, the owner answered, a stop came. Events are numbered and not lost when the connection breaks. The program does not end a Lead while its agents work. A worker uses the same waiting for the commands it runs in the background.

## 5. Context of the Lead

**Need.** A long context makes every turn dearer, so the Lead ends its session once the context is large and lets a new one go on.

**Today.** [lead-context.mjs](../../kit/scripts/autopilot/analyze/read/lead-context.mjs) reads the size of the last request from the Lead's transcript. The step `continue` ([continue.mjs](../../kit/scripts/autopilot/run/continue.mjs)) stops the starting of tasks at the threshold, and the session ends once the tasks it began have ended; the threshold is `handoffTokens` of the project's configuration, else `AUTOPILOT_HANDOFF_TOKENS`, else 150000 tokens. When the size cannot be read it counts tasks and starts no more than 5. A compaction also ends the starting of tasks, but the Lead has to notice it and log it itself; nothing tells the kit. The context of a worker is read for the resume rule of need 2.

**The contract has to give.** The size of an agent's context on request, and an event when the program shortened it.

## 6. Questions to the owner

**Need.** Ask a person who is away, and go on when the answer comes.

**Today.** This is the kit's own and does not depend on Claude Code: [ask.mjs](../../kit/scripts/autopilot/owner/ask.mjs) posts the question on the issue and to the bot, [next.mjs](../../kit/scripts/autopilot/entry/next.mjs) and [events.mjs](../../kit/scripts/autopilot/service/events.mjs) carry out what the owner pressed, and the step `answered` records an answer given in the editor chat ([answer.mjs](../../kit/scripts/autopilot/owner/questions/answer.mjs)). A worker asks nobody: it hands the question back to the Lead. A session that waits for the owner stays alive on its background `wait`, and nothing tells a host so. After a session that ended with `nothing_left`, or with `stopped` for no reason of the host's own, the host waits for the owner by polling the service.

**The contract has to give.** Nothing new: the channel stays with the kit. The program only needs to be told that the session waits for the owner, so that it neither takes the wait for a hang nor ends the run. Rule 3 binds any other place that shows a question.

## 7. Stop

**Need.** The owner can end the work softly (finish what is begun, start nothing new) or at once, and can be sure it has ended.

**Today.** The bot's `/stop` and `/stopnow`, or the stop marks `STOP` and `STOP_NOW` in the run state folder of the project. Steps put a `stop` field in their answers ([stop.mjs](../../kit/scripts/autopilot/entry/stop.mjs)), and the Lead obeys it by instruction: on an immediate stop it stops its own agents, and on a graceful one it lets the begun tasks finish, so an immediate stop waits until the Lead runs a step or its `wait` sees the mark. A host looks for a stop between sessions. The kit ends process trees only for the checks it starts itself ([end.mjs](../../kit/scripts/autopilot/process-tree/end.mjs)). No one confirms that agents have ended: the count of running agents in the closing line is the Lead's own word.

**The contract has to give.** Stopping one agent or a whole run with all their processes, and confirming it. An immediate stop works without the Lead.

## 8. Bans

**Need.** Some actions must never happen, such as a merge without the owner, a push to the main branch or a command that names a secret, whatever an agent decides.

**Today.** There are several layers, and none is complete. The deny list of [settings.json](../../kit/scripts/autopilot/settings.json) is given to the sessions of a host, built by [settings.mjs](../../kit/scripts/autopilot/host/settings.mjs), which refuses to start a session when a ban it needs would be lost; it matches the text of a command, so another form of the same command passes. The list also names the GitHub tools of external tool servers that write, and a host's session gets only the servers of the project's own file, or none ([mcp.mjs](../../kit/scripts/autopilot/host/mcp.mjs)). An editor chat runs under the user's own settings instead. A role file limits the tools of its agent. The read-only agent of the kit has a `PreToolUse` hook that refuses writes ([guard.mjs](../../kit/scripts/autopilot/read-only/guard.mjs)). The git hook [pre-push](../../kit/.githooks/pre-push) refuses a push to the main branch. The step [untouched](../../kit/scripts/autopilot/untouched/step.mjs) finds afterwards that a read-only agent changed files. [host.md](../../kit/docs/workflow/autopilot/host.md) lists what gets through.

**The contract has to give.** Rights, the external services an agent may use included, are passed at the launch and held by code, for the agent and everything it starts. A program that cannot hold a ban that is required refuses to start.

## 9. Usage

**Need.** Know what each task and each agent cost, and how much of the plan is left, before starting more.

**Today.** Tokens are read from the transcripts after a session by [analyze.mjs](../../kit/scripts/autopilot/analyze/analyze.mjs), priced from [prices.json](../../kit/scripts/autopilot/analyze/prices.json). The task of an agent is guessed from the folders it worked in, the journal and its first prompt ([attribute.mjs](../../kit/scripts/autopilot/analyze/attribute/attribute.mjs)). The share of the plan limits used comes from the status line ([limits.mjs](../../kit/scripts/autopilot/parallel/limits.mjs)); a host of headless sessions writes the same file from the events of their output. Money is an estimate at API prices, not a bill.

**The contract has to give.** Tokens by model, and money or a share of a plan limit; for each agent, with its task number, while it works.

## 10. Who is alive

**Need.** See which agents run and which are stuck, to stop the stuck ones and to end a session cleanly.

**Today.** [stalled.mjs](../../kit/scripts/autopilot/run/in-flight/stalled.mjs) takes the agents the Lead wrote into the journal under a task and did not mark ended, and calls one stalled when its transcript has not changed for 30 minutes (or `AUTOPILOT_STALL_MINUTES`). An agent the Lead did not write down is not seen. An agent whose transcript cannot be found is `stalled`, with `no transcript` as its last line; `unknown` is the answer of a runtime that cannot tell, which Claude Code does not give. A host takes a session that wrote nothing for 120 minutes for dead.

**The contract has to give.** The list of the agents of a run with their state and the time of their last action, kept by the program and not by the Lead.

## 11. Identity

**Need.** Mark every record (a question, a temporary folder, an event) with who made it, so that it can be traced and cleared later.

**Today.** Only the session has an id the scripts can read, `CLAUDE_CODE_SESSION_ID`, used among others by [start.mjs](../../kit/scripts/autopilot/entry/start.mjs), [ask.mjs](../../kit/scripts/autopilot/owner/ask.mjs), [continue.mjs](../../kit/scripts/autopilot/run/continue.mjs) and the leftovers ledger ([leftovers.mjs](../../kit/scripts/autopilot/leftovers/leftovers.mjs), [marks.mjs](../../kit/scripts/autopilot/leftovers/marks.mjs)). A run has no id: it is the name of its journal file ([journal.mjs](../../kit/scripts/autopilot/run/journal.mjs)). An agent gets no variable of its own. A host removes every `CLAUDE_CODE_*` variable it inherited before it starts a session.

**The contract has to give.** The id of the run, the session and the agent in variables whose names belong to no one program.

## 12. Capabilities

**Need.** Know before a run what the program can and cannot do, to choose another way or to refuse, instead of failing in the middle.

**Today.** Not described. The kit assumes Claude Code. Where a source is missing it falls back without asking: an unreadable context makes it count tasks, unknown plan limits are not checked.

**The contract has to give.** The program names what it can do, at least: resume an agent, hold bans, count money.
