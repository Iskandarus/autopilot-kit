# Stopping, waiting and the limits

Read this when an answer carries `"stop"`, when a plan limit is low or was hit, and before you run `limit` or `tasks-at-once`. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## Stopping

- **`"stop": "graceful"`**: start no new task and no new round of a task that is waiting for an author. It comes from `/stop` in the bot or `.autopilot/STOP`, and closes the session the way `continue` does: the tasks of the shift are carried to their end (see Batches), the owner who sent `/stop` being there to answer. A low plan limit (as little or less left of the 5-hour or the weekly window than the threshold of that window, 20% by default each) never ends or stops a session: `next` and `wait` carry no `stop` for it, and the first `next` after a window falls low sends the owner one warning for that window (it warns again only after the window rises above the threshold or resets). The host of the run starts no session on its own while a window is low; it tells the owner and starts after the reset. The limits come from the status line of the session, or, in a headless session, from the `rate_limit_event` lines of its stream, which the host saves to the status line's file; when `start` says they are unknown, they are not checked. A hosted session cut by a plan limit it really hit goes on after the reset with the `recover` prompt.
- **`"stop": "now"`** (`/stopnow` in the bot, `.autopilot/STOP_NOW`, or, in the editor chat, a host that took the lock over): stop every running agent at once and run nothing more. The cards keep their statuses, and the next `/autopilot` continues those tasks from their stage.
- Also stop when `continue` says so once a task is with the owner (see Batches), and after three tasks in a row that ended with neither `ready` nor `ask`.

Before ending, say in the chat in Russian what was done and how each task of the shift ended. In a hosted session (`AUTOPILOT_HOST` set) do not tell the owner to send `/clear` or `/autopilot`: say that the host starts the next session itself.

## Waiting

When nothing needs you, you end your turn: an agent that finishes, or the background `wait` you started, wakes you and the loop goes on (see Waiting).

## `wait [minutes]`

Waits until the owner does something new in the bot or the minutes run out (8 by default); under a graceful stop it still waits for the owner's events, under `stop now` it returns at once. Start it with `run_in_background: true`. In the editor chat it renews the lock too, and returns `"stop": "now"` at once while a live host holds it.

## `limit [5h|7d] [<percent>|reset]`

Shows the plan limits and the threshold of each window, or sets the threshold of one window (`limit 7d 70`) or of both (`limit 30`), a whole percent from 1 to 90, at which a window counts as low (20% by default; `reset` sets the default).

## `tasks-at-once [<number>|reset]`

Shows the number of tasks that may be at work at once, or sets it to a whole number above 0 (`tasks-at-once 5`) or goes back to the one of `tasks.atOnce` with `reset`; the number is kept for this project in `.autopilot/service.json` of the main folder, so every later session goes by it. Answers `{ok, atOnce, source: "set"|"configuration", configured}`; `ok: false` with the usage for any other argument, and with `retry: true` when the number could not be kept.

It moves no card and stops no task: a number below the tasks at work only leaves no free place until they leave their columns. Run it only when the user asks for another number, in the chat or in a note to the bot, never on your own.
