# The relay

The relay runs the autopilot for a long time without the owner: it starts one Lead session after another, each a batch of tasks, and each continues from the run journal of the one before ([run-journal.md](run-journal.md)).

## Starting and stopping

- Start it from the main folder, on `main`: `node scripts/autopilot/relay.mjs`. It refuses while the main folder is on another branch.
- The owner stops it from the bot: `/stop` lets the tasks of the session finish, `/stopnow` stops everything at once. The cards keep their statuses, and the next start continues them.
- The relay starts no session while a plan limit is low; it tells the owner and starts after the reset.

## What it prints

The relay prints the name of each tool call and the description the Lead wrote, never a command, an output or a secret. The values of the variables named in `secretVariables` of `autopilot.config.json` (none named yet) and of `AUTOPILOT_KIT_AUTOPILOT_TOKEN` are replaced by `***` in every printed line.

## After a session

The relay sends the session's report to the bot, removes what the session left in `<git-common-dir>/autopilot/logs/` beyond the latest copies, and starts the next session, which continues from the journal.
