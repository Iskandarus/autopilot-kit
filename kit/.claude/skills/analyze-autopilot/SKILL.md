---
name: analyze-autopilot
description: Report what an autopilot run used and where: runs the analyzer, reads its metrics (share of the 5-hour and weekly limits, tokens) and gives a verdict, strengths, weaknesses, bottlenecks and at most six ranked improvements. Use when the owner says /analyze-autopilot, asks what a run cost, or after a run is finished.
argument-hint: "[run journal path]"
allowed-tools: Read, Glob, Grep, Bash(node scripts/autopilot/analyze/analyze.mjs:*)
---

# Analyze an autopilot run

You read a finished (or running) run and judge it. You change nothing: no file of the repository, no issue, no setting. The only files written are the analyzer's own, beside the journal.

1. Run `node scripts/autopilot/analyze/analyze.mjs [journal path] [--send]` with `$ARGUMENTS` as the journal path; with no path the analyzer takes the newest journal in `<git-common-dir>/autopilot/`. It prints one line of JSON with `ok`, `metrics`, `html` and `md`; when `ok` is false, say why and stop.
2. Read the metrics file and the Markdown report beside the journal. The formats are in [docs/workflow/autopilot/run-journal.md](../../../docs/workflow/autopilot/run-journal.md): the share of the 5-hour and the weekly limit per run, task, role and model, the tokens, an API-equivalent cost for comparison only (not what the subscription costs), rounds, the agents and the Lead wake-ups per task, the general-purpose agents, interruptions, the Lead share, the Lead requests spent only on the journal (which the rule of the run journal forbids), the Lead context per session (start, peak, end, average) against the handoff threshold of 150 thousand tokens, each agent's peak context and cache hits. The limits are known only when the status line runs (see Plan limits in docs/workflow/autopilot.md): a run in the editor chat without it gives a report with the limits unknown, and the shares are then of the run. A model with no price is `unpriced`: say so, never call it free.
3. Answer in Russian, in this order and nothing more:
   - **Verdict**: one or two sentences, with the share of the limits (or that they are unknown), the tasks handed over and merged.
   - **Strengths**: what worked, with the numbers.
   - **Weaknesses**: what used more of the limits than it should, with the numbers. Every general-purpose agent the report lists is one, named with its description and share: the autopilot starts only the project's roles.
   - **Bottlenecks**: where the time or tokens waited (a role, a task, the Lead share, low cache hits, many rounds, many agents or Lead wake-ups for a small task, interruptions).
   - **Improvements**: at most six, ranked by saving, each naming the file to change (`.claude/skills/autopilot/SKILL.md`, `.claude/agents/<role>.md`, `scripts/autopilot/...`, `docs/workflow/...`) and the change in one line.
4. Offer once, at the end, to send the report to the owner in the bot. Only when the owner agrees, run the same command again with `--send`; do not offer twice and do not send unasked.
