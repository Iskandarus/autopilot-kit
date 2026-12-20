# The run's event log

The event log is `<git-common-dir>/autopilot/run-<date>-<time>.events.jsonl`, one JSON object per line, beside the run journal. Every line has `event` and `ts` (UTC, ISO 8601). A reader on the machine follows the notices the owner gets from this file without calling the service.

## Events a reader needs for the owner's notices

| Event | Written by | Fields besides `event` and `ts` |
|---|---|---|
| `ask` | the `ask` step, when the service has taken the question | `issue`, `question` (one line, cut at 200 characters), `title` (the title the service got: the Russian title when given, else the issue's title), `options` (the English options, in order, at most 4; absent when the question has none), `session`, and `decisions` or `noTask` when they apply |
| `skipped` | the `next` step, when it handles a Skip the owner pressed in the bot | `issue` (absent when the skip names none), `pr` |
| `run_stopped` | the host, when it stops and leaves no mark of its own: three sessions in a row handed nothing to the owner, or a session that was not cleared (see Between sessions in [host.md](host.md)) | `reason` |

A stop with a mark of the host's own (a limit, the owner's stop) is read from that mark and not from this log.

## When an event cannot be written

The host's stop goes on when the log cannot be written or no run journal is open: the failure is one warning and the host stops as it would have. `ask` goes on too: a failed write is a warning and the question reaches the owner, and with no journal open it writes and prints nothing. The owner's presses go on too: a failed write of `skipped`, `sent_back`, `merged` or `answered` is one warning, and the skip, the send back, the merge or the answer is still carried out, acknowledged and listed in `skipped`, `sentBack`, `merged` or `answered` of the answer. The end of a task merged on GitHub goes on too: a failed write of its `merged` event is one warning, and the task is ended all the same. One guard, `logOwnerEvent` of `run/events.mjs`, writes these warnings, and the post of a question or a ready card and the chat answer use it too. With no run journal open a skip, a send back, a merge and an answer, like `ask`, write and print nothing.
