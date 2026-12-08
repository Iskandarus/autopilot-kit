# The leftovers ledger of the machine

Whatever a session or an agent puts on disk for a while outside the scratchpad and the task worktree (a QA folder, a throwaway project, a copy of a repository, evidence for the owner) is recorded in one ledger at once, and removed by whoever made it.

The command is `scripts/autopilot/leftovers/leftovers.mjs` of any project that has the kit installed; from another folder, give its absolute path. The ledger is `leftovers.json` in `~/.claude`, or in the folder named by `AUTOPILOT_RESOURCES_DIR` when it is set. The first `add` creates it; installing or updating the kit writes nothing there.

## The rule

- Record a path with `add` as soon as it is made.
- After removing it, run `done`: the entry goes when the path is gone, and is marked `refused` when it is still there.
- A path that stays on purpose is added with `--keep "<why the owner is meant to look at it>"`.
- A refused entry is named in the hand-back.

## The command

```
node scripts/autopilot/leftovers/leftovers.mjs add <path> --holder <session> --agent "<role task>" --project <name> [--why "..."] [--keep "..."]
node scripts/autopilot/leftovers/leftovers.mjs done <path>
node scripts/autopilot/leftovers/leftovers.mjs list [--project <name>] [--holder <session>]
```

- `add` prints `{"ok":true,"added":"<path>"}`; adding a path that is already there replaces its entry.
- `done` prints `{"ok":true,"removed":"<path>"}`, `{"ok":false,"left":"<path>","reason":"..."}` for a path still on disk, or `{"ok":true,"unknown":true}` when there is no entry.
- `list` prints `count`, `gone` and `entries`, and drops the entries whose path is gone.
- A ledger that is not a JSON array is refused with a reason naming the file, exit code 1, and is never written over. A call without a path prints the usage and exits 2.

## The entry

`path` (absolute), `kind` (`folder` or `file`), `holder`, `agent`, `project`, `why`, `keep` (null when not given), `since` (ISO time), `state` (`in use` or `refused`, with `refusedAt` once refused) and `session` (the `CLAUDE_CODE_SESSION_ID` of the writer, when it is set). Keys this command does not know are kept as they are.

Every write takes a lock beside the ledger and replaces the file whole through a temp file, so two writers at once never lose an entry.

## What clean does with it

`clean` of a project lists the entries of that project that earlier sessions left on disk, and only an explicit `clean --yes` removes them and drops their entries; the automatic clean of `start` names them in `ledgerPending` and removes none. An entry with `keep` or with no `session` is never removed, and every path passes a guard of its own first: never the main folder, a worktree, a project beside it or a path inside a repository beside it, a share, a link, the home, temp or resources folder, nor a path that is, holds or lies inside the path of an entry that stays, nor anything while an entry that stays has a path that cannot be compared. Nested listed paths go as the outermost one. With no current session id nothing of the ledger is listed. The `clean` row of the skill names every refusal.
