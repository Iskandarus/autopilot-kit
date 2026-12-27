# The leftovers ledger of the machine

Whatever a session or an agent puts on disk for a while outside the scratchpad and the task worktree (a QA folder, a throwaway project, a copy of a repository, evidence for the owner) is recorded in one ledger at once, and removed by whoever made it.

The command is `scripts/autopilot/leftovers/leftovers.mjs` of any project that has the kit installed; from another folder, give its absolute path. The ledger is `leftovers.json` in `~/.claude`, or in the folder named by `AUTOPILOT_RESOURCES_DIR` when it is set. The first `add` creates it; installing or updating the kit never writes the ledger. The one thing the kit writes outside the project is the machine's copy of the queue command under `resources/` of that folder ([resources.md](resources.md)); the owner's own `leftovers.mjs`, `history.mjs`, `common.mjs` and `watch.mjs` there are never touched, and the kit's `leftovers.mjs` is not placed there.

## The rule

- Record a path with `add` as soon as it is made; give `--pid <n>` when a process holds it (a running app, a build, an emulator) and `--task <n>` when the work is for an issue.
- When the work stops using a path it does not remove, run `leave <path> [--why "..."]`: the entry becomes `left`.
- After removing a path, run `done`; when the removal failed, give `--reason "<why>"` (a process holds it, access denied, the removal was denied by the permission mode).
- A path that stays on purpose is added with `--keep "<why the owner is meant to look at it>"`.
- A refused entry is named in the hand-back, with its reason.
- The closing report to the owner names `leftovers.mjs command` whenever `left` or `refused` entries remain on disk, and gives the line it prints (`command --plain`) for the owner's system, so the owner can remove them all with one paste.

The state of an entry is `in use` (its holder still works with it), `left` (the work that made it is over and the path stayed on disk) or `refused` (a removal was tried and the path is still there). `keep` is a field of its own.

## The command

```
node scripts/autopilot/leftovers/leftovers.mjs add <path> --holder <session> --agent "<role task>" --project <name> [--why "..."] [--keep "..."] [--pid <n>] [--task <n>]
node scripts/autopilot/leftovers/leftovers.mjs leave <path> [--why "..."]
node scripts/autopilot/leftovers/leftovers.mjs done <path> [--reason "<why the removal failed>"]
node scripts/autopilot/leftovers/leftovers.mjs list [--project <name>] [--holder <session>] [--state <in use|left|refused>]
node scripts/autopilot/leftovers/leftovers.mjs command [--os windows|macos|linux] [--project <name>] [--holder <session>] [--state left,refused] [--with-kept] [--older-than <days>] [--plain]
```

- `add` prints `{"ok":true,"added":"<path>"}`; adding a path that is already there replaces its entry.
- `leave` prints `{"ok":true,"left":"<path>","state":"left"}`, or `{"ok":true,"unknown":true}` when there is no entry and writes nothing; a `refused` entry stays `refused`.
- `done` prints `{"ok":true,"removed":"<path>"}`, `{"ok":false,"left":"<path>","reason":"..."}` for a path still on disk (the entry becomes `refused` with `refusal` `{reason, at, by}`, `refusedAt` and `attempts` counted up), or `{"ok":true,"unknown":true}` when there is no entry. With no `--reason` the reason is `held by process <pid>` when the recorded `pid` is alive, otherwise `still on disk: the removal was refused or not done`.
- `list` prints `count`, `gone` and `entries`, and drops the entries whose path is gone. Every entry carries `inUse` and `inUseWhy`: an `in use` entry with a `pid` is in use only while that process is alive (`process <pid> is running` or `process <pid> is gone`), one with no `pid` stays in use (`in use, no process recorded`), and `left` and `refused` entries are not in use.
- `command` prints one command line that removes every entry whose path is still on disk and that is not in use (`left`, `refused`, or `in use` with its process gone); an entry with `keep` joins only with `--with-kept`, and `--older-than <days>` also takes the `in use` entries with no live process whose `since` is older than that. `--project`, `--holder` and `--state` (a comma list) filter as in `list`. `--os` defaults to the system it runs on: Windows gets one PowerShell line, `Remove-Item -LiteralPath '<p1>','<p2>' -Recurse -Force` (a single quote in a path doubled), macOS and Linux one `rm -rf -- '<p1>' '<p2>'` line (a single quote written as `'\''`). It answers `{ok, os, command, count, bytes, skipped}`, where `bytes` sums the file sizes under the paths without following links and `skipped` lists `{path, reason}` for every path it keeps out: `relative` (for a Windows line, any path with no drive or share), `root`, `home folder`, `ledger folder` (`~/.claude` or `AUTOPILOT_RESOURCES_DIR`), `main folder` or `worktree` of the repository it runs in, `git folder` (its git common dir or a path inside it), `holds the main folder`, `holds a worktree`, `holds the home folder`, `holds the ledger folder`, `holds the git folder`, `holds an entry not taken` (the path of a ledger entry the line does not take, in use, kept, of another project or filtered out, is it or lies inside it), `link` and `holds a link` (a link or junction anywhere in its tree, found without following one, since a recursive removal can follow it), each judged on the path as written and on its real path; Windows and macOS paths compare without regard to case. A path nested in another or listed twice goes in once. `--plain` prints the line alone; with nothing to remove the answer has `command: null`, `count: 0` and `bytes: 0`, `--plain` prints nothing, and both exit 0. It removes nothing and writes nothing to the ledger; once the owner has run the line, `list` drops the entries whose paths are gone. The line is one line however many paths it holds; a very long one may need running in parts (with `--project`, `--holder` or `--state`). An unknown flag, a flag with no value or `--os` other than `windows`, `macos` or `linux` prints the usage and exits 2.
- A ledger that is not a JSON array is refused with a reason naming the file, exit code 1, and is never written over. A call without a path prints the usage and exits 2.

## The entry

`path` (absolute), `kind` (`folder` or `file`), `holder`, `agent`, `project`, `why`, `keep` (null when not given), `since` (ISO time), `pid` and `task` (when given), `state` (`in use`, `left` or `refused`), `leftAt` once left, `refusal`, `refusedAt` and `attempts` once refused and `session` (the id of the writer's session, when it is known). Keys this command does not know are kept as they are. The id comes from the runtime the field `runtime` of the project's `autopilot.config.json` names; the project is the one of the current folder, and with none, or with a configuration that does not load, it is `claude-code`, whose id is `CLAUDE_CODE_SESSION_ID`.

Every write takes a lock beside the ledger and replaces the file whole through a temp file, so two writers at once never lose an entry.

## What marks an entry left

When the work ends the entries still `in use` become `left` with `leftAt`, without looking at any process; a `keep` stays on the entry and still says why it stays.

- `log handoff` and `log run_finished` mark every `in use` entry of the current session (`CLAUDE_CODE_SESSION_ID`); with no session id nothing is marked. At the handoff the mark comes before the leftovers line, so the line counts them as `left`.
- The close of a merged task in `next` and `status N cancelled` mark every `in use` entry with `task: N` of this project (the ledger is shared by the machine).
- `start` marks the `in use` entries of the sessions it names in `handoffMissing` with `leftWhy` `session cut`, never the current session's.
- Each answers `ledger: {ok: true, marked: n}`. Entries of other sessions, tasks and projects, `left` and `refused` entries and legacy entries with neither `session` nor `task` are never touched.
- A mark that fails (the ledger is not JSON, the lock stays held past its wait) never fails the step: the step gives its normal answer plus `ledger: {ok: false, reason}`, the reason names the file, and the ledger is left as it is.

## What clean does with it

`clean` of a project lists the entries of that project that earlier sessions left on disk, and only an explicit `clean --yes` removes them and drops their entries; the automatic clean of `start` names them in `ledgerPending` and removes none. An entry with `keep` or with no `session` is never removed, and every path passes a guard of its own first: never the main folder, a worktree, a project beside it or a path inside a repository beside it, a share, a link, the home, temp or resources folder, nor a path that is, holds or lies inside the path of an entry that stays, nor anything while an entry that stays has a path that cannot be compared. An entry whose recorded `pid` is a live process is kept as `in use by process <pid>` whatever its state, so a path in use is never removed. Nested listed paths go as the outermost one. A removal that fails marks the entry `refused` with `refusal: {reason: "<code>: <message>", at, by: "clean"}` and names it in `ledger.refused` of the answer, in the same locked write that drops the entries of the removed paths and those inside a failed path whose paths are gone; an entry written anew or changed at such a path since the scan stays as it is. With no current session id nothing of the ledger is listed. [session/clean.md](session/clean.md) names every refusal.
