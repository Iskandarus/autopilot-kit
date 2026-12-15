# The run's event log

The event log is `<git-common-dir>/autopilot/run-<date>-<time>.events.jsonl`, one JSON object per line, beside the run journal. Every line has `event` and `ts` (UTC, ISO 8601). A reader on the machine follows the notices the owner gets from this file without calling the service.

## Events a reader needs for the owner's notices

| Event | Written by | Fields besides `event` and `ts` |
|---|---|---|
| `ask` | the `ask` step, when the service has taken the question | `issue`, `question` (one line, cut at 200 characters), `title` (the title the service got: the Russian title when given, else the issue's title), `options` (the English options, in order, at most 4; absent when the question has none), `session`, and `decisions` or `noTask` when they apply |
| `run_stopped` | the relay, when it stops and leaves no mark in `.autopilot/relay-stopped.json` (three sessions in a row handed nothing to the owner) | `reason` |

A stop with a mark (a limit, the owner's stop, a session not cleared) is read from the mark and not from this log.

## When an event cannot be written

`ask` and the relay's stop go on when the log cannot be written or no run journal is open: the failure is a warning on the console, the question reaches the owner and the relay stops as it would have.
