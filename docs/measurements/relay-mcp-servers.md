# Relay sessions with only the project's MCP servers

A headless Claude Code start in this repository took 55415 tokens of context for the first request without the flags and 36702 tokens with `--strict-mcp-config --mcp-config .mcp.json`: 18 servers and 502 tools against 1 server and 34 tools, a cut of about a third.

## What ran

Both runs took place on 2026-12-15, with Claude Code 2.1.347 and the model opus-5-5, from the same folder with the kit's `settings.json` and the prompt "hi". They were `claude -p --output-format stream-json --verbose --permission-mode auto --settings <kit settings.json>` with the prompt on stdin, the second run with `--strict-mcp-config --mcp-config <root>/.mcp.json` added. The "after" run cost about $0.19, and the "before" run about the same.

The figure is the first `assistant` line of the stream, `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. Reading it from the first assistant usage gives the size of the first request, which is what the relay's later requests send again.

| Run | Servers | Tools | input_tokens | cache_creation_input_tokens | cache_read_input_tokens | First request, tokens |
|---|---|---|---|---|---|---|
| Before | 18 | 502 | - | - | - | 55415 |
| After | 1 | 34 | 2 | 23053 | 13647 | 36702 |

## With no servers of the project

Run on 2026-12-21 with Claude Code 2.1.353: two sessions with the prompt "hi" in a temp project that has no `.mcp.json`, both with the kit's `settings.json`. The first got the answer of the step `host-session`, `--strict-mcp-config --mcp-config <kit>/scripts/autopilot/host/no-servers.json`, a file that holds `{"mcpServers":{}}`; the control got neither MCP flag.

| Run | Servers | Tools | Tools of MCP servers | Exit code |
|---|---|---|---|---|
| With the kit's empty list | 0 | 25 | 0 | 0 |
| Without the two flags | 19 | 508 | 480 | 0 |

So a session whose project file cannot be used starts and ends like any other and loads none of the user's servers, and one started without the flags loads them all. The live check is `AUTOPILOT_LIVE_CLAUDE=1 node --test kit/scripts/autopilot/live/host/no-servers.test.mjs`.

## How to read it

The "after" figure includes the 5 tools of the roadmap server, which the flags load in the Lead although the kit's settings disable that server for `.mcp.json`.

Both figures come from a `-p` run, not from the relay's live probe, so they are not the roughly 63000 tokens measured in a relay Lead on 2026-12-10, whose start holds more than the bare prompt. The cut is the figure to carry over, not the absolute size.

## What the run settled

- `--strict-mcp-config` and `--mcp-config` both exist in `claude --help`. With them the init line showed only `roadmap: connected`, and every user-level and claude.ai connector server was dropped.
- `${VAR}` is expanded in a file given with `--mcp-config`. With the two service variables set the roadmap server is `connected`; with them unset it is `failed`, and Claude Code still starts.
- `disabledMcpjsonServers` in `--settings` does not disable a server named in `--mcp-config`, so the roadmap server loads in the Lead.
- The first `assistant` usage in the stream gives the sum above.
- The interactive start was not opened as a window. Only the order of the flags was checked, through the same parser in `-p`: `--mcp-config` takes several values, so a prompt placed after its path is read as one more config file ("MCP config file not found"). The three flags therefore stand before `--permission-mode` and the prompt stays last. `claude --strict-mcp-config --mcp-config <path> -p ... "hi"` and `--mcp-config=<path>` both work.
