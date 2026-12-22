---
name: analyze-autopilot
description: Report what an autopilot run or period used and where: reads the project's session statistics from the autopilot service (share of the 5-hour and weekly limits, tokens, tasks) and gives a verdict, strengths, weaknesses, bottlenecks and at most six ranked improvements. Use when the owner says /analyze-autopilot, asks what a run cost, or after a run is finished.
argument-hint: "[--run <YYYY-MM-DD> | [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]]"
allowed-tools: Read, Glob, Grep, Bash(node scripts/autopilot/analyze/statistics/read.mjs:*)
context: fork
background: false
agent: autopilot-read-only
---

# Analyze an autopilot run

You read the statistics of a run or of a period and judge them. You change nothing: no file of the repository, no issue, no setting, and the reader writes no file either. You run in a fork as the kit's agent `autopilot-read-only`, whose hook refuses every write and every shell command that writes.

1. Run `node scripts/autopilot/analyze/statistics/read.mjs $ARGUMENTS`. `--run <YYYY-MM-DD>` reads the sessions of the run whose journal started that day (two runs started on one day are read together); `--from` and `--to` read the sessions that ended in that period of UTC days, either end left open; with no argument it reads the run of the newest journal in `<git-common-dir>/autopilot/`. It prints one line of JSON. When `ok` is false, say the reason of `error` in Russian and stop: never analyze from nothing.
2. When `ok` is true, the line holds `read` (the run or the period), `sessions` (each session the service keeps, the earliest end first), `totals` (`sessions`, `handed`, `merged`, `begun`) and `partial` (the `session_id` of each session whose counts or tasks the service does not hold, such as an imported one; its figures are missing, not zero). Judge from these sessions only. The fields of a session:
   - `session_id`, `project`, `started_at`, `end_reason`, `lead_model`;
   - `handed`, `merged`, `begun`: the tasks it handed to the owner, merged and began;
   - `rise_5h`, `rise_7d`: how much of the 5-hour and the weekly limit it used; `lead_share_5h`: the Lead's share of the 5-hour limit per task handed; `lead_context`: the Lead context (`start`, `peak`, `end`, `average`) against the project's handoff threshold; `ended_at`, `lead_share_7d` (the Lead's share of the weekly limit), `journal_requests`, `rounds`, `rejected`, `came_back` where the service keeps them;
   - `tasks`: per task its `tokens` (`input`, `output`, `cache_write`, `cache_read`, `total`), `rounds`, `outcome`, and its `share_5h`, `share_7d` and `run_share`;
   - `run`: the run's figures since its start: `id`, `handed`, `merged`, `limit_5h`, `limit_7d`, `limit_samples`, `tokens`, `lead_share`, `tasks`, `wake_ups` (by agents, by other background tasks), `attribution`, `interruptions`, `skipped_lines` and its `sessions`, with whatever else the service keeps, such as the cost, the roles, the models, the general-purpose agents and the cache hits.

   The run figures of the latest session of a run cover the whole run so far, so take a run's totals from it rather than adding the runs of its sessions. The limits are known only when the status line runs (see Plan limits in docs/workflow/autopilot.md): a figure that is null is unknown, never zero, and the shares are then of the run. A cost is an API-equivalent for comparison only, not what the subscription costs; a model with no price is unpriced: say so, never call it free.
3. Answer in Russian, in this order and nothing more:
   - **Verdict**: one or two sentences, with the share of the limits (or that they are unknown), the tasks handed over and merged, and the partial sessions when there are any.
   - **Strengths**: what worked, with the numbers.
   - **Weaknesses**: what used more of the limits than it should, with the numbers. Every general-purpose agent the statistics list is one, named with its description and share: the autopilot starts only the project's roles and `Explore`.
   - **Bottlenecks**: where the time or tokens waited (a role, a task, the Lead share, a Lead context near the threshold, low cache hits, many rounds, many agents or Lead wake-ups for a small task, interruptions).
   - **Improvements**: at most six, ranked by saving, each naming the file to change (`.claude/skills/autopilot/SKILL.md`, `.claude/agents/<role>.md`, `scripts/autopilot/...`, `docs/workflow/...`) and the change in one line.
4. Send nothing: the host of the run and `cleanup` send each session's data to the service when the session ends, and the service builds the HTML report on request.
