# The autopilot service

The autopilot service lives in its own repository, [Iskandarus/autopilot](https://github.com/Iskandarus/autopilot); its description is [docs/service.md](https://github.com/Iskandarus/autopilot/blob/main/docs/service.md).

This project reaches it with two environment variables of the machine that runs the autopilot, named in `service` of `autopilot.config.json`:

- `AUTOPILOT_KIT_AUTOPILOT_URL` - the address of the service.
- `AUTOPILOT_KIT_AUTOPILOT_TOKEN` - the token of this project in the service. It is a secret: the owner sets it, an agent never names it in a shell command (the kit's settings deny such a command) and never prints it, and the kit's steps read it from the environment themselves.

The `roadmap` MCP server of `.mcp.json` reads and reorders the roadmap with the same two variables. The owner registers the project in the service by the add-project block in the pull request that proposed this team, which the service's docs describe; the project's own token then checks it with `check.sh` of the service's `scripts/add-project/`. The bot, its token and the GitHub token are made by the owner and never pass through the chat.
