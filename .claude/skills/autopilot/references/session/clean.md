# What `clean` and `cleanup` remove

Read this before `clean --yes`, when `clean` names something in `kept`, `pending`, `refused` or `ledgerReason`, and when `cleanup` is refused. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `clean [--yes]`

Lists, removing nothing, what removed worktrees and old builds left in the worktree folder (under `AUTOPILOT_WORKTREES_ROOT` when it is set, and only there), each with its size in `listed` (`kind`: `folder`, `file`, `record` or `cache`) and the total in `bytes`; with `--yes` removes it and answers `removed` (paths) and `freedBytes`.

It covers a folder at the root that git does not name and that has no `.git`, named `<role>-<slug>` for a role of the configuration and not modified in the last 10 minutes (a younger one is kept as `recent`, any other name as `unknown`, both in `kept`); the records of worktrees whose folder is gone (`git worktree prune`); the files at the root, dotfiles excepted; and, in each QA folder, all but the newest entry of every build cache named in `clean.caches` of `autopilot.config.json` (a list of folders inside the project), only while no card is In test, otherwise (or when the board cannot be read) they are in `pending` with the reason and kept.

A registered worktree, the main folder, a folder with a `.git` and any file of a worktree outside the named caches are never listed or removed, and every item is checked before the first removal; if one fails, nothing is removed and `refused` says why.

It also reads the leftovers ledger (see [references/leftovers.md](../leftovers.md)) and lists in `ledger.listed` (`path`, `kind`, `bytes`, total in `ledger.bytes`) the entries of this project (`project` is the last segment of `repository`) whose `session` started in this project's run events, is not the current session and whose path is still there; `--yes` removes exactly those paths, drops their entries and counts them in `removed` and `freedBytes`.

An entry whose recorded `pid` is a live process is in `ledger.kept` as `in use by process <pid>` whatever its state and is never removed; one with no `pid` or a dead one is listed as the rest.

A ledger path whose removal fails under `--yes` stays, counts in `failed`, and its entry becomes `refused` (`refusal: {reason: "<code>: <message>", at, by: "clean"}`, `refusedAt`, `attempts` counted up), named in `ledger.refused: [{path, reason}]`; the entries of the removed paths, and those inside a failed path whose paths are gone, are dropped and the failed ones marked in one write under the ledger lock, each only while it is the entry the scan read: one written anew or changed at its path meanwhile stays as it is.

An entry with `keep` or with no `session`, and one whose path is relative, not plain, on a machine with drive letters not a drive-letter path (`on a share`; a `\\?\` prefix before the drive letter is allowed), a junction or symlink, a drive root or a folder right under one, is, holds or lies inside the main folder, a registered worktree or the worktree folder, is a direct child of the main folder's parent (a project beside this one) or lies inside one that holds a `.git` (`inside another repository`), is, holds or lies right inside the home or the resources folder, or is or holds the temp folder, is in `ledger.kept` with the reason and never removed, each check on the path as written and on its real path; so is one whose real path cannot be read (`its real path cannot be read: <code>`), and a path that would list but is, holds or lies inside the path of an entry that is not listed (`holds a path that stays`, `inside a path that stays`), and every path that would list while an entry that stays has a path that cannot be compared, relative or a share (`a path that stays cannot be compared: <path>`).

A folder with a `.git` that passes all of these may go.

Of nested listed paths only the outermost is listed and counted; the entries inside it are dropped with it once their paths are gone.

`ledger` is left out when it lists and keeps nothing; a ledger that cannot be read, or `CLAUDE_CODE_SESSION_ID` unset (the current session is not known), leaves the rest of `clean` as it is, lists nothing of the ledger and adds `ledgerReason`.

## `cleanup <session id>`

Editor chat only; refuses under `AUTOPILOT_RELAY`. Sends the batch report itself, then removes the session's subagent transcripts, tool results and task outputs, and the old session copies and check logs of `logs/` (`logsRemoved` counts them); keeps the two latest session copies, the check logs of the tasks in flight, the newest baseline log, its transcript, the scratchpad, the journal, its events and the metrics. A refused report or cleanup keeps every file; files in use are skipped and listed as `busy`, so stop background tasks first.
