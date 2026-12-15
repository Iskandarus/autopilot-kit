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

## MCP servers of a session

A session of the relay loads only the servers of the project's own `.mcp.json`, started with `--strict-mcp-config --mcp-config <root>/.mcp.json`, so the user-level and claude.ai connector servers of the machine are not loaded and their tool names and instructions do not weigh on every request. The measurement is in [../../measurements/relay-mcp-servers.md](../../measurements/relay-mcp-servers.md).

- The file is used when it exists, is valid JSON and has a `roadmap` server. A project adds a design or device server by editing it; the kit seeds the file once and an update keeps it.
- A missing or invalid file, or one without a roadmap server, is said at the start, on stderr for a headless session and as the `mcp_list` event of the log for an interactive one, and the session starts as before, with every server.
- A project whose tester uses a server of the user's own configuration moves it into `.mcp.json`; this is why the release that holds it is a major one.
- `${VAR}` in the file is expanded. A variable that is not set leaves that server `failed` and does not stop the session.
- The roadmap server is loaded in the Lead, with its 5 tools, although the kit's settings disable it for `.mcp.json`; a server named in `--mcp-config` is not disabled by that setting.
