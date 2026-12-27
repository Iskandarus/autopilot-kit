# The language rules of the team

The project keeps its own `CLAUDE.md`, and it stays as it is; Claude Code reads this file beside it, so the team's language rules hold here.

## Language

- **Everything that goes into git is English**: code, identifiers, comments, tests and their names, docs, scripts, commit messages, branch names, pull requests and issues.
- **Russian is for people, outside git**: the chat with the owner, plans, reports and questions are written in Russian. User-visible text of the product in Russian lives only in its strings files, never typed into code.
- Whatever the bot sends the owner is in Russian, the text of a feature plan and its tasks included; the issue on GitHub stays English.

## No interface string in code

- Every text the autopilot sends the owner lives in `kit/scripts/autopilot/strings.ru.json`, the one file with non-keyboard characters; code names its key and never types the text.
